import { createClient, type SupabaseClient } from '@supabase/supabase-js'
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
//     conexión personal se quedaban sin grabación hasta que alguien lo pulsaba. Ahora entran aquí,
//     y el atraso se recupera por páginas con un cursor guardado en el historial.
// El presupuesto global (45 s, 15 s de margen bajo los 60 s de la función) se reparte a partes
// iguales entre los trabajos pendientes: cada conexión y cada subcuenta recibe su cuota en el
// momento de empezar, así una conexión que termina pronto deja más margen a la siguiente y una
// conexión lenta no se come el turno de la subcuenta. Un corte por presupuesto no es un fallo: lo
// hecho queda guardado (idempotente) y la siguiente pasada continúa.
const PRESUPUESTO_MS = 45_000
const MIN_TRABAJO_MS = 3_000
const TOPE_CONEXION_MS = 12_000
const TOPE_SUBCUENTA_MS = 40_000
const PAGINAS_RECIENTES = 1
const MAX_PAGINAS_ATRASO = 20
const POR_PAGINA = 25

type Subcuenta = { id: string; slug: string; key: string }
type ResultadoSubcuenta = ResumenSyncFathomSubcuenta & { atrasoCompleto: boolean; cursorPendiente: boolean }

// Cuota justa del tiempo que queda entre los trabajos que aún no han empezado. Nunca pasa del tope
// de ese tipo de trabajo ni del final del presupuesto global.
function cuotaMs(stopAt: number, pendientes: number, topeMs: number): number {
  const restante = Math.max(0, stopAt - Date.now())
  return Math.min(topeMs, Math.floor(restante / Math.max(1, pendientes)))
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
    vistas: recientes.vistas + (atraso?.vistas ?? 0),
    pages: recientes.pages + (atraso?.pages ?? 0),
    emparejadas: recientes.emparejadas + (atraso?.emparejadas ?? 0),
    ya_importadas: recientes.ya_importadas + (atraso?.ya_importadas ?? 0),
    a_revision_ambiguas: recientes.a_revision_ambiguas + (atraso?.a_revision_ambiguas ?? 0),
    a_revision_sin_candidatos: recientes.a_revision_sin_candidatos + (atraso?.a_revision_sin_candidatos ?? 0),
    omitidas: recientes.omitidas + (atraso?.omitidas ?? 0),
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

// Estado de atraso de la pasada anterior, guardado en el detalle del historial (sin tabla nueva).
// Solo cuenta la última pasada terminada: si se terminó el atraso, no se rescata un cursor viejo.
async function leerEstadoAtraso(sb: SupabaseClient, tenantId: string) {
  const { data, error } = await sb
    .from('integration_sync_runs')
    .select('detail')
    .eq('tenant_id', tenantId)
    .eq('job', 'fathom-citas')
    .in('status', ['ok', 'error', 'timeout'])
    .order('started_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw error
  const detalle = (data?.detail ?? null) as { siguienteCursor?: unknown; atrasoCompleto?: unknown } | null
  return {
    cursorGuardado:
      typeof detalle?.siguienteCursor === 'string' && detalle.siguienteCursor.length > 0
        ? detalle.siguienteCursor
        : null,
    alDiaPrevio: detalle?.atrasoCompleto === true,
  }
}

async function trabajoSubcuenta(
  sb: SupabaseClient,
  tn: { id: string; slug: string },
  key: string,
  deadlineMs: number
): Promise<ResultadoSubcuenta> {
  const { cursorGuardado, alDiaPrevio } = await leerEstadoAtraso(sb, tn.id)
  return recordSyncRun(
    sb,
    { tenantId: tn.id, provider: 'fathom', job: 'fathom-citas', trigger: 'cron', secrets: [key] },
    async () => {
      // 1) La página más reciente siempre: las llamadas nuevas entran aunque quede atraso.
      const recientes = await sincronizarFathomSubcuenta(sb, tn.id, key, {
        paginas: PAGINAS_RECIENTES,
        porPagina: POR_PAGINA,
        deadlineMs,
      })
      // 2) Atraso: si queda presupuesto y no estaba al día, seguir desde el cursor guardado (o
      // desde la página siguiente a la reciente si aún no hay cursor). Si se agota el plazo, el
      // cursor queda anotado y la próxima pasada continúa.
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
}

export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  const inicio = Date.now()
  const stopAt = inicio + PRESUPUESTO_MS
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  const { data: conexionesData, error: conexionesErr } = await sb
    .from('user_fathom_connections')
    .select('id,tenant_id,user_id,api_key,status,last_sync_at,last_error,meetings_seen')
    .order('last_sync_at', { ascending: true, nullsFirst: true })
    .limit(50)
  if (conexionesErr && !esTablaInexistente(conexionesErr.message)) {
    return NextResponse.json({ error: conexionesErr.message }, { status: 500 })
  }
  // Tabla de conexiones sin migrar: no es un fallo de la subcuenta; se sigue con las suyas.
  const conexiones = (conexionesErr ? [] : (conexionesData ?? [])) as ConexionFathom[]
  const tablaPersonalPendiente = Boolean(conexionesErr)

  // Subcuentas con la clave de Fathom del negocio. La configuración se lee SOLO de la subcuenta
  // (`getTenantConfig`, sin fallback a process.env): una variable global de Vercel no puede hacer
  // que todas las subcuentas lean las reuniones de la misma cuenta.
  const { data: tenants, error: tenantsErr } = await sb.from('tenants').select('id, slug').eq('status', 'active')
  if (tenantsErr) return NextResponse.json({ error: tenantsErr.message }, { status: 500 })
  const subcuentasConClave: Subcuenta[] = []
  for (const tn of (tenants ?? []) as Array<{ id: string; slug: string }>) {
    const cfg = await getTenantConfig(tn.id, true)
    if (cfg.FATHOM_API_KEY) subcuentasConClave.push({ id: tn.id, slug: tn.slug, key: cfg.FATHOM_API_KEY })
  }

  let pendientes = conexiones.length + subcuentasConClave.length
  const resultados: Array<Record<string, unknown>> = []
  const subcuentas: Array<Record<string, unknown>> = []

  for (const c of conexiones) {
    const cuota = cuotaMs(stopAt, pendientes, TOPE_CONEXION_MS)
    pendientes--
    if (cuota < MIN_TRABAJO_MS) {
      resultados.push({ conexion: c.id.slice(0, 8), omitida: true, motivo: 'presupuesto agotado' })
      continue
    }
    const r = await sincronizarConexionPersonal(sb, c, {
      paginas: 1,
      porPagina: POR_PAGINA,
      deadlineMs: Date.now() + cuota,
    })
    resultados.push({ conexion: c.id.slice(0, 8), ...r })
  }

  for (const tn of subcuentasConClave) {
    const cuota = cuotaMs(stopAt, pendientes, TOPE_SUBCUENTA_MS)
    pendientes--
    if (cuota < MIN_TRABAJO_MS) {
      subcuentas.push({ subcuenta: tn.slug, omitida: true, motivo: 'presupuesto agotado' })
      continue
    }
    const deadlineMs = Date.now() + cuota
    try {
      const r = await trabajoSubcuenta(sb, tn, tn.key, deadlineMs)
      // El cursor opaco no viaja en la respuesta; sí queda en el historial para la próxima pasada.
      subcuentas.push({
        subcuenta: tn.slug,
        vistas: r.vistas,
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

  return NextResponse.json({
    ok: true,
    conexiones: conexiones.length,
    resultados,
    subcuentas,
    ...(tablaPersonalPendiente ? { nota: 'tabla de conexiones personales pendiente' } : {}),
  })
}
