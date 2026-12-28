import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { requirePantalla } from '@/lib/auth/requirePantalla'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'
import { crearBusquedaColaborador, getColabApifyActores, reconciliarBusquedasColab } from '@/lib/colaboraciones/apify'
import { listarCuentasApifyEjecutables, listarCuentasApifyPublicas } from '@/lib/colaboraciones/apify-cuentas'
import {
  ESTADOS_PROSPECTO,
  LIMITES_COLAB,
  esCanalContacto,
  esEstadoProspecto,
  esPlataformaColab,
  esTipoColaborador,
  validarBusquedaColaborador,
  type EstadoProspecto,
} from '@/lib/colaboraciones/tipos'
import { patronContiene } from '@/lib/search/like'

export const runtime = 'nodejs'
export const maxDuration = 60

const PANTALLA = '/marketing/afiliados/buscar'
// El setter capta colaboradoras: busca, añade prospectos y los mueve por el pipeline. Dar de alta a una colaboradora
// (crear su cuenta y fijar su % de comisión) sigue siendo cosa de dirección: ver `colaboradores` (admin/director).
const ROLES_PERMITIDOS = ['admin', 'director', 'manager', 'marketing', 'setter']
// Las cuentas de Apify gastan dinero: su titular y su consumo son de quien las administra, no de quien capta.
const ADMINISTRAN_APIFY = ['admin', 'director', 'manager', 'marketing']

const COLUMNAS_PROSPECTO =
  'id, job_id, plataforma, tipo, nombre, handle, url_perfil, email, telefono, seguidores, nicho, pais, ciudad, bio, estado, email_origen, fecha_contacto, notas, canal_contacto, respondido_at, reunion_at, alta_at, descartado_at, motivo_descarte, crm_contact_id, colaborador_id, metadata_json, created_at, updated_at'
const COLUMNAS_JOB = 'id, plataforma, tipo, estado, resultados, error, input_json, created_at'

type FilaMetrica = {
  plataforma: string
  estado: string
  total: number | string
  contactados: number | string
  respondidos: number | string
  reuniones: number | string
  altas: number | string
  descartados: number | string
}

type ProspectoActual = {
  id: string
  fecha_contacto: string | null
  respondido_at: string | null
  reunion_at: string | null
  alta_at: string | null
  descartado_at: string | null
  crm_contact_id: string | null
  colaborador_id: string | null
}

function svc(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

async function requireRole(tenantSlug: string) {
  const t = await requireTenant(tenantSlug)
  if ('error' in t) return { error: t.error }
  // La setter pasa por la pantalla: si se le ha quitado en Usuarios, tampoco puede llamar aquí.
  if (t.role && t.role !== 'setter' && ROLES_PERMITIDOS.includes(t.role)) return t
  // La colaboradora tiene el prefijo entero de su sección, pero el buscador de prospección no es suyo.
  if (!t.role || t.role === 'affiliate') {
    return { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) }
  }
  return requirePantalla(tenantSlug, PANTALLA)
}

