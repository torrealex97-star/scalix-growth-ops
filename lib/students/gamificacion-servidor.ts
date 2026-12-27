// Acceso de servidor a la gamificación del alumno (Producto P4).
// Cliente service-role: TODA consulta filtra por `tenant_id` explícito. Las tablas tienen además
// RLS RESTRICTIVE por subcuenta y ningún grant a anon/authenticated.

import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/paginate'
import {
  calcularRacha,
  configPorDefecto,
  grupoRanking,
  insigniasGanadas,
  normalizarConfig,
  rankingDeCohorte,
  sumarPuntos,
  type ConfigGamificacion,
  type FilaRankingEntrada,
  type InsigniaGanada,
  type RankingCohorte,
} from './gamificacion'
import { primero, type Relacion } from './formaciones-servidor'

export const CAMPOS_CONFIG = 'activa, ranking_activo, puntos_hito, puntos_racha, racha_minima'

type ConfigFila = {
  activa: boolean
  ranking_activo: boolean
  puntos_hito: unknown
  puntos_racha: number
  racha_minima: number
}

function configDeFila(fila: ConfigFila | null): ConfigGamificacion {
  if (!fila) return configPorDefecto()
  const r = normalizarConfig({
    activa: fila.activa,
    ranking_activo: fila.ranking_activo,
    puntos_hito: fila.puntos_hito,
    puntos_racha: fila.puntos_racha,
    racha_minima: fila.racha_minima,
  })
  return r.ok ? r.data : configPorDefecto()
}

export type MisionAdmin = {
  id: string
  title: string
  description: string | null
  points: number
  active: boolean
  created_at: string
}

export type AlumnoGamificacion = {
  formation_id: string
  contact_id: string | null
  alumno: string
  programa: string
  cohorte: string | null
  puntos: number
  racha_actual: number
  racha_maxima: number
  insignias: InsigniaGanada[]
  misiones_completadas: string[]
  alias_ranking: string | null
}

export type CargaGamificacionAdmin =
  | {
      ok: true
      config: ConfigGamificacion
      misiones: MisionAdmin[]
      alumnos: AlumnoGamificacion[]
      truncada: boolean
    }
  | { ok: false; error: string }

type FormacionFila = {
  id: string
  program_name: string
  cohort: string | null
  sales?: Relacion<{
    id: string
    tenant_id: string
    contacts?: Relacion<{ id: string; full_name: string | null; tenant_id: string }>
  }>
}

type PuntoFila = { formation_id: string; points: number; source_key: string }
type DiaFila = { formation_id: string; day: string }
type CompletadaFila = { mission_id: string; formation_id: string }
type OptinFila = { formation_id: string; alias: string }
type HitoFila = { formation_id: string; milestone: string }

function hoyUtc(): string {
  return new Date().toISOString().slice(0, 10)
}

