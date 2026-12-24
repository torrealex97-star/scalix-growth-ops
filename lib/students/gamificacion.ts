// Gamificación del alumno (Producto P4).
//
// Módulo puro: puntos por hitos, rachas, insignias, misiones y ranking por cohorte. Regla de
// honestidad: sin días registrados no hay racha; sin opt-in explícito el alumno no entra al
// ranking; los puntos se cuentan una sola vez por clave (hito, misión o día de racha).

import { esUuid, type Resultado } from './formaciones'

export const CLAVES_HITO_PUNTOS = [
  'acceso_entregado',
  'primera_conexion',
  'primer_modulo',
  'clase_asistida',
  'primer_resultado',
] as const
export type ClaveHitoPuntos = (typeof CLAVES_HITO_PUNTOS)[number]

export const ETIQUETAS_HITO_PUNTOS: Record<ClaveHitoPuntos, string> = {
  acceso_entregado: 'Acceso entregado',
  primera_conexion: 'Primera conexión',
  primer_modulo: 'Primer módulo',
  clase_asistida: 'Clase asistida',
  primer_resultado: 'Primer resultado',
}

export const PUNTOS_HITO_DEFECTO: Record<ClaveHitoPuntos, number> = {
  acceso_entregado: 10,
  primera_conexion: 20,
  primer_modulo: 30,
  clase_asistida: 20,
  primer_resultado: 50,
}

export const PUNTOS_RACHA_DEFECTO = 5
export const RACHA_MINIMA_DEFECTO = 3

export type ConfigGamificacion = {
  activa: boolean
  ranking_activo: boolean
  puntos_hito: Record<ClaveHitoPuntos, number>
  puntos_racha: number
  racha_minima: number
}

export function configPorDefecto(): ConfigGamificacion {
  return {
    activa: true,
    ranking_activo: false,
    puntos_hito: { ...PUNTOS_HITO_DEFECTO },
    puntos_racha: PUNTOS_RACHA_DEFECTO,
    racha_minima: RACHA_MINIMA_DEFECTO,
  }
}

function enteroEnRango(valor: unknown, min: number, max: number): number | null {
  if (typeof valor !== 'number' || !Number.isInteger(valor)) return null
  return valor >= min && valor <= max ? valor : null
}

/** Normaliza y valida la configuración que llega de la UI/API (acepta camelCase o snake_case). */
export function normalizarConfig(input: unknown): Resultado<ConfigGamificacion> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Configuración no válida' }
  const raw = input as Record<string, unknown>
  const base = configPorDefecto()

  let activa = base.activa
  if (raw.activa !== undefined) {
    if (typeof raw.activa !== 'boolean') return { ok: false, error: 'El interruptor general no es válido' }
    activa = raw.activa
  }
  let ranking_activo = base.ranking_activo
  const rankingRaw = raw.ranking_activo !== undefined ? raw.ranking_activo : raw.rankingActivo
  if (rankingRaw !== undefined) {
    if (typeof rankingRaw !== 'boolean') return { ok: false, error: 'El interruptor de ranking no es válido' }
    ranking_activo = rankingRaw
  }

  const puntosRaw = raw.puntos_hito !== undefined ? raw.puntos_hito : raw.puntosHito
  const puntos_hito: Record<ClaveHitoPuntos, number> = { ...base.puntos_hito }
  if (puntosRaw !== undefined && puntosRaw !== null) {
    if (typeof puntosRaw !== 'object' || Array.isArray(puntosRaw)) {
      return { ok: false, error: 'Los puntos por hito no son válidos' }
    }
    const obj = puntosRaw as Record<string, unknown>
    for (const clave of CLAVES_HITO_PUNTOS) {
      if (obj[clave] === undefined) continue
      const n = enteroEnRango(obj[clave], 0, 1000)
      if (n === null)
        return {
          ok: false,
          error: `Los puntos de «${ETIQUETAS_HITO_PUNTOS[clave]}» deben ser un entero entre 0 y 1000`,
        }
      puntos_hito[clave] = n
    }
  }

  let puntos_racha = base.puntos_racha
  const rachaPtsRaw = raw.puntos_racha !== undefined ? raw.puntos_racha : raw.puntosRacha
  if (rachaPtsRaw !== undefined) {
    const n = enteroEnRango(rachaPtsRaw, 0, 1000)
    if (n === null) return { ok: false, error: 'Los puntos por racha deben ser un entero entre 0 y 1000' }
    puntos_racha = n
  }

  let racha_minima = base.racha_minima
  const rachaMinRaw = raw.racha_minima !== undefined ? raw.racha_minima : raw.rachaMinima
  if (rachaMinRaw !== undefined) {
    const n = enteroEnRango(rachaMinRaw, 1, 365)
    if (n === null) return { ok: false, error: 'La racha mínima debe ser un entero entre 1 y 365 días' }
    racha_minima = n
  }

  return { ok: true, data: { activa, ranking_activo, puntos_hito, puntos_racha, racha_minima } }
}

