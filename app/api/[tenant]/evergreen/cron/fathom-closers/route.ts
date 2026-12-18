import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { getTenantConfig } from '@/lib/config'
import { esTablaInexistente, sincronizarConexionPersonal, type ConexionFathom } from '@/lib/fathom/conexion-personal'
import { sincronizarFathomSubcuenta } from '@/lib/fathom/sync-subcuenta'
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
const POR_SUBCUENTA_MS = 12_000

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
      const r = await recordSyncRun(
        sb,
        { tenantId: tn.id, provider: 'fathom', job: 'fathom-citas', trigger: 'cron', secrets: [key] },
        () =>
          sincronizarFathomSubcuenta(sb, tn.id, key, {
            paginas: 1,
            porPagina: 25,
            deadlineMs,
          }),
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
          },
        })
      )
      subcuentas.push({ subcuenta: tn.slug, ...r })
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
