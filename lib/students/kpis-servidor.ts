// Acceso de servidor al panel de KPIs por cohorte y conectores de origen (Producto P6).
// Cliente service-role: TODA consulta filtra por `tenant_id` explícito. Las tablas tienen además
// RLS RESTRICTIVE por subcuenta y ningún grant a anon/authenticated.
// Un fallo de lectura devuelve error completo: nunca se pintan cohorts vacías o ceros falsos.

import { ventasQueDeben } from '@/lib/sales/cuotas-servidor'
import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { getTenantConfigWithFallback } from '@/lib/config'
import { PLATAFORMAS, type Plataforma, type Resultado } from './formaciones'
import { primero, type Relacion } from './formaciones-servidor'
import {
  calcularKpisCohortes,
  conectoresDePanel,
  ordenarConectores,
  type AlumnoKpiEntrada,
  type ConectorOrigenPanel,
  type FilaCohorteKpi,
  type ReferidoKpiEntrada,
  type ResenaKpiEntrada,
  type ValoracionKpiEntrada,
} from './kpis'
import type { FormacionSeguimiento, HitoGuardado, PasoResumen } from './seguimiento'

type FormacionKpiFila = FormacionSeguimiento & {
  tenant_id: string
  sale_id: string
  program_name: string
  cohort: string | null
  source_platform: string
  sales?: Relacion<{
    id: string
    tenant_id: string
    status: string | null
    gross_amount: number | string | null
    contacts?: Relacion<{ id: string; tenant_id: string; nps: number | null }>
  }>
}

type PasoFila = { id: string; category: string | null; name: string; is_terminal: boolean }
type ProgresoFila = { sale_id: string; step_id: string | null; moved_at: string | null }
type HitoFila = { formation_id: string; milestone: string; achieved_at: string }
type CuotaFila = { id: string; sale_id: string }
type ContactoFila = { formation_id: string; outcome: string }
type ResenaFila = { formation_id: string; status: string; rating: number | null }
type ValoracionFila = { formation_id: string; class_rating: number | null; teacher_rating: number | null }
type ReferidoFila = { formation_id: string; status: string }
type ConectorFila = { platform: string; priority: number }

export type CargaPanelKpis =
  | {
      ok: true
      filas: FilaCohorteKpi[]
      conectores: ConectorOrigenPanel[]
      truncada: boolean
      generado_en: string
      total_alumnos: number
    }
  | { ok: false; error: string }

const CAMPOS_FORMACION_KPI =
  'id, tenant_id, sale_id, program_name, cohort, start_date, source_platform, access_url, access_active, created_at, updated_at, hub_first_view_at, hub_last_view_at, hub_tracking_since, sales!inner(id, tenant_id, status, gross_amount, contacts!inner(id, tenant_id, nps))'

function normalizarPlataforma(valor: string | null | undefined): Plataforma {
  return (PLATAFORMAS as readonly string[]).includes(valor ?? '') ? (valor as Plataforma) : 'otra'
}

