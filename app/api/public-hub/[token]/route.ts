import { NextRequest, NextResponse } from 'next/server'
import { ipDe, limitar } from '@/lib/security/rate-limit'
import {
  agruparRecursosPorEtapa,
  esUuid,
  ETIQUETAS_PLATAFORMA,
  ETIQUETAS_RECURSO,
  hubVisible,
  type EtapaJourneyHub,
  type Plataforma,
  type RecursoHub,
  type TipoRecursoHub,
} from '@/lib/students/formaciones'
import { primero, servicioFormaciones, type Relacion } from '@/lib/students/formaciones-servidor'
import { cargarGamificacionHub } from '@/lib/students/gamificacion-servidor'
import { cargarResenasHub } from '@/lib/students/resenas-servidor'
import { hitosDeAlumno } from '@/lib/students/seguimiento'
import { hitosGuardadosDeFilas, siguientePasoHub } from '@/lib/students/progreso'

export const runtime = 'nodejs'

type FormacionHub = {
  id: string
  tenant_id: string
  program_name: string
  edition: string | null
  cohort: string | null
  start_date: string | null
  created_at: string
  source_platform: string
  access_url: string | null
  access_active: boolean
  hub_first_view_at: string | null
  hub_last_view_at: string | null
  hub_tracking_since: string | null
  referral_code: string | null
  sales?: Relacion<{
    id: string
    tenant_id: string
    status: string | null
    course_access_granted_at: string | null
    course_access_revoked_at: string | null
    contacts?: Relacion<{ full_name: string | null; tenant_id: string }>
  }>
}

type RecursoFila = {
  id: string
  step_id: string | null
  kind: string
  title: string
  description: string | null
  url: string
  position: number
}

const NO_ENCONTRADO = { error: 'Este enlace no está activo' }

