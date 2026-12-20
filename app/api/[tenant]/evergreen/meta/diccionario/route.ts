import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { fetchAllRows } from '@/lib/supabase/paginate'
import {
  auditarDiccionario,
  crearDiccionario,
  idInvalido,
  inferirClase,
  type EntidadMeta,
  type NivelEntidad,
} from '@/lib/meta/diccionario'

export const runtime = 'nodejs'

// GET   /api/[tenant]/evergreen/meta/diccionario?days=30
//   Diccionario de entidades de Meta del tenant: qué anuncios aún no traen el ad_id en la URL, qué IDs vistos
//   en las sesiones no tienen nombre y cómo está clasificada cada campaña (consciencia / conversión).
// PATCH /api/[tenant]/evergreen/meta/diccionario
//   Fija a mano el alias de una entidad o la clase de una campaña. Un alias o una clase manual sobreviven a
//   los syncs; `clase: null` devuelve la campaña a la regla automática.
// Service-role con tenant explícito (RLS no protege aquí) y proyección mínima.
const ROLES = ['admin', 'director', 'manager', 'marketing']
const MAX_DIAS = 90
const MAX_PAGINAS = 20
const NIVELES: NivelEntidad[] = ['campana', 'conjunto', 'anuncio', 'creativo', 'pagina', 'contenido']
// Un único literal (sin concatenar): así el cliente de Supabase tipa la proyección en vez de caer en `string`.
const COLUMNAS =
  'nivel,external_id,nombre,alias_manual,campana_external_id,conjunto_external_id,creativo_external_id,estado,estado_efectivo,objetivo,clase,clase_origen,url_tags,destino_url,tracking_ok,ultima_vez'

const cliente = () =>
  createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requireTenant(tenant)
  if ('error' in t) return t.error
  if (!t.role || !ROLES.includes(t.role)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const dias = Math.min(Math.max(Number(new URL(req.url).searchParams.get('days')) || 30, 1), MAX_DIAS)
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString()
  const sb = cliente()

  const [ent, ses, gas] = await Promise.all([
    fetchAllRows<EntidadMeta>(
      () => sb.from('meta_entidades').select(COLUMNAS).eq('tenant_id', t.tenantId).order('external_id'),
      { maxPages: MAX_PAGINAS }
    ),
    fetchAllRows<{ ad_id: string | null }>(
      () =>
        sb
          .from('analytics_sessions')
          .select('ad_id:raw_parameters->>ad_id')
          .eq('tenant_id', t.tenantId)
          .gte('started_at', desde)
          // Solo las sesiones que traen ad_id: leer todas duplicaría la lectura de «Salud del tracking».
          .not('raw_parameters->>ad_id', 'is', null)
          .order('id'),
      { maxPages: MAX_PAGINAS }
    ),
    fetchAllRows<{ external_id: string; spend: number | string | null }>(
      () => sb.from('campaign_ads').select('external_id,spend').eq('tenant_id', t.tenantId).order('external_id'),
      { maxPages: MAX_PAGINAS }
    ),
  ])
  if (ent.error) {
    return NextResponse.json({ error: 'No se pudo leer el diccionario', requestId: t.requestId }, { status: 500 })
  }

  const diccionario = crearDiccionario(ent.rows)
  // El gasto (últimos 90 días, de campaign_ads) solo ordena la lista: si no se puede leer, se ordena por nombre
  // y cada anuncio queda con gasto null (sin dato), nunca con 0.
  const gastoPorAnuncio = gas.error
    ? undefined
    : new Map(gas.rows.map((g) => [String(g.external_id), Number(g.spend) || 0] as const))
  const auditoria = auditarDiccionario(ent.rows, [], gastoPorAnuncio)

  // IDs de anuncio que llegan en las sesiones: ¿tienen nombre? Si la lectura de sesiones falla se declara
  // como hueco (`idsEnSesiones: null`), nunca como «0 sin nombre».
  let idsEnSesiones: { distintos: number; sinNombre: { id: string; sesiones: number }[] } | null = null
  if (!ses.error) {
    const cuenta = new Map<string, number>()
    for (const s of ses.rows) {
      if (idInvalido(s.ad_id)) continue
      const id = String(s.ad_id).trim()
      cuenta.set(id, (cuenta.get(id) ?? 0) + 1)
    }
    const sinNombre: { id: string; sesiones: number }[] = []
    for (const [id, n] of cuenta) if (!diccionario.entidad('anuncio', id)) sinNombre.push({ id, sesiones: n })
    sinNombre.sort((a, b) => b.sesiones - a.sesiones)
    idsEnSesiones = { distintos: cuenta.size, sinNombre: sinNombre.slice(0, 20) }
  }

  const campanas = ent.rows
    .filter((e) => e.nivel === 'campana')
    .map((e) => ({
      id: e.external_id,
      nombre: diccionario.resolver('campana', e.external_id).nombre,
      objetivo: e.objetivo ?? null,
      estado: e.estado ?? null,
      clase: e.clase ?? null,
      claseOrigen: e.clase_origen ?? null,
    }))

  return NextResponse.json({
    dias,
    truncado: ent.truncated || ses.truncated,
    entidades: ent.rows.length,
    auditoria,
    idsEnSesiones,
    campanas,
  })
}