export type MisionValidada = {
  title: string
  description: string | null
  points: number
  active: boolean
}

/** Valida una misión configurable de la subcuenta. */
export function validarMision(input: unknown): Resultado<MisionValidada> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos de la misión no válidos' }
  const raw = input as Record<string, unknown>
  if (typeof raw.title !== 'string') return { ok: false, error: 'El título de la misión es obligatorio' }
  const title = raw.title
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  if (!title) return { ok: false, error: 'El título de la misión es obligatorio' }
  if (title.length > 160) return { ok: false, error: 'El título no puede superar 160 caracteres' }
  let description: string | null = null
  if (raw.description !== undefined && raw.description !== null) {
    if (typeof raw.description !== 'string') return { ok: false, error: 'La descripción no es válida' }
    const d = raw.description.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
    if (d.length > 500) return { ok: false, error: 'La descripción no puede superar 500 caracteres' }
    description = d || null
  }
  const points = enteroEnRango(raw.points, 1, 1000)
  if (points === null) return { ok: false, error: 'Los puntos deben ser un entero entre 1 y 1000' }
  let active = true
  if (raw.active !== undefined) {
    if (typeof raw.active !== 'boolean') return { ok: false, error: 'El estado de la misión no es válido' }
    active = raw.active
  }
  return { ok: true, data: { title, description, points, active } }
}

/** Valida la participación voluntaria en el ranking: si entra, necesita un alias visible (1-40). */
export function validarOptin(input: unknown): Resultado<{ optIn: boolean; alias: string | null }> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos no válidos' }
  const raw = input as Record<string, unknown>
  if (typeof raw.optIn !== 'boolean') return { ok: false, error: 'Indica si quieres participar en el ranking' }
  if (!raw.optIn) return { ok: true, data: { optIn: false, alias: null } }
  if (typeof raw.alias !== 'string') return { ok: false, error: 'Escribe un alias para el ranking' }
  const alias = raw.alias
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  if (!alias) return { ok: false, error: 'Escribe un alias para el ranking' }
  if (alias.length > 40) return { ok: false, error: 'El alias no puede superar 40 caracteres' }
  return { ok: true, data: { optIn: true, alias } }
}

export function sumarPuntos(filas: readonly { points: number }[]): number {
  return filas.reduce((total, f) => total + (Number.isFinite(f.points) ? f.points : 0), 0)
}

