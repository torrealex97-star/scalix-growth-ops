// Acceso de servidor a la bandeja «necesitan atención» (Producto P2).
// Cliente service-role: TODA consulta filtra por `tenant_id` explícito. Las tablas tienen además
// RLS RESTRICTIVE por subcuenta y ningún grant a anon/authenticated.

import { leerVentasCerradas } from '@/lib/payments/ventas-cerradas'
import { ventasQueDeben } from '@/lib/sales/cuotas-servidor'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { hubVisible } from './formaciones'
import { primero, type Relacion } from './formaciones-servidor'
import {
  asuntoReactivacion,
  construirMensajeReactivacion,
  evaluarSeguimientoAlumno,
  formacionIdDeFuenteAtencion,
  PLANTILLAS_REACTIVACION,
  secuenciaReactivacion,
  type AccionReactivacion,
  type ClavePlantilla,
  type EstadoSeguimiento,
  type EvaluacionSeguimiento,
  type FormacionSeguimiento,
  type HitoGuardado,
  type PasoResumen,
  type Resultado,
  type Secuencia,
} from './seguimiento'

export const CAMPOS_FORMACION_SEGUIMIENTO =
  'id, tenant_id, sale_id, program_name, edition, cohort, start_date, source_platform, access_url, access_active, created_at, updated_at, hub_first_view_at, hub_last_view_at, hub_tracking_since, sales!inner(id, tenant_id, status, course_access_granted_at, course_access_revoked_at, contacts!inner(id, full_name, email, phone, tenant_id), products!inner(name, tenant_id))'

type FormacionFila = FormacionSeguimiento & {
  tenant_id: string
  sale_id: string
  program_name: string
  edition: string | null
  cohort: string | null
  source_platform: string
  sales?: Relacion<{
    id: string
    tenant_id: string
    status: string | null
    course_access_granted_at: string | null
    course_access_revoked_at: string | null
    contacts?: Relacion<{
      id: string
      full_name: string | null
      email: string | null
      phone: string | null
      tenant_id: string
    }>
    products?: Relacion<{ name: string | null; tenant_id: string }>
  }>
}

type PasoFila = {
  id: string
  category: string | null
  name: string
  is_terminal: boolean
}

type ProgresoFila = { sale_id: string; step_id: string | null; moved_at: string | null }
type HitoFila = { formation_id: string; milestone: string; achieved_at: string }
type ContactoFila = {
  id: string
  formation_id: string
  channel: string
  template_key: string
  message: string
  outcome: string
  notes: string | null
  contacted_at: string
}
type CuotaFila = { id: string; sale_id: string }
type TareaFila = {
  id: string
  title: string
  stage: string | null
  priority: string
  due_date: string | null
  source: string
  created_at: string
}

export type UltimoContacto = {
  id: string
  channel: string
  template_key: string
  outcome: string
  notes: string | null
  contacted_at: string
}

export type TareaAtencion = {
  id: string
  title: string
  stage: string | null
  priority: string
  due_date: string | null
  source: string
}

export type AlumnoAtencion = {
  formation_id: string
  sale_id: string
  programa: string
  edicion: string | null
  cohorte: string | null
  fecha_inicio: string | null
  acceso_activo: boolean
  hub_visible: boolean
  alumno: {
    contacto_id: string | null
    nombre: string
    email: string | null
    telefono: string | null
  }
  paso: PasoResumen
  evaluacion: EvaluacionSeguimiento
  secuencia: Secuencia
  sugerencia: {
    plantilla: ClavePlantilla
    etiqueta: string
    asunto: string
    mensaje: string
  } | null
  ultimos_contactos: UltimoContacto[]
  tareas_abiertas: TareaAtencion[]
  dias_sin_avance: number | null
}

export type ResumenAtencion = {
  total: number
  en_riesgo: number
  urgentes: number
  al_dia: number
  exito: number
}