type Cuerpo = { nivel?: unknown; external_id?: unknown; alias_manual?: unknown; clase?: unknown }

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requireTenant(tenant)
  if ('error' in t) return t.error
  if (!t.role || !ROLES.includes(t.role)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  let body: Cuerpo
  try {
    body = (await req.json()) as Cuerpo
  } catch {
    return NextResponse.json({ error: 'JSON no válido' }, { status: 400 })
  }
  const nivel = body.nivel as NivelEntidad
  const externalId = typeof body.external_id === 'string' ? body.external_id.trim() : ''
  if (!NIVELES.includes(nivel) || !externalId || externalId.length > 200) {
    return NextResponse.json({ error: 'nivel o external_id no válidos' }, { status: 400 })
  }
  const cambios: Record<string, unknown> = {}
  if ('alias_manual' in body) {
    const a = body.alias_manual
    if (a !== null && (typeof a !== 'string' || a.trim().length > 120)) {
      return NextResponse.json({ error: 'alias_manual: texto de hasta 120 caracteres o null' }, { status: 400 })
    }
    cambios.alias_manual = a === null || (a as string).trim() === '' ? null : (a as string).trim()
  }
  const sb = cliente()
  if ('clase' in body) {
    if (nivel !== 'campana') return NextResponse.json({ error: 'La clase solo se fija en campañas' }, { status: 400 })
    const c = body.clase
    if (c !== null && c !== 'consciencia' && c !== 'conversion') {
      return NextResponse.json({ error: 'clase: consciencia, conversion o null' }, { status: 400 })
    }
    if (c === null) {
      // Vuelve a la regla automática: se recalcula con el objetivo y el nombre guardados.
      const { data: fila, error } = await sb
        .from('meta_entidades')
        .select('objetivo, nombre')
        .eq('tenant_id', t.tenantId)
        .eq('nivel', 'campana')
        .eq('external_id', externalId)
        .maybeSingle()
      if (error) return NextResponse.json({ error: 'No se pudo leer la campaña' }, { status: 500 })
      if (!fila) return NextResponse.json({ error: 'Entidad no encontrada' }, { status: 404 })
      cambios.clase = inferirClase(fila.objetivo as string | null, fila.nombre as string | null)
      cambios.clase_origen = 'inferida'
    } else {
      cambios.clase = c
      cambios.clase_origen = 'manual'
    }
  }
  if (Object.keys(cambios).length === 0) return NextResponse.json({ error: 'Nada que cambiar' }, { status: 400 })

  const { data, error } = await sb
    .from('meta_entidades')
    .update(cambios)
    .eq('tenant_id', t.tenantId)
    .eq('nivel', nivel)
    .eq('external_id', externalId)
    .select('nivel, external_id, nombre, alias_manual, clase, clase_origen')
    .maybeSingle()
  if (error) return NextResponse.json({ error: 'No se pudo guardar', requestId: t.requestId }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Entidad no encontrada' }, { status: 404 })
  return NextResponse.json({ ok: true, entidad: data })
}