/** Carga la configuración, misiones y progreso de todos los alumnos de la subcuenta. */
export async function cargarGamificacionAdmin(
  sb: SupabaseClient,
  tenantId: string,
  hoy: string = hoyUtc()
): Promise<CargaGamificacionAdmin> {
  const { data: configFila, error: configError } = await sb
    .from('student_gamification_config')
    .select(CAMPOS_CONFIG)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (configError) return { ok: false, error: 'No se pudo cargar la gamificación' }
  const config = configDeFila((configFila as ConfigFila | null) ?? null)

  const [misionesRes, formacionesRes, puntosRes, diasRes, completadasRes, optinRes, hitosRes] = await Promise.all([
    fetchAllRows<MisionAdmin>(() =>
      sb
        .from('student_missions')
        .select('id, title, description, points, active, created_at')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
    ),
    fetchAllRows<FormacionFila>(() =>
      sb
        .from('student_formations')
        .select('id, program_name, cohort, sales!inner(id, tenant_id, contacts!inner(id, full_name, tenant_id))')
        .eq('tenant_id', tenantId)
        .eq('sales.tenant_id', tenantId)
        .eq('sales.contacts.tenant_id', tenantId)
        .order('id', { ascending: true })
    ),
    fetchAllRows<PuntoFila>(() =>
      sb.from('student_gamification_points').select('formation_id, points, source_key').eq('tenant_id', tenantId)
    ),
    fetchAllRows<DiaFila>(() =>
      sb.from('student_gamification_days').select('formation_id, day').eq('tenant_id', tenantId)
    ),
    fetchAllRows<CompletadaFila>(() =>
      sb.from('student_mission_completions').select('mission_id, formation_id').eq('tenant_id', tenantId)
    ),
    fetchAllRows<OptinFila>(() =>
      sb.from('student_gamification_optin').select('formation_id, alias').eq('tenant_id', tenantId)
    ),
    fetchAllRows<HitoFila>(() =>
      sb.from('student_formation_milestones').select('formation_id, milestone').eq('tenant_id', tenantId)
    ),
  ])
  if (
    misionesRes.error ||
    formacionesRes.error ||
    puntosRes.error ||
    diasRes.error ||
    completadasRes.error ||
    optinRes.error ||
    hitosRes.error
  ) {
    return { ok: false, error: 'No se pudo cargar la gamificación' }
  }

  const puntosPor = new Map<string, number>()
  for (const p of puntosRes.rows) {
    puntosPor.set(p.formation_id, (puntosPor.get(p.formation_id) ?? 0) + (Number.isFinite(p.points) ? p.points : 0))
  }
  const diasPor = new Map<string, string[]>()
  for (const d of diasRes.rows) {
    const lista = diasPor.get(d.formation_id) ?? []
    lista.push(d.day)
    diasPor.set(d.formation_id, lista)
  }
  const hitosPor = new Map<string, string[]>()
  for (const h of hitosRes.rows) {
    const lista = hitosPor.get(h.formation_id) ?? []
    lista.push(h.milestone)
    hitosPor.set(h.formation_id, lista)
  }
  const completadasPor = new Map<string, string[]>()
  for (const c of completadasRes.rows) {
    const lista = completadasPor.get(c.formation_id) ?? []
    lista.push(c.mission_id)
    completadasPor.set(c.formation_id, lista)
  }
  const aliasPor = new Map(optinRes.rows.map((o) => [o.formation_id, o.alias]))

  const alumnos: AlumnoGamificacion[] = formacionesRes.rows.map((f) => {
    const venta = primero(f.sales)
    const contacto = primero(venta?.contacts)
    const racha = calcularRacha(diasPor.get(f.id) ?? [], hoy)
    const completadas = completadasPor.get(f.id) ?? []
    return {
      formation_id: f.id,
      contact_id: contacto?.id ?? null,
      alumno: contacto?.full_name?.trim() || 'Cliente',
      programa: f.program_name,
      cohorte: f.cohort,
      puntos: puntosPor.get(f.id) ?? 0,
      racha_actual: racha.actual,
      racha_maxima: racha.maxima,
      insignias: insigniasGanadas({
        hitos: hitosPor.get(f.id) ?? [],
        rachaMaxima: racha.maxima,
        rachaMinima: config.racha_minima,
        misionesCompletadas: completadas.length,
      }),
      misiones_completadas: completadas,
      alias_ranking: aliasPor.get(f.id) ?? null,
    }
  })

  return {
    ok: true,
    config,
    misiones: misionesRes.rows,
    alumnos,
    truncada:
      misionesRes.truncated ||
      formacionesRes.truncated ||
      puntosRes.truncated ||
      diasRes.truncated ||
      completadasRes.truncated ||
      optinRes.truncated ||
      hitosRes.truncated,
  }
}

export type GamificacionHub = {
  puntos: number
  racha_actual: number
  racha_maxima: number
  insignias: InsigniaGanada[]
  misiones: { id: string; title: string; description: string | null; points: number; completada: boolean }[]
  optin: { alias: string } | null
  ranking_disponible: boolean
  ranking: RankingCohorte | null
}

/**
 * Datos de gamificación para el hub del alumno: puntos, racha, insignias, misiones y ranking de su
 * cohorte. El ranking solo se calcula si la subcuenta lo activó y el alumno dio su opt-in; nunca
 * incluye nombres completos ni emails. Si la gamificación está apagada devuelve `null`.
 */