export type CargaAtencion =
  | {
      ok: true
      alumnos: AlumnoAtencion[]
      resumen: ResumenAtencion
      muestra_completa: boolean
      generado_en: string
    }
  | { ok: false; error: string }

const RANGO_PRIORIDAD: Record<string, number> = { urgente: 0, alta: 1, media: 2, baja: 3 }
const RANGO_ESTADO: Record<EstadoSeguimiento, number> = { en_riesgo: 0, al_dia: 1, exito: 2 }

/**
 * Lee las fuentes canónicas del tenant y evalúa a cada alumno con formación activa (venta no
 * cancelada). Si alguna lectura falla se devuelve error completo: nunca se pinta una lista vacía o
 * un cero como si no hubiera alumnos o deuda.
 */
export async function cargarAtencion(
  sb: SupabaseClient,
  tenantId: string,
  ahora: Date = new Date()
): Promise<CargaAtencion> {
  const [formacionesRes, pasosRes, progresoRes, hitosRes, contactosRes, cuotasRes, tareasRes] = await Promise.all([
    fetchAllRows<FormacionFila>(() =>
      sb
        .from('student_formations')
        .select(CAMPOS_FORMACION_SEGUIMIENTO)
        .eq('tenant_id', tenantId)
        .eq('sales.tenant_id', tenantId)
        .eq('sales.contacts.tenant_id', tenantId)
        .eq('sales.products.tenant_id', tenantId)
        .order('id', { ascending: true })
    ),
    fetchAllRows<PasoFila>(() =>
      sb
        .from('student_journey_steps')
        .select('id, category, name, is_terminal')
        .eq('tenant_id', tenantId)
        .order('id', { ascending: true })
    ),
    fetchAllRows<ProgresoFila>(() =>
      sb
        .from('student_journey_progress')
        .select('sale_id, step_id, moved_at')
        .eq('tenant_id', tenantId)
        .order('sale_id', { ascending: true })
    ),
    fetchAllRows<HitoFila>(() =>
      sb
        .from('student_formation_milestones')
        .select('formation_id, milestone, achieved_at')
        .eq('tenant_id', tenantId)
        .order('achieved_at', { ascending: true })
    ),
    fetchAllRows<ContactoFila>(() =>
      sb
        .from('student_outreach_log')
        .select('id, formation_id, channel, template_key, message, outcome, notes, contacted_at')
        .eq('tenant_id', tenantId)
        .order('contacted_at', { ascending: false })
    ),
    fetchAllRows<CuotaFila>(() =>
      sb
        .from('sale_expected_installments')
        .select('id, sale_id')
        .eq('tenant_id', tenantId)
        .neq('status', 'collected')
        .or('status.eq.overdue,flagged_delinquent.eq.true')
    ),
    fetchAllRows<TareaFila>(() =>
      sb
        .from('tasks')
        .select('id, title, stage, priority, due_date, source, created_at')
        .eq('tenant_id', tenantId)
        .like('source', 'alumno_atencion:%')
        .order('created_at', { ascending: false })
    ),
  ])

  const errorLectura =
    formacionesRes.error ??
    pasosRes.error ??
    progresoRes.error ??
    hitosRes.error ??
    contactosRes.error ??
    cuotasRes.error ??
    tareasRes.error ??
    null
  if (errorLectura) return { ok: false, error: `No se pudo cargar la atención: ${errorLectura}` }

  const truncada =
    formacionesRes.truncated ||
    pasosRes.truncated ||
    progresoRes.truncated ||
    hitosRes.truncated ||
    contactosRes.truncated ||
    cuotasRes.truncated ||
    tareasRes.truncated

  const pasosPorId = new Map(pasosRes.rows.map((p) => [p.id, p]))
  const progresoPorVenta = new Map(progresoRes.rows.map((p) => [p.sale_id, p]))
  const hitosPorFormacion = new Map<string, HitoGuardado[]>()
  for (const h of hitosRes.rows) {
    const lista = hitosPorFormacion.get(h.formation_id) ?? []
    lista.push({ milestone: h.milestone, achieved_at: h.achieved_at })
    hitosPorFormacion.set(h.formation_id, lista)
  }
  const contactosPorFormacion = new Map<string, ContactoFila[]>()
  for (const c of contactosRes.rows) {
    const lista = contactosPorFormacion.get(c.formation_id) ?? []
    lista.push(c)
    contactosPorFormacion.set(c.formation_id, lista)
  }
  // Una cuota marcada vencida puede estar pagada sin enlazar (MONEY D14): no es un alumno moroso.
  // A quien es baja o se decidió no cobrar no se le escribe por el impago (MONEY D15).
  const cerradas = await leerVentasCerradas(sb, tenantId)
  const ventasConImpago = await ventasQueDeben(
    sb,
    tenantId,
    cuotasRes.rows.filter((c) => !cerradas.has(c.sale_id))
  )
  const tareasPorFormacion = new Map<string, TareaAtencion[]>()
  for (const tarea of tareasRes.rows) {
    if (tarea.stage === 'hecho') continue
    const formationId = formacionIdDeFuenteAtencion(tarea.source)
    if (!formationId) continue
    const lista = tareasPorFormacion.get(formationId) ?? []
    lista.push({
      id: tarea.id,
      title: tarea.title,
      stage: tarea.stage,
      priority: tarea.priority,
      due_date: tarea.due_date,
      source: tarea.source,
    })
    tareasPorFormacion.set(formationId, lista)
  }

  const alumnos: AlumnoAtencion[] = []
  for (const f of formacionesRes.rows) {
    const ventaRaw = primero(f.sales)
    const venta = ventaRaw && ventaRaw.tenant_id === f.tenant_id ? ventaRaw : null
    if (!venta) continue
    if (venta.status === 'cancelled') continue
    const contactoRaw = primero(venta.contacts)
    const contacto = contactoRaw && contactoRaw.tenant_id === f.tenant_id ? contactoRaw : null
    const productoRaw = primero(venta.products)
    const producto = productoRaw && productoRaw.tenant_id === f.tenant_id ? productoRaw : null

    const progreso = progresoPorVenta.get(f.sale_id) ?? null
    const pasoBase = progreso?.step_id ? (pasosPorId.get(progreso.step_id) ?? null) : null
    const paso: PasoResumen = pasoBase
      ? { id: pasoBase.id, name: pasoBase.name, category: pasoBase.category, is_terminal: pasoBase.is_terminal }
      : null
    const hitos = hitosPorFormacion.get(f.id) ?? []
    const formacion: FormacionSeguimiento = {
      id: f.id,
      created_at: f.created_at,
      start_date: f.start_date,
      access_url: f.access_url,
      access_active: f.access_active,
      hub_first_view_at: f.hub_first_view_at,
      hub_last_view_at: f.hub_last_view_at,
      hub_tracking_since: f.hub_tracking_since,
    }
    const evaluacion = evaluarSeguimientoAlumno({
      formacion,
      paso,
      progresoMovedAt: progreso?.moved_at ?? null,
      impago: ventasConImpago.has(f.sale_id),
      // No existe aún un modelo canónico de asistencia a clases: señal «sin datos», no un 0.
      asistencia: null,
      hitos,
      ahora,
    })

    const acciones = contactosPorFormacion.get(f.id) ?? []
    const secuencia = secuenciaReactivacion(acciones)
    const nombre = contacto?.full_name?.trim() || 'Cliente sin nombre'
    let sugerencia: AlumnoAtencion['sugerencia'] = null
    if (secuencia.plantilla) {
      const plantilla = PLANTILLAS_REACTIVACION.find((p) => p.clave === secuencia.plantilla)
      sugerencia = {
        plantilla: secuencia.plantilla,
        etiqueta: plantilla?.etiqueta ?? 'Reactivación',
        asunto: asuntoReactivacion(secuencia.plantilla, f.program_name),
        mensaje: construirMensajeReactivacion(secuencia.plantilla, {
          nombre,
          formacion: f.program_name,
        }),
      }
    }

    const accionSenal = evaluacion.senales.find((s) => s.clave === 'sin_avanzar')
    alumnos.push({
      formation_id: f.id,
      sale_id: f.sale_id,
      programa: f.program_name,
      edicion: f.edition,
      cohorte: f.cohort,
      fecha_inicio: f.start_date,
      acceso_activo: f.access_active,
      hub_visible: hubVisible(
        { accessActive: f.access_active },
        {
          status: venta.status,
          courseAccessGrantedAt: venta.course_access_granted_at,
          courseAccessRevokedAt: venta.course_access_revoked_at,
        }
      ),
      alumno: {
        contacto_id: contacto?.id ?? null,
        nombre,
        email: contacto?.email ?? null,
        telefono: contacto?.phone ?? null,
      },
      paso,
      evaluacion,
      secuencia,
      sugerencia,
      ultimos_contactos: acciones.slice(0, 3).map((c) => ({
        id: c.id,
        channel: c.channel,
        template_key: c.template_key,
        outcome: c.outcome,
        notes: c.notes,
        contacted_at: c.contacted_at,
      })),
      tareas_abiertas: tareasPorFormacion.get(f.id) ?? [],
      dias_sin_avance: accionSenal?.dias ?? null,
    })
  }

  alumnos.sort(
    (a, b) =>
      RANGO_ESTADO[a.evaluacion.estado] - RANGO_ESTADO[b.evaluacion.estado] ||
      RANGO_PRIORIDAD[a.evaluacion.prioridad] - RANGO_PRIORIDAD[b.evaluacion.prioridad] ||
      (b.dias_sin_avance ?? -1) - (a.dias_sin_avance ?? -1) ||
      a.alumno.nombre.localeCompare(b.alumno.nombre, 'es')
  )

  const resumen: ResumenAtencion = {
    total: alumnos.length,
    en_riesgo: alumnos.filter((a) => a.evaluacion.estado === 'en_riesgo').length,
    urgentes: alumnos.filter((a) => a.evaluacion.prioridad === 'urgente').length,
    al_dia: alumnos.filter((a) => a.evaluacion.estado === 'al_dia').length,
    exito: alumnos.filter((a) => a.evaluacion.estado === 'exito').length,
  }

  return {
    ok: true,
    alumnos,
    resumen,
    muestra_completa: !truncada,
    generado_en: ahora.toISOString(),
  }
}