function textoOpcional(v: unknown, max: number): string | null | undefined {
  if (v === undefined) return undefined
  if (v === null) return null
  if (typeof v !== 'string') return undefined
  const t = v.trim().slice(0, max)
  return t || null
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireRole(tenant)
  if ('error' in auth) return auth.error
  const sb = svc()
  const cfgEnv = await getTenantConfigWithFallback(auth.tenantId, true)
  const cuentasRes = await listarCuentasApifyPublicas(sb, auth.tenantId, cfgEnv)
  if (!cuentasRes.ok) return NextResponse.json({ error: cuentasRes.error }, { status: 500 })
  const cuentasApify = cuentasRes.cuentas
  const configurado = cuentasApify.some((c) => c.estado === 'activa' && !c.indescifrable)
  const url = new URL(req.url)

  // Solo se consulta Apify cuando la pantalla lo pide (carga inicial, Actualizar o tras lanzar);
  // filtrar o teclear en la búsqueda no gasta llamadas al proveedor.
  if (configurado && url.searchParams.get('reconciliar') === '1') {
    try {
      await reconciliarBusquedasColab(sb, cfgEnv, auth.tenantId)
    } catch (error) {
      console.warn(
        'No se pudieron reconciliar las búsquedas de colaboraciones:',
        error instanceof Error ? error.message : error
      )
    }
  }

  // Uno o varios separados por comas: «por escribir» son los nuevos y los que encajan.
  const estados = (url.searchParams.get('estado') || '').split(',').filter((estado) => esEstadoProspecto(estado))
  const plataforma = url.searchParams.get('plataforma')
  const tipo = url.searchParams.get('tipo')
  const canal = url.searchParams.get('canal')
  const patron = patronContiene(url.searchParams.get('q') || '')
  const patronPais = patronContiene(url.searchParams.get('pais') || '')
  const conEmail = url.searchParams.get('conEmail') === '1'
  const orden = url.searchParams.get('orden') || 'recientes'

  let query = sb.from('colab_prospects').select(COLUMNAS_PROSPECTO, { count: 'exact' }).eq('tenant_id', auth.tenantId)
  if (estados.length > 0) query = query.in('estado', estados)
  if (esPlataformaColab(plataforma)) query = query.eq('plataforma', plataforma)
  if (esTipoColaborador(tipo)) query = query.eq('tipo', tipo)
  if (esCanalContacto(canal)) query = query.eq('canal_contacto', canal)
  if (conEmail) query = query.not('email', 'is', null)
  if (patronPais) query = query.ilike('pais', patronPais)
  if (patron) {
    query = query.or(`nombre.ilike.${patron},handle.ilike.${patron},nicho.ilike.${patron},bio.ilike.${patron}`)
  }
  if (orden === 'nombre') query = query.order('nombre', { ascending: true })
  else if (orden === 'seguidores') query = query.order('seguidores', { ascending: false, nullsFirst: false })
  else query = query.order('updated_at', { ascending: false })

  const [prospectsRes, metricasRes, jobsRes] = await Promise.all([
    query.limit(LIMITES_COLAB.maxProspectosListado),
    sb.rpc('colab_prospect_metricas', { p_tenant_id: auth.tenantId }),
    sb
      .from('colab_search_jobs')
      .select(COLUMNAS_JOB)
      .eq('tenant_id', auth.tenantId)
      .order('created_at', { ascending: false })
      .limit(12),
  ])

  if (prospectsRes.error) {
    return NextResponse.json({ error: 'No se pudo leer el pipeline de colaboradores' }, { status: 500 })
  }
  if (metricasRes.error) {
    return NextResponse.json({ error: 'No se pudieron calcular las métricas del pipeline' }, { status: 500 })
  }
  if (jobsRes.error) {
    return NextResponse.json({ error: 'No se pudieron leer las búsquedas recientes' }, { status: 500 })
  }

  const filas = ((metricasRes.data ?? []) as FilaMetrica[]).map((f) => ({
    plataforma: String(f.plataforma),
    estado: String(f.estado),
    total: Number(f.total) || 0,
    contactados: Number(f.contactados) || 0,
    respondidos: Number(f.respondidos) || 0,
    reuniones: Number(f.reuniones) || 0,
    altas: Number(f.altas) || 0,
    descartados: Number(f.descartados) || 0,
  }))
  const conteos: Record<string, number> = {}
  for (const e of ESTADOS_PROSPECTO) conteos[e] = 0
  for (const f of filas) {
    if (f.estado in conteos) conteos[f.estado] += f.total
  }
  const total = Object.values(conteos).reduce((acc, n) => acc + n, 0)

  return NextResponse.json({
    configurado,
    hayCuentasApify: cuentasApify.length > 0,
    // Titular y consumo de cada cuenta: solo para quien las administra.
    cuentasApify: auth.role && ADMINISTRAN_APIFY.includes(auth.role) ? cuentasApify : [],
    prospects: prospectsRes.data || [],
    metricas: filas,
    conteos,
    total,
    totalFiltrado: prospectsRes.count ?? prospectsRes.data?.length ?? 0,
    jobs: jobsRes.data || [],
    limiteListado: LIMITES_COLAB.maxProspectosListado,
  })
}