export async function cargarGamificacionHub(
  sb: SupabaseClient,
  formacion: { id: string; tenant_id: string; program_name: string; cohort: string | null },
  hoy: string = hoyUtc()
): Promise<{ ok: true; gamificacion: GamificacionHub | null } | { ok: false; error: string }> {
  const { data: configFila, error: configError } = await sb
    .from('student_gamification_config')
    .select(CAMPOS_CONFIG)
    .eq('tenant_id', formacion.tenant_id)
    .maybeSingle()
  if (configError) return { ok: false, error: 'No se pudo cargar la gamificación' }
  const config = configDeFila((configFila as ConfigFila | null) ?? null)
  if (!config.activa) return { ok: true, gamificacion: null }

  const [puntosRes, diasRes, optinRes, misionesRes, completadasRes, hitosRes] = await Promise.all([
    fetchAllRows<{ points: number }>(() =>
      sb
        .from('student_gamification_points')
        .select('points')
        .eq('tenant_id', formacion.tenant_id)
        .eq('formation_id', formacion.id)
    ),
    fetchAllRows<{ day: string }>(() =>
      sb
        .from('student_gamification_days')
        .select('day')
        .eq('tenant_id', formacion.tenant_id)
        .eq('formation_id', formacion.id)
    ),
    sb
      .from('student_gamification_optin')
      .select('alias')
      .eq('tenant_id', formacion.tenant_id)
      .eq('formation_id', formacion.id)
      .maybeSingle(),
    fetchAllRows<{ id: string; title: string; description: string | null; points: number }>(() =>
      sb
        .from('student_missions')
        .select('id, title, description, points')
        .eq('tenant_id', formacion.tenant_id)
        .eq('active', true)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })
    ),
    fetchAllRows<{ mission_id: string }>(() =>
      sb
        .from('student_mission_completions')
        .select('mission_id')
        .eq('tenant_id', formacion.tenant_id)
        .eq('formation_id', formacion.id)
    ),
    fetchAllRows<{ milestone: string }>(() =>
      sb
        .from('student_formation_milestones')
        .select('milestone')
        .eq('tenant_id', formacion.tenant_id)
        .eq('formation_id', formacion.id)
    ),
  ])
  if (
    puntosRes.error ||
    diasRes.error ||
    optinRes.error ||
    misionesRes.error ||
    completadasRes.error ||
    hitosRes.error
  ) {
    return { ok: false, error: 'No se pudo cargar la gamificación' }
  }

  const puntos = sumarPuntos(puntosRes.rows)
  const racha = calcularRacha(
    diasRes.rows.map((d) => d.day),
    hoy
  )
  const completadas = new Set(completadasRes.rows.map((c) => c.mission_id))
  const alias = (optinRes.data as { alias?: string } | null)?.alias ?? null
  const optin = alias ? { alias } : null

  let ranking: RankingCohorte | null = null
  if (config.ranking_activo && optin) {
    const [optinsRes, formacionesRes, todosPuntosRes] = await Promise.all([
      fetchAllRows<OptinFila>(() =>
        sb.from('student_gamification_optin').select('formation_id, alias').eq('tenant_id', formacion.tenant_id)
      ),
      fetchAllRows<{ id: string; program_name: string; cohort: string | null }>(() =>
        sb
          .from('student_formations')
          .select('id, program_name, cohort')
          .eq('tenant_id', formacion.tenant_id)
          .order('id', { ascending: true })
      ),
      fetchAllRows<{ formation_id: string; points: number }>(() =>
        sb.from('student_gamification_points').select('formation_id, points').eq('tenant_id', formacion.tenant_id)
      ),
    ])
    if (optinsRes.error || formacionesRes.error || todosPuntosRes.error) {
      return { ok: false, error: 'No se pudo cargar la gamificación' }
    }
    const formacionPorId = new Map(formacionesRes.rows.map((f) => [f.id, f]))
    const puntosPor = new Map<string, number>()
    for (const p of todosPuntosRes.rows) {
      puntosPor.set(p.formation_id, (puntosPor.get(p.formation_id) ?? 0) + (Number.isFinite(p.points) ? p.points : 0))
    }
    const filas: FilaRankingEntrada[] = []
    for (const o of optinsRes.rows) {
      const f = formacionPorId.get(o.formation_id)
      if (!f) continue
      filas.push({
        formation_id: o.formation_id,
        alias: o.alias,
        cohort: f.cohort,
        program_name: f.program_name,
        points: puntosPor.get(o.formation_id) ?? 0,
      })
    }
    ranking = rankingDeCohorte(filas, grupoRanking(formacion), formacion.id)
  }

  return {
    ok: true,
    gamificacion: {
      puntos,
      racha_actual: racha.actual,
      racha_maxima: racha.maxima,
      insignias: insigniasGanadas({
        hitos: hitosRes.rows.map((h) => h.milestone),
        rachaMaxima: racha.maxima,
        rachaMinima: config.racha_minima,
        misionesCompletadas: completadas.size,
      }),
      misiones: misionesRes.rows.map((m) => ({
        id: m.id,
        title: m.title,
        description: m.description,
        points: m.points,
        completada: completadas.has(m.id),
      })),
      optin,
      ranking_disponible: config.ranking_activo,
      ranking,
    },
  }
}