function sumarDias(fecha: string, delta: number): string {
  const d = new Date(`${fecha}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + delta)
  return d.toISOString().slice(0, 10)
}

function fechaDiaValida(valor: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false
  const d = new Date(`${valor}T00:00:00Z`)
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === valor
}

/**
 * Racha de días consecutivos con actividad. La racha actual cuenta si el último día activo es hoy
 * o ayer (una racha no se rompe hasta que pasa un día completo sin actividad); si no, es 0.
 */
export function calcularRacha(dias: readonly string[], hoy: string): { actual: number; maxima: number } {
  if (!fechaDiaValida(hoy)) return { actual: 0, maxima: 0 }
  const unicos = [...new Set(dias.filter((d) => typeof d === 'string' && fechaDiaValida(d)))].sort()
  if (unicos.length === 0) return { actual: 0, maxima: 0 }

  let maxima = 1
  let run = 1
  for (let i = 1; i < unicos.length; i++) {
    if (unicos[i] === sumarDias(unicos[i - 1], 1)) run += 1
    else run = 1
    if (run > maxima) maxima = run
  }

  const set = new Set(unicos)
  let cursor: string | null = null
  if (set.has(hoy)) cursor = hoy
  else if (set.has(sumarDias(hoy, -1))) cursor = sumarDias(hoy, -1)
  let actual = 0
  while (cursor && set.has(cursor)) {
    actual += 1
    cursor = sumarDias(cursor, -1)
  }
  return { actual, maxima }
}

export type InsigniaGanada = {
  id: string
  nombre: string
  descripcion: string
  ganada: boolean
}

export const INSIGNIAS_CATALOGO = [
  {
    id: 'arranque',
    nombre: 'Arranque',
    descripcion: 'Acceso entregado y primera conexión al hub.',
  },
  {
    id: 'en_marcha',
    nombre: 'En marcha',
    descripcion: 'Primer módulo o primera clase asistida.',
  },
  {
    id: 'constante',
    nombre: 'Constante',
    descripcion: 'Alcanzó la racha mínima de días seguidos.',
  },
  {
    id: 'primer_resultado',
    nombre: 'Primer resultado',
    descripcion: 'Consiguió su primer resultado medible.',
  },
  {
    id: 'mision_cumplida',
    nombre: 'Misión cumplida',
    descripcion: 'Completó al menos una misión.',
  },
] as const

/** Insignias derivadas de los hitos, la racha y las misiones (no se guardan: no hay duplicados). */
export function insigniasGanadas(params: {
  hitos: readonly string[]
  rachaMaxima: number
  rachaMinima?: number
  misionesCompletadas?: number
}): InsigniaGanada[] {
  const hitos = new Set(params.hitos)
  const minima = params.rachaMinima ?? RACHA_MINIMA_DEFECTO
  const misiones = params.misionesCompletadas ?? 0
  const condiciones: Record<string, boolean> = {
    arranque: hitos.has('acceso_entregado') && hitos.has('primera_conexion'),
    en_marcha: hitos.has('primer_modulo') || hitos.has('clase_asistida'),
    constante: params.rachaMaxima >= minima,
    primer_resultado: hitos.has('primer_resultado'),
    mision_cumplida: misiones >= 1,
  }
  return INSIGNIAS_CATALOGO.map((i) => ({ ...i, ganada: condiciones[i.id] ?? false }))
}

/** Grupo de ranking: la cohorte de la formación o, si no tiene, su programa. */
export function grupoRanking(formacion: { cohort: string | null; program_name: string }): string {
  const cohorte = formacion.cohort?.trim()
  if (cohorte) return cohorte.slice(0, 120)
  const programa = formacion.program_name?.trim()
  return programa ? programa.slice(0, 160) : 'Sin cohorte'
}

export type FilaRankingEntrada = {
  formation_id: string
  alias: string
  cohort: string | null
  program_name: string
  points: number
}

export type RankingCohorte = {
  grupo: string
  posicion: number | null
  total: number
  filas: { alias: string; puntos: number; yo: boolean }[]
}

export const MAX_RANKING_FILAS = 50

/**
 * Ranking de una cohorte con SOLO los alumnos que dieron opt-in (alias visible, nunca nombre ni
 * email). Ordena por puntos y desempata por alias; devuelve la posición del alumno aunque quede
 * fuera del top público.
 */
export function rankingDeCohorte(
  filas: readonly FilaRankingEntrada[],
  grupo: string,
  formationId: string
): RankingCohorte {
  const delGrupo = filas
    .filter((f) => grupoRanking(f) === grupo)
    .sort(
      (a, b) =>
        b.points - a.points || a.alias.localeCompare(b.alias, 'es') || a.formation_id.localeCompare(b.formation_id)
    )
  const idx = delGrupo.findIndex((f) => f.formation_id === formationId)
  return {
    grupo,
    posicion: idx >= 0 ? idx + 1 : null,
    total: delGrupo.length,
    filas: delGrupo.slice(0, MAX_RANKING_FILAS).map((f) => ({
      alias: f.alias,
      puntos: f.points,
      yo: f.formation_id === formationId,
    })),
  }
}

/** Valida ids de misión y formación que llegan de la UI/API. */
export function validarCompletada(input: unknown): Resultado<{ missionId: string; formationId: string }> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos no válidos' }
  const raw = input as Record<string, unknown>
  if (!esUuid(raw.missionId)) return { ok: false, error: 'Misión no válida' }
  if (!esUuid(raw.formationId)) return { ok: false, error: 'Formación no válida' }
  return { ok: true, data: { missionId: raw.missionId, formationId: raw.formationId } }
}

/** Venía varios días seguidos y ya no. Un solo día suelto no era una racha. */
export const rachaCortada = (a: { racha_actual: number; racha_maxima: number }): boolean =>
  a.racha_actual === 0 && a.racha_maxima >= 2
