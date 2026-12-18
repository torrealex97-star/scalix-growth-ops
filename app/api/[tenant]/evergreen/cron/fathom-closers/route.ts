import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { getTenantConfig } from '@/lib/config'
import { esTablaInexistente, sincronizarConexionPersonal, type ConexionFathom } from '@/lib/fathom/conexion-personal'
import { sincronizarFathomSubcuenta, type ResumenSyncFathomSubcuenta } from '@/lib/fathom/sync-subcuenta'
import { recordSyncRun, SyncBusyError } from '@/lib/integrations/sync-runs'

export const runtime = 'nodejs'
export const maxDuration = 60

// Cron de FATHOM: dos fuentes, la misma ingesta canónica.
//   · CONEXIONES PERSONALES: cada closer que ha pegado su clave trae sus reuniones recientes.
//   · CLAVE DE LA SUBCUENTA (`FATHOM_API_KEY`): las reuniones de la cuenta del negocio. Antes solo
//     se importaban al pulsar el botón de histórico; las llamadas nuevas de quienes no tienen
//     conexión personal se quedaban sin grabación hasta que alguien lo pulsaba. Ahora entran aquí.
// El reparto es por presupuesto: primero las conexiones (la que lleva más tiempo sin sincronizar
// va antes) y después las subcuentas. Un corte por presupuesto no es un fallo: lo hecho queda
// guardado (idempotente) y la siguiente pasada continúa.
const PRESUPUESTO_MS = 45_000
const POR_CONEXION_MS = 12_000
// La subcuenta recibe más margen que una conexión personal porque tiene que recuperar el atraso:
// primero la página más reciente (25) y luego, hasta agotar el plazo, las páginas siguientes desde
// el cursor guardado en la pasada anterior.
const POR_SUBCUENTA_MS = 30_000
const PAGINAS_RECIENTES = 1
const MAX_PAGINAS_ATRASO = 20
const POR_PAGINA = 25

type ResultadoSubcuenta = ResumenSyncFathomSubcuenta & {
  atrasoCompleto: boolean
  cursorPendiente: boolean
}

function sumar(
  recientes: ResumenSyncFathomSubcuenta,
  atraso: ResumenSyncFathomSubcuenta | null,
  cursorGuardado: string | null,
  alDiaPrevio: boolean
): ResultadoSubcuenta {
  // Si el atraso no llegó a arrancar (sin tiempo), se conserva el cursor guardado (o el siguiente
  // de la página reciente si no lo había) para que la próxima pasada siga por donde toca.
  const siguienteCursor = atraso ? atraso.siguienteCursor : (cursorGuardado ?? recientes.siguienteCursor)
  const atrasoCompleto = alDiaPrevio || (atraso !== null && atraso.siguienteCursor === null)
  return {
    pages: recientes.pages + (atraso?.pages ?? 0),
    emparejadas: recientes.emparejadas + (atraso?.emparejadas ?? 0),
    ya_importadas: recientes.ya_importadas + (atraso?.ya_importadas ?? 0),
    a_revision_ambiguas: recientes.a_revision_ambiguas + (atraso?.a_revision_ambiguas ?? 0),
    a_revision_sin_candidatos: recientes.a_revision_sin_candidatos + (atraso?.a_revision_sin_candidatos ?? 0),
    ya_en_revision: recientes.ya_en_revision + (atraso?.ya_en_revision ?? 0),
    sin_identificador: recientes.sin_identificador + (atraso?.sin_identificador ?? 0),
    fallidas: recientes.fallidas + (atraso?.fallidas ?? 0),
    cortado: Boolean(atraso?.cortado ?? recientes.cortado),
    siguienteCursor,
    muestra: recientes.muestra,
    atrasoCompleto,
    cursorPendiente: Boolean(siguienteCursor),
  }
}