// Hub privado del alumno (P1). Ruta pública SIN sesión: el token aleatorio del enlace es la
// credencial. Solo devuelve lo necesario para pintar el hub (sin tenant, sin emails ni ids
// internos de venta/contacto) y solo si el acceso está activo y la venta no está cancelada ni
// revocada. No cachear: revocar el acceso debe surtir efecto en la siguiente petición.
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const lim = limitar(`hub:${ipDe(req.headers)}`, 120, 10 * 60_000)
    if (!lim.ok) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Espera unos minutos.' },
        { status: 429, headers: { 'Retry-After': String(lim.reintentarEnSeg), 'Cache-Control': 'no-store' } }
      )
    }
    const { token } = await params
    if (!esUuid(token))
      return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: { 'Cache-Control': 'no-store' } })
    const sb = servicioFormaciones()

    const { data: formacion, error: formacionError } = await sb
      .from('student_formations')
      .select(
        'id, tenant_id, program_name, edition, cohort, start_date, created_at, source_platform, access_url, access_active, hub_first_view_at, hub_last_view_at, hub_tracking_since, referral_code, sales!inner(id, tenant_id, status, course_access_granted_at, course_access_revoked_at, contacts!inner(full_name, tenant_id))'
      )
      .eq('hub_token', token)
      .maybeSingle()
    if (formacionError) {
      return NextResponse.json(
        { error: 'No se pudo cargar el hub. Inténtalo de nuevo.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      )
    }
    if (!formacion) return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: { 'Cache-Control': 'no-store' } })
    const f = formacion as unknown as FormacionHub
    const venta = primero(f.sales)
    const contacto = primero(venta?.contacts)
    if (!venta || venta.tenant_id !== f.tenant_id || !contacto || contacto.tenant_id !== f.tenant_id) {
      return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: { 'Cache-Control': 'no-store' } })
    }

    const { data: tenant, error: tenantError } = await sb
      .from('tenants')
      .select('id, status')
      .eq('id', f.tenant_id)
      .maybeSingle()
    if (tenantError) {
      return NextResponse.json(
        { error: 'No se pudo cargar el hub. Inténtalo de nuevo.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      )
    }
    if (!tenant || (tenant as { status?: string }).status !== 'active') {
      return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: { 'Cache-Control': 'no-store' } })
    }

    const visible = hubVisible(
      { accessActive: f.access_active },
      {
        status: venta.status,
        courseAccessGrantedAt: venta.course_access_granted_at,
        courseAccessRevokedAt: venta.course_access_revoked_at,
      }
    )
    if (!visible) return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: { 'Cache-Control': 'no-store' } })

    const [recursosRes, pasosRes, sesionesRes, valoracionesRes, hitosRes] = await Promise.all([
      sb
        .from('student_hub_resources')
        .select('id, step_id, kind, title, description, url, position')
        .eq('tenant_id', f.tenant_id)
        .eq('formation_id', f.id)
        .order('position', { ascending: true })
        .order('created_at', { ascending: true }),
      sb
        .from('student_journey_steps')
        .select('id, name, category, position')
        .eq('tenant_id', f.tenant_id)
        .order('position', { ascending: true }),
      sb
        .from('student_sessions')
        .select('id, title, kind, module, teacher, held_at, url')
        .eq('tenant_id', f.tenant_id)
        .eq('formation_id', f.id)
        .order('held_at', { ascending: false })
        .limit(200),
      sb
        .from('student_session_ratings')
        .select('session_id, class_rating, teacher_rating, comment')
        .eq('tenant_id', f.tenant_id)
        .eq('formation_id', f.id),
      sb
        .from('student_formation_milestones')
        .select('milestone, achieved_at')
        .eq('tenant_id', f.tenant_id)
        .eq('formation_id', f.id),
    ])
    if (recursosRes.error || pasosRes.error || sesionesRes.error || valoracionesRes.error || hitosRes.error) {
      return NextResponse.json(
        { error: 'No se pudo cargar el hub. Inténtalo de nuevo.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      )
    }
    const miValoracion = new Map(
      (
        (valoracionesRes.data ?? []) as unknown as {
          session_id: string
          class_rating: number
          teacher_rating: number | null
          comment: string | null
        }[]
      ).map((v) => [v.session_id, v])
    )
    const clases = (
      (sesionesRes.data ?? []) as unknown as {
        id: string
        title: string
        kind: string
        module: string | null
        teacher: string | null
        held_at: string
        url: string | null
      }[]
    ).map((s) => {
      const mia = miValoracion.get(s.id)
      return {
        id: s.id,
        titulo: s.title,
        tipo: s.kind,
        tipoEtiqueta: s.kind === 'grabada' ? 'Grabada' : 'En directo',
        modulo: s.module,
        profesor: s.teacher,
        fecha: s.held_at,
        url: s.url,
        miValoracion: mia
          ? { clase: mia.class_rating, profesor: mia.teacher_rating, comentario: mia.comment ?? null }
          : null,
      }
    })
    const recursos: RecursoHub[] = ((recursosRes.data ?? []) as unknown as RecursoFila[]).map((r) => ({
      id: r.id,
      kind: r.kind as TipoRecursoHub,
      title: r.title,
      description: r.description,
      url: r.url,
      stepId: r.step_id,
      position: r.position,
    }))
    const pasos = ((pasosRes.data ?? []) as unknown as EtapaJourneyHub[]).map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      position: p.position,
    }))
    const grupos = agruparRecursosPorEtapa(recursos, pasos)
    const plataforma = ETIQUETAS_PLATAFORMA[f.source_platform as Plataforma] ?? ETIQUETAS_PLATAFORMA.otra
    const hitosEstado = hitosDeAlumno(
      {
        id: f.id,
        created_at: f.created_at,
        start_date: f.start_date,
        access_url: f.access_url,
        access_active: f.access_active,
        hub_first_view_at: f.hub_first_view_at,
        hub_last_view_at: f.hub_last_view_at,
        hub_tracking_since: f.hub_tracking_since,
      },
      hitosGuardadosDeFilas((hitosRes.data ?? []) as unknown as { milestone: string; achieved_at: string }[])
    )

    // P2 — Marca real de visita al hub. La primera visita fija `hub_first_view_at` y el trigger de
    // la migración crea el hito `primera_conexion`. Un fallo aquí no tumba el hub del alumno.
    const ahora = new Date().toISOString()
    const { error: visitaError } = await sb
      .from('student_formations')
      .update({
        hub_last_view_at: ahora,
        ...(f.hub_first_view_at ? {} : { hub_first_view_at: ahora }),
      })
      .eq('id', f.id)
      .eq('tenant_id', f.tenant_id)
    if (visitaError) {
      console.error('[public-hub] no se pudo registrar la visita:', visitaError.message)
    }

    // P5 — Reseña escrita, vídeo testimonio y enlace de referido del alumno.
    const resenasHub = await cargarResenasHub(sb, {
      id: f.id,
      tenant_id: f.tenant_id,
      referral_code: f.referral_code ?? null,
    })
    if (!resenasHub.ok) {
      return NextResponse.json(
        { error: 'No se pudo cargar el hub. Inténtalo de nuevo.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      )
    }

    // P4 — Puntos, racha, insignias, misiones y ranking (si la subcuenta lo activó y hay opt-in).
    // Se lee DESPUÉS de registrar la visita para que el día de hoy cuente en la racha.
    const gam = await cargarGamificacionHub(sb, {
      id: f.id,
      tenant_id: f.tenant_id,
      program_name: f.program_name,
      cohort: f.cohort,
    })
    if (!gam.ok) {
      return NextResponse.json(
        { error: 'No se pudo cargar el hub. Inténtalo de nuevo.' },
        { status: 500, headers: { 'Cache-Control': 'no-store' } }
      )
    }

    return NextResponse.json(
      {
        ok: true,
        alumno: { nombre: contacto?.full_name?.trim() || 'Cliente' },
        formacion: {
          programa: f.program_name,
          edicion: f.edition,
          cohorte: f.cohort,
          fechaInicio: f.start_date,
          plataforma,
          enlaceAcceso: f.access_url,
        },
        etapas: grupos.map((g) => ({
          id: g.id,
          nombre: g.nombre,
          categoria: g.categoria,
          recursos: g.recursos.map((r) => ({
            id: r.id,
            tipo: r.kind,
            tipoEtiqueta: ETIQUETAS_RECURSO[r.kind] ?? 'Recurso',
            titulo: r.title,
            descripcion: r.description,
            url: r.url,
          })),
        })),
        clases,
        hitos: hitosEstado.map((h) => ({
          clave: h.clave,
          etiqueta: h.etiqueta,
          completado: h.completado,
          achievedAt: h.achievedAt,
        })),
        siguientePaso: siguientePasoHub(
          hitosEstado,
          recursos.map((r) => ({ id: r.id, titulo: r.title, url: r.url })),
          clases.map((c) => ({ id: c.id, titulo: c.titulo, url: c.url }))
        ),
        gamificacion: gam.gamificacion,
        resenas: { resena: resenasHub.resena, video: resenasHub.video },
        referido: resenasHub.referido,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  } catch {
    return NextResponse.json(
      { error: 'No se pudo cargar el hub. Inténtalo de nuevo.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    )
  }
}