/** Lee una formación con su contacto para registrar un contacto de reactivación. */
export async function leerFormacionParaReactivacion(
  sb: SupabaseClient,
  tenantId: string,
  formationId: string
): Promise<Resultado<{ id: string; programa: string; contactoId: string; nombre: string }>> {
  const { data, error } = await sb
    .from('student_formations')
    .select('id, tenant_id, program_name, sales!inner(id, tenant_id, contacts!inner(id, full_name, tenant_id))')
    .eq('id', formationId)
    .eq('tenant_id', tenantId)
    .eq('sales.tenant_id', tenantId)
    .eq('sales.contacts.tenant_id', tenantId)
    .maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer la formación: ${error.message}` }
  if (!data) return { ok: false, error: 'Formación no encontrada en esta subcuenta' }
  const fila = data as unknown as {
    id: string
    tenant_id: string
    program_name: string
    sales?: Relacion<{
      id: string
      tenant_id: string
      contacts?: Relacion<{ id: string; full_name: string | null; tenant_id: string }>
    }>
  }
  const venta = primero(fila.sales)
  const contacto = primero(venta?.contacts)
  if (!venta || venta.tenant_id !== fila.tenant_id || !contacto || contacto.tenant_id !== fila.tenant_id) {
    return { ok: false, error: 'Formación no encontrada en esta subcuenta' }
  }
  return {
    ok: true,
    data: {
      id: fila.id,
      programa: fila.program_name,
      contactoId: contacto.id,
      nombre: contacto.full_name?.trim() || 'Cliente sin nombre',
    },
  }
}