export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  const inicio = Date.now()
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await sb
    .from('user_fathom_connections')
    .select('id,tenant_id,user_id,api_key,status,last_sync_at,last_error,meetings_seen')
    .order('last_sync_at', { ascending: true, nullsFirst: true })
    .limit(50)
  if (error) {
    // Migración sin aplicar: no hay conexiones que sincronizar, y fallar cada 30 min solo ensuciaría Actions.
    if (esTablaInexistente(error.message))
      return NextResponse.json({ ok: true, conexiones: 0, nota: 'tabla pendiente' })
    return NextResponse.json({ error: error.message }, { status: 500 })
  }

  const conexiones = (data ?? []) as ConexionFathom[]
  const resultados: Array<Record<string, unknown>> = []
  for (const c of conexiones) {
    if (Date.now() - inicio > PRESUPUESTO_MS) {
      resultados.push({ conexion: c.id.slice(0, 8), omitida: true, motivo: 'presupuesto agotado' })
      continue
    }
    const r = await sincronizarConexionPersonal(sb, c, {
      paginas: 1,
      porPagina: 25,
      deadlineMs: Math.min(Date.now() + POR_CONEXION_MS, inicio + PRESUPUESTO_MS),
    })
    resultados.push({ conexion: c.id.slice(0, 8), ...r })
  }

  // Subcuentas con la clave de Fathom del negocio. La configuración se lee SOLO de la subcuenta
  // (`getTenantConfig`, sin fallback a process.env): una variable global de Vercel no puede hacer
  // que todas las subcuentas lean las reuniones de la misma cuenta.
  const { data: tenants, error: tenantsErr } = await sb.from('tenants').select('id, slug').eq('status', 'active')
  if (tenantsErr) return NextResponse.json({ error: tenantsErr.message }, { status: 500 })
  const subcuentas: Array<Record<string, unknown>> = []
  for (const tn of (tenants ?? []) as Array<{ id: string; slug: string }>) {
    if (Date.now() - inicio > PRESUPUESTO_MS) {
      // Solo se declara el corte de las que tenían algo que hacer; el resto no se nombra.
      continue
    }
    const cfg = await getTenantConfig(tn.id, true)
    const key = cfg.FATHOM_API_KEY
    if (!key) continue
    const deadlineMs = Math.min(Date.now() + POR_SUBCUENTA_MS, inicio + PRESUPUESTO_MS)
    try {
      // Estado de la pasada anterior: cursor de atraso y si el atraso ya estaba completo. Se lee
      // del historial (misma tabla que usa recordSyncRun), sin tabla nueva ni migración.
      const { data: previa, error: previaErr } = await sb
        .from('integration_sync_runs')
        .select('detail')
        .eq('tenant_id', tn.id)
        .eq('job', 'fathom-citas')
        .in('status', ['ok', 'error', 'timeout'])
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (previaErr) throw previaErr
      const detallePrevio = (previa?.detail ?? null) as { siguienteCursor?: unknown; atrasoCompleto?: unknown } | null
      const cursorGuardado =
        typeof detallePrevio?.siguienteCursor === 'string' && detallePrevio.siguienteCursor.length > 0
          ? detallePrevio.siguienteCursor
          : null
      const alDiaPrevio = detallePrevio?.atrasoCompleto === true

      const r = await recordSyncRun(
        sb,
        { tenantId: tn.id, provider: 'fathom', job: 'fathom-citas', trigger: 'cron', secrets: [key] },
        async () => {
          // 1) La página más reciente siempre: las llamadas nuevas entran aunque quede atraso.
          const recientes = await sincronizarFathomSubcuenta(sb, tn.id, key, {
            paginas: PAGINAS_RECIENTES,
            porPagina: POR_PAGINA,
            deadlineMs,
          })
          // 2) Atraso: si queda presupuesto y no estaba al día, seguir desde el cursor guardado
          // (o desde la página siguiente a la reciente si aún no hay cursor). Si se agota el plazo,
          // el cursor queda anotado y la próxima pasada continúa.
          let atraso: ResumenSyncFathomSubcuenta | null = null
          const cursorAtraso = cursorGuardado ?? recientes.siguienteCursor
          if (!alDiaPrevio && cursorAtraso && Date.now() < deadlineMs) {
            atraso = await sincronizarFathomSubcuenta(sb, tn.id, key, {
              cursor: cursorAtraso,
              paginas: MAX_PAGINAS_ATRASO,
              porPagina: POR_PAGINA,
              deadlineMs,
            })
          }
          return sumar(recientes, atraso, cursorGuardado, alDiaPrevio)
        },
        (r) => ({
          rowsWritten: r.emparejadas,
          failures: r.fallidas > 0 ? [`${r.fallidas} reuniones no se pudieron procesar`] : [],
          detail: {
            paginas: r.pages,
            emparejadas: r.emparejadas,
            yaImportadas: r.ya_importadas,
            enRevision: r.a_revision_ambiguas + r.a_revision_sin_candidatos,
            yaEnRevision: r.ya_en_revision,
            sinIdentificador: r.sin_identificador,
            fallidas: r.fallidas,
            cortado: r.cortado,
            // Estado para la pasada siguiente: cursor opaco de Fathom y si el atraso ya terminó.
            siguienteCursor: r.siguienteCursor,
            atrasoCompleto: r.atrasoCompleto,
          },
        })
      )
      // El cursor opaco no viaja en la respuesta; sí queda en el historial para la próxima pasada.
      subcuentas.push({
        subcuenta: tn.slug,
        pages: r.pages,
        emparejadas: r.emparejadas,
        ya_importadas: r.ya_importadas,
        a_revision_ambiguas: r.a_revision_ambiguas,
        a_revision_sin_candidatos: r.a_revision_sin_candidatos,
        ya_en_revision: r.ya_en_revision,
        sin_identificador: r.sin_identificador,
        fallidas: r.fallidas,
        cortado: r.cortado,
        atrasoCompleto: r.atrasoCompleto,
        cursorPendiente: r.cursorPendiente,
      })
    } catch (e) {
      if (e instanceof SyncBusyError) {
        subcuentas.push({ subcuenta: tn.slug, omitida: true, motivo: 'sincronización manual en curso' })
      } else {
        // Una subcuenta que falla no tumba a las demás: se anota y se sigue.
        subcuentas.push({ subcuenta: tn.slug, error: e instanceof Error ? e.message : 'Error al sincronizar Fathom' })
      }
    }
  }

  return NextResponse.json({ ok: true, conexiones: conexiones.length, resultados, subcuentas })
}