async function crearContactoCrm(
  sb: SupabaseClient,
  tenantId: string,
  userId: string,
  prospectoId: string
): Promise<NextResponse> {
  const { data: prospectoData, error: prospectoError } = await sb
    .from('colab_prospects')
    .select(
      'id, plataforma, tipo, nombre, handle, url_perfil, email, telefono, pais, notas, crm_contact_id, metadata_json'
    )
    .eq('tenant_id', tenantId)
    .eq('id', prospectoId)
    .maybeSingle()
  if (prospectoError) return NextResponse.json({ error: 'No se pudo leer el prospecto' }, { status: 500 })
  if (!prospectoData) return NextResponse.json({ error: 'Prospecto no encontrado' }, { status: 404 })
  const p = prospectoData as {
    id: string
    plataforma: string
    nombre: string
    handle: string | null
    url_perfil: string | null
    email: string | null
    telefono: string | null
    pais: string | null
    notas: string | null
    crm_contact_id: string | null
    metadata_json: { empresa?: unknown } | null
  }

  if (p.crm_contact_id) {
    const { data: existente, error: existenteError } = await sb
      .from('contacts')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('id', p.crm_contact_id)
      .maybeSingle()
    if (existenteError) return NextResponse.json({ error: 'No se pudo comprobar el contacto del CRM' }, { status: 500 })
    if (existente) return NextResponse.json({ ok: true, contactId: existente.id, creado: false })
  }

  const partes = p.nombre.trim().split(/\s+/).filter(Boolean)
  const firstName = partes[0] || p.nombre
  const lastName = partes.slice(1).join(' ') || null
  const empresa = typeof p.metadata_json?.empresa === 'string' ? p.metadata_json.empresa : null
  const instagram = p.plataforma === 'instagram' && p.handle ? p.handle : null
  const ahora = new Date().toISOString()
  const origen = `Prospecto de colaboraciones · ${p.plataforma}${p.url_perfil ? ` · ${p.url_perfil}` : ''}`
  const notas = [p.notas?.trim(), origen].filter(Boolean).join('\n').slice(0, 4000)

  let contactId: string | null = null
  let creado = false
  if (p.email || p.telefono) {
    // Mismo resolvedor atómico que usan los webhooks: deduplica por email o teléfono
    // normalizado y sigue las fusiones sin dejar dos fichas de la misma persona.
    const { data: resuelto, error: resolverError } = await sb
      .rpc('contacts_get_or_create', {
        p_tenant_id: tenantId,
        p_email: p.email || null,
        p_phone: p.telefono || null,
        p_full_name: p.nombre,
        p_first_name: firstName,
        p_last_name: lastName,
        p_instagram: instagram,
      })
      .single()
    if (resolverError || !resuelto) {
      return NextResponse.json(
        { error: resolverError?.message || 'No se pudo resolver el contacto en el CRM' },
        { status: 500 }
      )
    }
    const fila = resuelto as { id: string; created: boolean }
    contactId = fila.id
    creado = !!fila.created
  } else {
    const { data: insertado, error: insertError } = await sb
      .from('contacts')
      .insert({
        tenant_id: tenantId,
        first_name: firstName,
        last_name: lastName,
        full_name: [firstName, lastName].filter(Boolean).join(' '),
        email: null,
        phone: null,
        country: p.pais || null,
        company_name: empresa,
        instagram,
        notes: notas || null,
        first_seen_at: ahora,
        last_seen_at: ahora,
      })
      .select('id')
      .single()
    if (insertError || !insertado) {
      return NextResponse.json(
        { error: insertError?.message || 'No se pudo crear el contacto en el CRM' },
        { status: 500 }
      )
    }
    contactId = insertado.id
    creado = true
  }

  if (creado && contactId) {
    const { error: extraError } = await sb
      .from('contacts')
      .update({ country: p.pais || null, company_name: empresa, notes: notas || null })
      .eq('tenant_id', tenantId)
      .eq('id', contactId)
    if (extraError) console.error('[colaboraciones] contacto CRM sin campos extra:', extraError.message)
    const { error: auditError } = await sb.from('audit_logs').insert({
      tenant_id: tenantId,
      actor_user_id: userId,
      entity_type: 'contact',
      entity_id: contactId,
      action: 'create',
      new_values: { full_name: p.nombre, email: p.email, phone: p.telefono, origen: 'colaboraciones' },
    })
    if (auditError) console.error('[colaboraciones] contacto CRM sin auditoría:', auditError.message)
  }

  const { error: linkError } = await sb
    .from('colab_prospects')
    .update({ crm_contact_id: contactId, updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('id', p.id)
  if (linkError) return NextResponse.json({ error: 'No se pudo enlazar el prospecto con el CRM' }, { status: 500 })

  return NextResponse.json({ ok: true, contactId, creado })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireRole(tenant)
  if ('error' in auth) return auth.error

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Payload inválido' }, { status: 400 })

  if (body.accion === 'al_crm') {
    if (typeof body.prospectoId !== 'string' || !body.prospectoId || body.prospectoId.length > 80) {
      return NextResponse.json({ error: 'Falta el prospecto a enviar al CRM' }, { status: 400 })
    }
    return crearContactoCrm(svc(), auth.tenantId, auth.userId, body.prospectoId)
  }

  const validacion = validarBusquedaColaborador(body)
  if (!validacion.ok) return NextResponse.json({ error: validacion.error }, { status: 400 })

  const sb = svc()
  const cfgEnv = await getTenantConfigWithFallback(auth.tenantId, true)
  const cuentasRes = await listarCuentasApifyEjecutables(sb, auth.tenantId, cfgEnv)
  if (!cuentasRes.ok) return NextResponse.json({ error: cuentasRes.error }, { status: 500 })
  if (cuentasRes.cuentas.length === 0) {
    return NextResponse.json(
      {
        error:
          auth.role === 'setter'
            ? 'Apify no está configurado en esta subcuenta: pide a dirección que conecte una cuenta.'
            : 'Apify no está configurado: conecta una cuenta de Apify o añade el API Token en Configuración → Integraciones.',
        code: 'apify_no_configurado',
      },
      { status: 400 }
    )
  }

  const result = await crearBusquedaColaborador(
    sb,
    auth.tenantId,
    auth.userId,
    validacion.data,
    getColabApifyActores(cfgEnv),
    cuentasRes.cuentas
  )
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
  if (!body || typeof body.id !== 'string' || !body.id || body.id.length > 80) {
    return NextResponse.json({ error: 'Falta el prospecto a actualizar' }, { status: 400 })
  }
  // Pasar a «ganado» o enlazar una colaboradora equivale a darla de alta: no es cosa del setter.
  if (auth.role === 'setter' && (body.estado === 'ganado' || body.colaborador_id !== undefined)) {
    return NextResponse.json({ error: 'El alta de colaboradoras la hace dirección' }, { status: 403 })
  }
  const sb = svc()
  const { data: actualData, error: actualError } = await sb
    .from('colab_prospects')
    .select('id, fecha_contacto, respondido_at, reunion_at, alta_at, descartado_at, crm_contact_id, colaborador_id')
    .eq('tenant_id', auth.tenantId)
    .eq('id', body.id)
    .maybeSingle()
  if (actualError) return NextResponse.json({ error: 'No se pudo leer el prospecto' }, { status: 500 })
  if (!actualData) return NextResponse.json({ error: 'Prospecto no encontrado' }, { status: 404 })
  const actual = actualData as ProspectoActual

  const ahora = new Date().toISOString()
  const update: Record<string, unknown> = {}

  if (body.estado !== undefined) {
    if (!esEstadoProspecto(body.estado)) return NextResponse.json({ error: 'Estado no válido' }, { status: 400 })
    const estado = body.estado as EstadoProspecto
    update.estado = estado
    const esContactadoOAvanzado = ['contactado', 'respondido', 'reunion', 'ganado'].includes(estado)
    if (esContactadoOAvanzado && !actual.fecha_contacto) update.fecha_contacto = ahora
    if (['respondido', 'reunion'].includes(estado) && !actual.respondido_at) update.respondido_at = ahora
    if (estado === 'reunion' && !actual.reunion_at) update.reunion_at = ahora
    if (estado === 'ganado' && !actual.alta_at) update.alta_at = ahora
    if (estado === 'descartado' && !actual.descartado_at) update.descartado_at = ahora
  }

  if (body.canal_contacto !== undefined) {
    if (body.canal_contacto === null || body.canal_contacto === '') {
      update.canal_contacto = null
    } else if (typeof body.canal_contacto === 'string' && esCanalContacto(body.canal_contacto)) {
      update.canal_contacto = body.canal_contacto
    } else {
      return NextResponse.json({ error: 'Canal de contacto no válido' }, { status: 400 })
    }
  }

  if (body.notas !== undefined) {
    if (body.notas !== null && typeof body.notas !== 'string') {
      return NextResponse.json({ error: 'Las notas deben ser texto' }, { status: 400 })
    }
    const notas = typeof body.notas === 'string' ? body.notas.trim().slice(0, 2000) : null
    update.notas = notas || null
  }

  if (body.motivo_descarte !== undefined) {
    const motivo = textoOpcional(body.motivo_descarte, 500)
    if (motivo === undefined) return NextResponse.json({ error: 'Motivo de descarte no válido' }, { status: 400 })
    update.motivo_descarte = motivo
  }

  if (body.telefono !== undefined) {
    const telefono = textoOpcional(body.telefono, 80)
    if (telefono === undefined) return NextResponse.json({ error: 'Teléfono no válido' }, { status: 400 })
    update.telefono = telefono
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
    update.email_origen = email ? 'web' : null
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

  if (body.colaborador_id !== undefined) {
    if (body.colaborador_id === null || body.colaborador_id === '') {
      update.colaborador_id = null
    } else if (typeof body.colaborador_id === 'string' && body.colaborador_id.length <= 80) {
      const { data: colaborador, error: colabError } = await sb
        .from('collaborator_profiles')
        .select('id')
        .eq('tenant_id', auth.tenantId)
        .eq('id', body.colaborador_id)
        .maybeSingle()
      if (colabError) return NextResponse.json({ error: 'No se pudo comprobar el colaborador' }, { status: 500 })
      if (!colaborador)
        return NextResponse.json({ error: 'Colaborador no encontrado en la subcuenta' }, { status: 400 })
      update.colaborador_id = colaborador.id
      if (body.estado === undefined) update.estado = 'ganado'
      if (!actual.alta_at && body.estado !== 'descartado') update.alta_at = ahora
    } else {
      return NextResponse.json({ error: 'Colaborador no válido' }, { status: 400 })
    }
  }

  if (!Object.keys(update).length) return NextResponse.json({ error: 'Nada que actualizar' }, { status: 400 })
  update.updated_at = ahora

  const { data, error } = await sb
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
