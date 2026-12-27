// Acceso de servidor a reseñas, vídeos testimoniales y referidos del alumno (Producto P5).
// Cliente service-role: TODA consulta filtra por `tenant_id` explícito. Las tablas tienen además
// RLS RESTRICTIVE por subcuenta y ningún grant a anon/authenticated.

import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { extraerCodigoRef } from '@/lib/collaborators/ref-signal'
import { esUuid, hubVisible } from './formaciones'
import { primero, type Relacion } from './formaciones-servidor'
import {
  codigoReferidoValido,
  configReferidosPorDefecto,
  enlaceReferido,
  type ConfigReferidos,
  type EstadoReferido,
  type EstadoResena,
  type EstadoVideo,
  type MomentoRecompensa,
} from './resenas'

type FormacionFila = {
  id: string
  program_name: string
  cohort: string | null
  hub_token: string
  referral_code: string | null
  sales?: Relacion<{
    id: string
    tenant_id: string
    contacts?: Relacion<{ id: string; full_name: string | null; tenant_id: string }>
  }>
}

type ResenaFila = {
  id: string
  formation_id: string
  milestone: string
  status: EstadoResena
  rating: number | null
  title: string | null
  body: string | null
  use_permission: boolean
  publish_landing: boolean
  requested_at: string
  submitted_at: string | null
  reviewed_at: string | null
}

type VideoFila = {
  id: string
  formation_id: string
  video_url: string
  use_permission: boolean
  publish_landing: boolean
  status: EstadoVideo
  submitted_at: string
  reviewed_at: string | null
}

type ReferidoFila = {
  id: string
  formation_id: string
  code: string
  contact_id: string
  sale_id: string | null
  status: EstadoReferido
  reward_paid_at: string | null
  created_at: string
  contacts?: Relacion<{ id: string; full_name: string | null; tenant_id: string }>
}

type ConfigFila = {
  activa: boolean
  enlace_base: string | null
  recompensa_momento: MomentoRecompensa
  recompensa_descripcion: string | null
}

function configDeFila(fila: ConfigFila | null): ConfigReferidos {
  if (!fila) return configReferidosPorDefecto()
  const base = configReferidosPorDefecto()
  const momento = (['registro', 'activo', 'pagado'] as readonly string[]).includes(fila.recompensa_momento)
    ? fila.recompensa_momento
    : base.recompensa_momento
  return {
    activa: fila.activa !== false,
    enlace_base: fila.enlace_base ?? null,
    recompensa_momento: momento,
    recompensa_descripcion: fila.recompensa_descripcion ?? null,
  }
}

export type ResenaAdmin = {
  id: string
  formation_id: string
  alumno: string
  programa: string
  cohorte: string | null
  milestone: string
  status: EstadoResena
  rating: number | null
  title: string | null
  body: string | null
  use_permission: boolean
  publish_landing: boolean
  requested_at: string
  submitted_at: string | null
  reviewed_at: string | null
}

export type VideoAdmin = {
  id: string
  formation_id: string
  alumno: string
  programa: string
  cohorte: string | null
  video_url: string
  use_permission: boolean
  publish_landing: boolean
  status: EstadoVideo
  submitted_at: string
  reviewed_at: string | null
}

export type ReferidoAdmin = {
  id: string
  formation_id: string
  referidor: string
  code: string
  contact_id: string
  referido: string
  sale_id: string | null
  status: EstadoReferido
  reward_paid_at: string | null
  created_at: string
}

export type AlumnoResenasAdmin = {
  formation_id: string
  contact_id: string | null
  alumno: string
  programa: string
  cohorte: string | null
  hub_token: string
  referral_code: string | null
  resena_estado: EstadoResena | null
  video_estado: EstadoVideo | null
  referidos_registrados: number
  referidos_activos: number
  referidos_pagados: number
}

export type CargaResenasAdmin =
  | {
      ok: true
      config: ConfigReferidos
      resenas: ResenaAdmin[]
      videos: VideoAdmin[]
      referidos: ReferidoAdmin[]
      alumnos: AlumnoResenasAdmin[]
      truncada: boolean
    }
  | { ok: false; error: string }

