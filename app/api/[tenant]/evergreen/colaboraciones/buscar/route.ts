import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'
import { crearBusquedaColaborador, getColabApifyConfig, reconciliarBusquedasColab } from '@/lib/colaboraciones/apify'
import {
  ESTADOS_PROSPECTO,
  LIMITES_COLAB,
  PLATAFORMAS_COLAB,
  esEstadoProspecto,
  esPlataformaColab,
  validarBusquedaColaborador,
} from '@/lib/colaboraciones/tipos'
import { patronContiene } from '@/lib/search/like'

export const runtime = 'nodejs'
export const maxDuration = 60

const ROLES_PERMITIDOS = ['admin', 'director', 'manager', 'marketing']

const COLUMNAS_PROSPECTO =
  'id, job_id, plataforma, tipo, nombre, handle, url_perfil, email, telefono, seguidores, nicho, pais, ciudad, bio, estado, email_origen, fecha_contacto, notas, created_at, updated_at'
const COLUMNAS_JOB = 'id, plataforma, tipo, estado, resultados, error, input_json, run_id, created_at, completed_at'

function svc(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

async function requireRole(tenantSlug: string) {
  const t = await requireTenant(tenantSlug)
  if ('error' in t) return { error: t.error }
  if (!t.role || !ROLES_PERMITIDOS.includes(t.role)) {
    return { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) }
  }
  return t
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireRole(tenant)
  if ('error' in auth) return auth.error
  const sb = svc()
  const cfgEnv = await getTenantConfigWithFallback(auth.tenantId, true)
  const cfg = getColabApifyConfig(cfgEnv)
  const url = new URL(req.url)

  // Solo se consulta Apify cuando la pantalla lo pide (carga inicial, Actualizar o tras lanzar);
  // filtrar o teclear en la búsqueda no gasta llamadas al proveedor.
  if (cfg && url.searchParams.get('reconciliar') === '1') {
    try {
      await reconciliarBusquedasColab(sb, cfg, auth.tenantId)
    } catch (error) {
      console.warn(
        'No se pudieron reconciliar las búsquedas de colaboraciones:',
        error instanceof Error ? error.message : error
      )
    }
  }
  const estado = url.searchParams.get('estado')
  const plataforma = url.searchParams.get('plataforma')
  const patron = patronContiene(url.searchParams.get('q') || '')

  let query = sb.from('colab_prospects').select(COLUMNAS_PROSPECTO).eq('tenant_id', auth.tenantId)
  if (esEstadoProspecto(estado)) query = query.eq('estado', estado)
  if (esPlataformaColab(plataforma)) query = query.eq('plataforma', plataforma)
  if (patron) {
    query = query.or(`nombre.ilike.${patron},handle.ilike.${patron},nicho.ilike.${patron}`)
  }
  const { data: prospects, error: prospectsError } = await query
    .order('updated_at', { ascending: false })
    .limit(LIMITES_COLAB.maxProspectosListado)
  if (prospectsError) {
    return NextResponse.json({ error: 'No se pudo leer el pipeline de colaboradores' }, { status: 500 })
  }

  const conteosResult = await Promise.all(
    ESTADOS_PROSPECTO.map((e) =>
      sb
        .from('colab_prospects')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', auth.tenantId)
        .eq('estado', e)
    )
  )
  if (conteosResult.some((r) => r.error)) {
    return NextResponse.json({ error: 'No se pudieron contar los prospectos por estado' }, { status: 500 })
  }
  const conteos: Record<string, number> = {}
  ESTADOS_PROSPECTO.forEach((e, i) => {
    conteos[e] = conteosResult[i].count ?? 0
  })
  const total = Object.values(conteos).reduce((acc, n) => acc + n, 0)

  const { data: jobs, error: jobsError } = await sb
    .from('colab_search_jobs')
    .select(COLUMNAS_JOB)
    .eq('tenant_id', auth.tenantId)
    .order('created_at', { ascending: false })
    .limit(12)
  if (jobsError) {
    return NextResponse.json({ error: 'No se pudieron leer las búsquedas recientes' }, { status: 500 })
  }

  return NextResponse.json({
    configurado: !!cfg,
    plataformas: PLATAFORMAS_COLAB.map((p) => ({ id: p, actor: cfg?.actores[p] ?? null })),
    prospects: prospects || [],
    conteos,
    total,
    jobs: jobs || [],
    limiteListado: LIMITES_COLAB.maxProspectosListado,
  })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireRole(tenant)
  if ('error' in auth) return auth.error

  const body = (await req.json().catch(() => null)) as unknown
  const validacion = validarBusquedaColaborador(body)
  if (!validacion.ok) return NextResponse.json({ error: validacion.error }, { status: 400 })

  const cfgEnv = await getTenantConfigWithFallback(auth.tenantId, true)
  const cfg = getColabApifyConfig(cfgEnv)
  if (!cfg) {
    return NextResponse.json(
      {
        error: 'Apify no está configurado: añade el API Token en Configuración → Integraciones.',
        code: 'apify_no_configurado',
      },
      { status: 400 }
    )
  }

  const result = await crearBusquedaColaborador(svc(), auth.tenantId, auth.userId, validacion.data, cfg)
  if (!result.ok) {
    const status = result.codigo === 'limites' ? 429 : result.codigo === 'sin_configurar' ? 400 : 502
    return NextResponse.json({ error: result.error, code: result.codigo }, { status })
  }
  return NextResponse.json({ ok: true, jobId: result.jobId, runId: result.runId, reutilizado: result.reutilizado })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireRole(tenant)
  if ('error' in auth) return auth.error

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body.id !== 'string' || body.id.length > 80) {
    return NextResponse.json({ error: 'Falta el prospecto a actualizar' }, { status: 400 })
  }
  const update: Record<string, unknown> = {}
  if (body.estado !== undefined) {
    if (!esEstadoProspecto(body.estado)) return NextResponse.json({ error: 'Estado no válido' }, { status: 400 })
    update.estado = body.estado
    if (body.estado === 'contactado' && body.fecha_contacto === undefined) {
      update.fecha_contacto = new Date().toISOString()
    }
  }
  if (body.notas !== undefined) {
    if (body.notas !== null && typeof body.notas !== 'string') {
      return NextResponse.json({ error: 'Las notas deben ser texto' }, { status: 400 })
    }
    const notas = typeof body.notas === 'string' ? body.notas.trim().slice(0, 2000) : null
    update.notas = notas || null
  }
  if (body.email !== undefined) {
    if (body.email !== null && typeof body.email !== 'string') {
      return NextResponse.json({ error: 'El email debe ser texto' }, { status: 400 })
    }
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Email no válido' }, { status: 400 })
    }
    update.email = email || null
    if (email) update.email_origen = 'web'
  }
  if (body.fecha_contacto !== undefined) {
    if (body.fecha_contacto === null || body.fecha_contacto === '') {
      update.fecha_contacto = null
    } else if (typeof body.fecha_contacto === 'string' && !Number.isNaN(Date.parse(body.fecha_contacto))) {
      update.fecha_contacto = new Date(body.fecha_contacto).toISOString()
    } else {
      return NextResponse.json({ error: 'Fecha de contacto no válida' }, { status: 400 })
    }
  }
  if (!Object.keys(update).length) return NextResponse.json({ error: 'Nada que actualizar' }, { status: 400 })
  update.updated_at = new Date().toISOString()

  const { data, error } = await svc()
    .from('colab_prospects')
    .update(update)
    .eq('tenant_id', auth.tenantId)
    .eq('id', body.id)
    .select(COLUMNAS_PROSPECTO)
    .maybeSingle()
  if (error) return NextResponse.json({ error: 'No se pudo actualizar el prospecto' }, { status: 500 })
  if (!data) return NextResponse.json({ error: 'Prospecto no encontrado' }, { status: 404 })
  return NextResponse.json({ ok: true, prospect: data })
}