function importeONull(valor: number | string | null | undefined): number | null {
  if (typeof valor === 'number') return Number.isFinite(valor) ? valor : null
  if (typeof valor === 'string' && valor.trim() !== '') {
    const n = Number(valor)
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** Carga las fuentes canónicas de P1–P5 y devuelve los KPIs por cohorte y los conectores. */
export async function cargarPanelKpis(
  sb: SupabaseClient,
  tenantId: string,
  ahora: Date = new Date()
): Promise<CargaPanelKpis> {
  const configRes = getTenantConfigWithFallback(tenantId)
    .then((cfg) => ({ cfg, error: null as string | null }))
    .catch((err) => ({
      cfg: {} as Record<string, string>,
      error: err instanceof Error ? err.message : 'No se pudo leer la configuración de la subcuenta',
    }))

  const [
    formacionesRes,
    pasosRes,
    progresoRes,
    hitosRes,
    cuotasRes,
    contactosRes,
    resenasRes,
    valoracionesRes,
    referidosRes,
    conectoresRes,
    config,
  ] = await Promise.all([
    fetchAllRows<FormacionKpiFila>(() =>
      sb
        .from('student_formations')
        .select(CAMPOS_FORMACION_KPI)
        .eq('tenant_id', tenantId)
        .eq('sales.tenant_id', tenantId)
        .eq('sales.contacts.tenant_id', tenantId)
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
    fetchAllRows<CuotaFila>(() =>
      sb
        .from('sale_expected_installments')
        .select('id, sale_id')
        .eq('tenant_id', tenantId)
        .neq('status', 'collected')
        .or('status.eq.overdue,flagged_delinquent.eq.true')
    ),
    fetchAllRows<ContactoFila>(() =>
      sb
        .from('student_outreach_log')
        .select('formation_id, outcome')
        .eq('tenant_id', tenantId)
        .eq('outcome', 'reactivado')
    ),
    fetchAllRows<ResenaFila>(() =>
      sb
        .from('student_reviews')
        .select('formation_id, status, rating')
        .eq('tenant_id', tenantId)
        .order('id', { ascending: true })
    ),
    fetchAllRows<ValoracionFila>(() =>
      sb
        .from('student_session_ratings')
        .select('formation_id, class_rating, teacher_rating')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: true })
    ),
    fetchAllRows<ReferidoFila>(() =>
      sb
        .from('student_referrals')
        .select('formation_id, status')
        .eq('tenant_id', tenantId)
        .order('id', { ascending: true })
    ),
    fetchAllRows<ConectorFila>(() =>
      sb
        .from('student_source_connectors')
        .select('platform, priority')
        .eq('tenant_id', tenantId)
        .order('platform', { ascending: true })
    ),
    configRes,
  ])

  const errorLectura =
    formacionesRes.error ??
    pasosRes.error ??
    progresoRes.error ??
    hitosRes.error ??
    cuotasRes.error ??
    contactosRes.error ??
    resenasRes.error ??
    valoracionesRes.error ??
    referidosRes.error ??
    conectoresRes.error ??
    config.error ??
    null
  if (errorLectura) return { ok: false, error: `No se pudo cargar el panel de KPIs: ${errorLectura}` }

  const truncada =
    formacionesRes.truncated ||
    pasosRes.truncated ||
    progresoRes.truncated ||
    hitosRes.truncated ||
    cuotasRes.truncated ||
    contactosRes.truncated ||
    resenasRes.truncated ||
    valoracionesRes.truncated ||
    referidosRes.truncated ||
    conectoresRes.truncated

  const pasosPorId = new Map(pasosRes.rows.map((p) => [p.id, p]))
  const progresoPorVenta = new Map(progresoRes.rows.map((p) => [p.sale_id, p]))
  const hitosPorFormacion = new Map<string, HitoGuardado[]>()
  for (const h of hitosRes.rows) {
    const lista = hitosPorFormacion.get(h.formation_id) ?? []
    lista.push({ milestone: h.milestone, achieved_at: h.achieved_at })
    hitosPorFormacion.set(h.formation_id, lista)
  }
  // Una cuota marcada vencida puede estar pagada sin enlazar (MONEY D14): no es un alumno moroso.
  const ventasConImpago = await ventasQueDeben(sb, tenantId, cuotasRes.rows)
  const reactivados = new Set(contactosRes.rows.map((c) => c.formation_id))

  const alumnos: AlumnoKpiEntrada[] = []
  const formacionesPorPlataforma: Record<Plataforma, number> = {
    ghl: 0,
    hotmart: 0,
    hubspot: 0,
    skool: 0,
    whop: 0,
    propia: 0,
    otra: 0,
  }

  for (const f of formacionesRes.rows) {
    const ventaRaw = primero(f.sales)
    const venta = ventaRaw && ventaRaw.tenant_id === f.tenant_id ? ventaRaw : null
    if (!venta || venta.status === 'cancelled') continue
    const contactoRaw = primero(venta.contacts)
    const contacto = contactoRaw && contactoRaw.tenant_id === f.tenant_id ? contactoRaw : null
    const plataforma = normalizarPlataforma(f.source_platform)
    formacionesPorPlataforma[plataforma] += 1

    const progreso = progresoPorVenta.get(f.sale_id) ?? null
    const pasoBase = progreso?.step_id ? (pasosPorId.get(progreso.step_id) ?? null) : null
    const paso: PasoResumen = pasoBase
      ? { id: pasoBase.id, name: pasoBase.name, category: pasoBase.category, is_terminal: pasoBase.is_terminal }
      : null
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

    alumnos.push({
      formationId: f.id,
      programa: f.program_name,
      cohorte: f.cohort,
      formacion,
      paso,
      progresoMovedAt: progreso?.moved_at ?? null,
      hitos: hitosPorFormacion.get(f.id) ?? [],
      impago: ventasConImpago.has(f.sale_id),
      ingreso: importeONull(venta.gross_amount),
      nps: contacto?.nps ?? null,
      reactivado: reactivados.has(f.id),
    })
  }

  const resenas: ResenaKpiEntrada[] = resenasRes.rows.map((r) => ({
    formationId: r.formation_id,
    status: r.status,
    rating: r.rating,
  }))
  const valoraciones: ValoracionKpiEntrada[] = valoracionesRes.rows.map((v) => ({
    formationId: v.formation_id,
    classRating: v.class_rating,
    teacherRating: v.teacher_rating,
  }))
  const referidos: ReferidoKpiEntrada[] = referidosRes.rows.map((r) => ({
    formationId: r.formation_id,
    status: r.status,
  }))

  const filas = calcularKpisCohortes({ ahora, alumnos, resenas, valoraciones, referidos })

  const clavesConfiguradas = new Set(
    Object.entries(config.cfg)
      .filter(([, v]) => typeof v === 'string' && v.trim() !== '')
      .map(([k]) => k)
  )
  const conectores = conectoresDePanel(
    ordenarConectores(conectoresRes.rows),
    clavesConfiguradas,
    formacionesPorPlataforma
  )

  return {
    ok: true,
    filas,
    conectores,
    truncada,
    generado_en: ahora.toISOString(),
    total_alumnos: alumnos.length,
  }
}

/** Guarda la prioridad de los cinco conectores de origen de la subcuenta (upsert idempotente). */
export async function guardarPrioridadConectores(
  sb: SupabaseClient,
  tenantId: string,
  orden: readonly Plataforma[]
): Promise<Resultado<null>> {
  const ahora = new Date().toISOString()
  const filas = orden.map((platform, idx) => ({
    tenant_id: tenantId,
    platform,
    priority: idx + 1,
    updated_at: ahora,
  }))
  const { error } = await sb.from('student_source_connectors').upsert(filas, { onConflict: 'tenant_id,platform' })
  if (error) return { ok: false, error: 'No se pudo guardar la prioridad de conectores' }
  return { ok: true, data: null }
}