/** Carga todo lo necesario para la pantalla de reseñas, vídeos y referidos. */
export async function cargarResenasAdmin(sb: SupabaseClient, tenantId: string): Promise<CargaResenasAdmin> {
  const [configRes, formacionesRes, resenasRes, videosRes, referidosRes] = await Promise.all([
    sb
      .from('student_referral_config')
      .select('activa, enlace_base, recompensa_momento, recompensa_descripcion')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    fetchAllRows<FormacionFila>(() =>
      sb
        .from('student_formations')
        .select(
          'id, program_name, cohort, hub_token, referral_code, sales!inner(id, tenant_id, contacts!inner(id, full_name, tenant_id))'
        )
        .eq('tenant_id', tenantId)
        .eq('sales.tenant_id', tenantId)
        .eq('sales.contacts.tenant_id', tenantId)
        .order('id', { ascending: true })
    ),
    fetchAllRows<ResenaFila>(() =>
      sb
        .from('student_reviews')
        .select(
          'id, formation_id, milestone, status, rating, title, body, use_permission, publish_landing, requested_at, submitted_at, reviewed_at'
        )
        .eq('tenant_id', tenantId)
        .order('requested_at', { ascending: false })
        .order('id', { ascending: true })
    ),
    fetchAllRows<VideoFila>(() =>
      sb
        .from('student_video_testimonials')
        .select('id, formation_id, video_url, use_permission, publish_landing, status, submitted_at, reviewed_at')
        .eq('tenant_id', tenantId)
        .order('submitted_at', { ascending: false })
        .order('id', { ascending: true })
    ),
    fetchAllRows<ReferidoFila>(() =>
      sb
        .from('student_referrals')
        .select(
          'id, formation_id, code, contact_id, sale_id, status, reward_paid_at, created_at, contacts!inner(id, full_name, tenant_id)'
        )
        .eq('tenant_id', tenantId)
        .eq('contacts.tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
    ),
  ])
  if (configRes.error || formacionesRes.error || resenasRes.error || videosRes.error || referidosRes.error) {
    return { ok: false, error: 'No se pudo cargar reseñas y referidos' }
  }
  const config = configDeFila((configRes.data as ConfigFila | null) ?? null)

  type AlumnoBase = {
    formation_id: string
    contact_id: string | null
    alumno: string
    programa: string
    cohorte: string | null
    hub_token: string
    referral_code: string | null
  }
  const alumnosBase: AlumnoBase[] = formacionesRes.rows.map((f) => {
    const venta = primero(f.sales)
    const contacto = primero(venta?.contacts)
    return {
      formation_id: f.id,
      contact_id: contacto?.id ?? null,
      alumno: contacto?.full_name?.trim() || 'Cliente',
      programa: f.program_name,
      cohorte: f.cohort,
      hub_token: f.hub_token,
      referral_code: f.referral_code,
    }
  })
  const porFormacion = new Map(alumnosBase.map((a) => [a.formation_id, a]))
  const nombreDe = (formationId: string) => porFormacion.get(formationId)?.alumno ?? 'Cliente'

  const resenas: ResenaAdmin[] = resenasRes.rows.map((r) => {
    const a = porFormacion.get(r.formation_id)
    return {
      id: r.id,
      formation_id: r.formation_id,
      alumno: a?.alumno ?? 'Cliente',
      programa: a?.programa ?? '',
      cohorte: a?.cohorte ?? null,
      milestone: r.milestone,
      status: r.status,
      rating: r.rating,
      title: r.title,
      body: r.body,
      use_permission: r.use_permission,
      publish_landing: r.publish_landing,
      requested_at: r.requested_at,
      submitted_at: r.submitted_at,
      reviewed_at: r.reviewed_at,
    }
  })

  const videos: VideoAdmin[] = videosRes.rows.map((v) => {
    const a = porFormacion.get(v.formation_id)
    return {
      id: v.id,
      formation_id: v.formation_id,
      alumno: a?.alumno ?? 'Cliente',
      programa: a?.programa ?? '',
      cohorte: a?.cohorte ?? null,
      video_url: v.video_url,
      use_permission: v.use_permission,
      publish_landing: v.publish_landing,
      status: v.status,
      submitted_at: v.submitted_at,
      reviewed_at: v.reviewed_at,
    }
  })

  const referidos: ReferidoAdmin[] = referidosRes.rows.map((r) => {
    const contacto = primero(r.contacts)
    return {
      id: r.id,
      formation_id: r.formation_id,
      referidor: nombreDe(r.formation_id),
      code: r.code,
      contact_id: r.contact_id,
      referido: contacto?.full_name?.trim() || 'Contacto',
      sale_id: r.sale_id,
      status: r.status,
      reward_paid_at: r.reward_paid_at,
      created_at: r.created_at,
    }
  })

  const ultimaResena = new Map<string, EstadoResena>()
  for (const r of resenas) if (!ultimaResena.has(r.formation_id)) ultimaResena.set(r.formation_id, r.status)
  const videoPorFormacion = new Map<string, EstadoVideo>()
  for (const v of videos) videoPorFormacion.set(v.formation_id, v.status)
  const conteo = new Map<string, { registrado: number; activo: number; pagado: number }>()
  for (const r of referidos) {
    const c = conteo.get(r.formation_id) ?? { registrado: 0, activo: 0, pagado: 0 }
    c[r.status] += 1
    conteo.set(r.formation_id, c)
  }

  const alumnos: AlumnoResenasAdmin[] = alumnosBase.map((a) => {
    const c = conteo.get(a.formation_id) ?? { registrado: 0, activo: 0, pagado: 0 }
    return {
      ...a,
      resena_estado: ultimaResena.get(a.formation_id) ?? null,
      video_estado: videoPorFormacion.get(a.formation_id) ?? null,
      referidos_registrados: c.registrado,
      referidos_activos: c.activo,
      referidos_pagados: c.pagado,
    }
  })

  return {
    ok: true,
    config,
    resenas,
    videos,
    referidos,
    alumnos,
    truncada: formacionesRes.truncated || resenasRes.truncated || videosRes.truncated || referidosRes.truncated,
  }
}

export type ResenaHub = {
  id: string
  status: EstadoResena
  rating: number | null
  title: string | null
  body: string | null
  use_permission: boolean
  publish_landing: boolean
  submitted_at: string | null
}

export type VideoHub = {
  status: EstadoVideo
  video_url: string
  use_permission: boolean
  publish_landing: boolean
}

export type ReferidoHub = {
  codigo: string
  enlace: string | null
  recompensa_momento: MomentoRecompensa
  recompensa_descripcion: string | null
}

export type CargaResenasHub =
  | { ok: true; resena: ResenaHub | null; video: VideoHub | null; referido: ReferidoHub | null }
  | { ok: false; error: string }

/** Datos del hub del alumno: su reseña, su vídeo testimonio y su enlace de referido. */
export async function cargarResenasHub(
  sb: SupabaseClient,
  formacion: { id: string; tenant_id: string; referral_code: string | null }
): Promise<CargaResenasHub> {
  const [resenasRes, videoRes, configRes] = await Promise.all([
    sb
      .from('student_reviews')
      .select('id, status, rating, title, body, use_permission, publish_landing, requested_at, submitted_at')
      .eq('tenant_id', formacion.tenant_id)
      .eq('formation_id', formacion.id)
      .order('requested_at', { ascending: false })
      .order('id', { ascending: true }),
    sb
      .from('student_video_testimonials')
      .select('id, formation_id, video_url, use_permission, publish_landing, status, submitted_at, reviewed_at')
      .eq('tenant_id', formacion.tenant_id)
      .eq('formation_id', formacion.id)
      .maybeSingle(),
    sb
      .from('student_referral_config')
      .select('activa, enlace_base, recompensa_momento, recompensa_descripcion')
      .eq('tenant_id', formacion.tenant_id)
      .maybeSingle(),
  ])
  if (resenasRes.error || videoRes.error || configRes.error) {
    return { ok: false, error: 'No se pudo cargar tu opinión y referidos' }
  }

  const filas = (resenasRes.data ?? []) as {
    id: string
    status: EstadoResena
    rating: number | null
    title: string | null
    body: string | null
    use_permission: boolean
    publish_landing: boolean
    submitted_at: string | null
  }[]
  const elegida = filas.find((r) => r.status === 'solicitada') ?? filas[0] ?? null
  const resena: ResenaHub | null = elegida
    ? {
        id: elegida.id,
        status: elegida.status,
        rating: elegida.rating,
        title: elegida.title,
        body: elegida.body,
        use_permission: elegida.use_permission,
        publish_landing: elegida.publish_landing,
        submitted_at: elegida.submitted_at,
      }
    : null

  const v = videoRes.data as VideoFila | null
  const video: VideoHub | null = v
    ? {
        status: v.status,
        video_url: v.video_url,
        use_permission: v.use_permission,
        publish_landing: v.publish_landing,
      }
    : null

  const config = configDeFila((configRes.data as ConfigFila | null) ?? null)
  let referido: ReferidoHub | null = null
  if (config.activa && formacion.referral_code) {
    referido = {
      codigo: formacion.referral_code,
      enlace: enlaceReferido(config.enlace_base, formacion.referral_code),
      recompensa_momento: config.recompensa_momento,
      recompensa_descripcion: config.recompensa_descripcion,
    }
  }
  return { ok: true, resena, video, referido }
}

export type FormacionHubPublica = { id: string; tenant_id: string; referral_code: string | null }

/**
 * Resuelve el token del hub a la formación visible (mismas comprobaciones que el resto de rutas
 * públicas del hub: token UUID, venta/contacto del mismo tenant, subcuenta activa y acceso
 * concedido y no revocado). `status` 404 = no encontrado / no visible; 500 = lectura fallida.
 */
export async function resolverFormacionHubPublica(
  sb: SupabaseClient,
  token: string
): Promise<{ ok: true; formacion: FormacionHubPublica } | { ok: false; status: 404 | 500 }> {
  if (!esUuid(token)) return { ok: false, status: 404 }
  const { data: formacion, error: formacionError } = await sb
    .from('student_formations')
    .select(
      'id, tenant_id, referral_code, access_active, sales!inner(id, tenant_id, status, course_access_granted_at, course_access_revoked_at, contacts!inner(tenant_id))'
    )
    .eq('hub_token', token)
    .maybeSingle()
  if (formacionError) return { ok: false, status: 500 }
  if (!formacion) return { ok: false, status: 404 }
  const f = formacion as unknown as {
    id: string
    tenant_id: string
    referral_code: string | null
    access_active: boolean
    sales?: Relacion<{
      id: string
      tenant_id: string
      status: string | null
      course_access_granted_at: string | null
      course_access_revoked_at: string | null
      contacts?: Relacion<{ tenant_id: string }>
    }>
  }
  const venta = primero(f.sales)
  const contacto = primero(venta?.contacts)
  if (!venta || venta.tenant_id !== f.tenant_id || !contacto || contacto.tenant_id !== f.tenant_id) {
    return { ok: false, status: 404 }
  }
  const { data: tenant, error: tenantError } = await sb
    .from('tenants')
    .select('id, status')
    .eq('id', f.tenant_id)
    .maybeSingle()
  if (tenantError) return { ok: false, status: 500 }
  if (!tenant || (tenant as { status?: string }).status !== 'active') return { ok: false, status: 404 }
  const visible = hubVisible(
    { accessActive: f.access_active },
    {
      status: venta.status,
      courseAccessGrantedAt: venta.course_access_granted_at,
      courseAccessRevokedAt: venta.course_access_revoked_at,
    }
  )
  if (!visible) return { ok: false, status: 404 }
  return { ok: true, formacion: { id: f.id, tenant_id: f.tenant_id, referral_code: f.referral_code } }
}

/**
 * Registra un referido del alumno a partir del payload del webhook (mismo `?ref=` que los
 * colaboradores, pero solo si el código tiene forma de código de alumno y no se resolvió como
 * colaborador antes). No tumba el webhook: un fallo se registra y se sigue.
 */
export async function registrarReferidoAlumno(
  sb: SupabaseClient,
  tenantId: string,
  contactId: string,
  payload: unknown
): Promise<{ registrado: boolean; code?: string }> {
  try {
    const bruto = extraerCodigoRef(payload)
    const code = bruto ? codigoReferidoValido(bruto) : null
    if (!code) return { registrado: false }

    const { data: formacion, error: formacionError } = await sb
      .from('student_formations')
      .select('id, referral_code, sales!inner(contact_id, tenant_id)')
      .eq('tenant_id', tenantId)
      .eq('referral_code', code)
      .eq('sales.tenant_id', tenantId)
      .maybeSingle()
    if (formacionError) {
      console.warn('[referidos] no se pudo resolver el código de alumno:', formacionError.message)
      return { registrado: false }
    }
    if (!formacion) return { registrado: false }
    const f = formacion as unknown as {
      id: string
      sales?: Relacion<{ contact_id: string; tenant_id: string }>
    }
    const venta = primero(f.sales)
    // Nadie se refiere a sí mismo con su propio enlace.
    if (!venta || venta.contact_id === contactId) return { registrado: false }

    const { data: cfg, error: cfgError } = await sb
      .from('student_referral_config')
      .select('activa')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (cfgError) {
      console.warn('[referidos] no se pudo leer la configuración:', cfgError.message)
      return { registrado: false }
    }
    if (cfg && (cfg as { activa?: boolean }).activa === false) return { registrado: false }

    // Si el contacto ya tenía una venta antes de llegar con el enlace, el referido nace activo;
    // el trigger de `sales` solo actúa en ventas nuevas. Un fallo de lectura no tumba el webhook.
    const { data: ventaPrevia, error: ventaError } = await sb
      .from('sales')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('contact_id', contactId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (ventaError) {
      console.warn('[referidos] no se pudo comprobar una venta previa:', ventaError.message)
    }
    const saleId = (ventaPrevia as { id?: string } | null)?.id ?? null

    const { error: insertError } = await sb.from('student_referrals').upsert(
      {
        tenant_id: tenantId,
        formation_id: f.id,
        code,
        contact_id: contactId,
        sale_id: saleId,
        status: saleId ? 'activo' : 'registrado',
      },
      { onConflict: 'tenant_id,contact_id', ignoreDuplicates: true }
    )
    if (insertError) {
      console.warn('[referidos] no se pudo registrar el referido:', insertError.message)
      return { registrado: false }
    }
    return { registrado: true, code }
  } catch (e) {
    console.warn('[referidos] error al registrar el referido:', e instanceof Error ? e.message : e)
    return { registrado: false }
  }
}
