// Panel de KPIs por cohorte y conectores de origen por prioridad (Producto P6).
//
// Módulo puro: lo comparten las rutas de servidor, la pantalla y los tests.
// Regla de honestidad: «un hueco no es un cero» y «sin base no hay porcentaje». Si no hay base,
// la métrica es `null` (la UI muestra «Sin datos» y el CSV deja la celda vacía). No se inventan
// alumnos, ingresos, NPS ni conexiones.

import { toCsv } from '../forms/csv'
import { npsScoreOf } from '../forms/feedback'
import { PLATAFORMAS, ETIQUETAS_PLATAFORMA, type Plataforma, type Resultado } from './formaciones'
import { resumenResenas } from './resenas'
import { evaluarSeguimientoAlumno, type FormacionSeguimiento, type HitoGuardado, type PasoResumen } from './seguimiento'

// ── Conectores de origen por prioridad ──────────────────────────────────────────────────────────

export const PRIORIDAD_CONECTORES_DEFECTO: readonly Plataforma[] = ['ghl', 'skool', 'whop', 'propia', 'otra']

export type ModoOrigen = 'api' | 'webhook' | 'manual'
export type EstadoConectorOrigen = 'conectado' | 'credenciales' | 'incompleto' | 'sin_conexion' | 'manual'

export const ETIQUETAS_ESTADO_CONECTOR: Record<EstadoConectorOrigen, string> = {
  conectado: 'Conectado',
  credenciales: 'Credenciales listas (sin conector de origen)',
  incompleto: 'Credenciales incompletas',
  sin_conexion: 'Sin conexión',
  manual: 'Manual (sin conector)',
}

export type DefinicionConectorOrigen = {
  platform: Plataforma
  etiqueta: string
  descripcion: string
  /** Claves mínimas del catálogo de Integraciones para considerar la fuente conectada. */
  claves: readonly string[]
  /** Claves del webhook entrante, si el proveedor lo tiene. */
  clavesWebhook: readonly string[]
  modo: ModoOrigen
  /** `true` = el proveedor ya está envuelto por el contrato de conectores (`lib/conectores`). */
  conContrato: boolean
  webhookPath: string | null
}

export const CONECTORES_ORIGEN: Record<Plataforma, DefinicionConectorOrigen> = {
  ghl: {
    platform: 'ghl',
    etiqueta: ETIQUETAS_PLATAFORMA.ghl,
    descripcion: 'GoHighLevel: contactos, citas y pipeline. Ya tiene conector con contrato y webhook entrante.',
    claves: ['GHL_API_TOKEN', 'GHL_LOCATION_ID'],
    clavesWebhook: ['GHL_WEBHOOK_SECRET'],
    modo: 'api',
    conContrato: true,
    webhookPath: '/api/{tenant}/evergreen/webhooks/ghl',
  },
  skool: {
    platform: 'skool',
    etiqueta: ETIQUETAS_PLATAFORMA.skool,
    descripcion:
      'Skool: solo se guardan credenciales. No hay API pública estable ni ruta de webhook montada; se usan enlaces manuales y CSV.',
    claves: ['SKOOL_API_KEY'],
    clavesWebhook: [],
    modo: 'api',
    conContrato: false,
    webhookPath: null,
  },
  whop: {
    platform: 'whop',
    etiqueta: ETIQUETAS_PLATAFORMA.whop,
    descripcion:
      'Whop: membresías y pagos con webhook entrante. La lectura de origen todavía no tiene conector con contrato.',
    claves: ['WHOP_API_KEY'],
    clavesWebhook: ['WHOP_WEBHOOK_SECRET'],
    modo: 'webhook',
    conContrato: false,
    webhookPath: '/api/{tenant}/evergreen/webhooks/whop',
  },
  propia: {
    platform: 'propia',
    etiqueta: ETIQUETAS_PLATAFORMA.propia,
    descripcion: 'Plataforma propia o enlaces manuales. Se gestiona con el hub del alumno y la importación CSV.',
    claves: [],
    clavesWebhook: [],
    modo: 'manual',
    conContrato: false,
    webhookPath: null,
  },
  otra: {
    platform: 'otra',
    etiqueta: ETIQUETAS_PLATAFORMA.otra,
    descripcion: 'Otra plataforma sin conector. Se gestiona con el hub del alumno y la importación CSV.',
    claves: [],
    clavesWebhook: [],
    modo: 'manual',
    conContrato: false,
    webhookPath: null,
  },
}

/**
 * Estado honesto del conector: `conectado` solo si está envuelto por el contrato y tiene todas sus
 * claves mínimas. Con claves completas pero sin conector de origen implementado => `credenciales`.
 */
export function estadoConectorOrigen(
  platform: Plataforma,
  clavesConfiguradas: ReadonlySet<string> | readonly string[]
): EstadoConectorOrigen {
  const def = CONECTORES_ORIGEN[platform]
  if (def.claves.length === 0) return 'manual'
  const presentes = new Set(clavesConfiguradas)
  const hay = def.claves.filter((k) => presentes.has(k)).length
  if (hay === 0) return 'sin_conexion'
  if (hay < def.claves.length) return 'incompleto'
  return def.conContrato ? 'conectado' : 'credenciales'
}

export type ConectorOrigenPanel = {
  platform: Plataforma
  etiqueta: string
  descripcion: string
  prioridad: number
  estado: EstadoConectorOrigen
  estado_etiqueta: string
  claves_minimas: string[]
  claves_faltantes: string[]
  webhook_listo: boolean | null
  modo: ModoOrigen
  con_contrato: boolean
  webhook_path: string | null
  /** Formaciones de la subcuenta que declaran esta plataforma como origen. */
  formaciones: number
}

/** Valida una permutación exacta de las cinco plataformas (la prioridad 1 va primero). */
export function validarPrioridadConectores(input: unknown): Resultado<Plataforma[]> {
  const crudo = Array.isArray(input)
    ? input
    : input && typeof input === 'object' && Array.isArray((input as Record<string, unknown>).prioridad)
      ? ((input as Record<string, unknown>).prioridad as unknown[])
      : null
  if (!crudo) return { ok: false, error: 'Indica la prioridad de los conectores' }
  if (crudo.length !== PLATAFORMAS.length) {
    return { ok: false, error: 'La prioridad debe incluir exactamente ghl, skool, whop, propia y otra' }
  }
  const orden: Plataforma[] = []
  for (const item of crudo) {
    if (typeof item !== 'string') {
      return { ok: false, error: 'La prioridad debe incluir exactamente ghl, skool, whop, propia y otra' }
    }
    const p = item.trim().toLowerCase()
    if (!(PLATAFORMAS as readonly string[]).includes(p)) {
      return { ok: false, error: 'La prioridad debe incluir exactamente ghl, skool, whop, propia y otra' }
    }
    if (orden.includes(p as Plataforma)) {
      return { ok: false, error: 'La prioridad no puede repetir conectores' }
    }
    orden.push(p as Plataforma)
  }
  if (orden.length !== PLATAFORMAS.length) {
    return { ok: false, error: 'La prioridad debe incluir exactamente ghl, skool, whop, propia y otra' }
  }
  return { ok: true, data: orden }
}

/** Completa una prioridad guardada (aunque esté parcial) con el orden por defecto. */
export function ordenarConectores(filas: readonly { platform: string; priority: number }[]): Plataforma[] {
  const validas = filas
    .filter((f) => (PLATAFORMAS as readonly string[]).includes(f.platform))
    .filter((f) => Number.isInteger(f.priority) && f.priority >= 1 && f.priority <= PLATAFORMAS.length)
    .sort((a, b) => a.priority - b.priority || a.platform.localeCompare(b.platform))
  const orden: Plataforma[] = []
  for (const f of validas) {
    const p = f.platform as Plataforma
    if (!orden.includes(p)) orden.push(p)
  }
  for (const p of PRIORIDAD_CONECTORES_DEFECTO) {
    if (!orden.includes(p)) orden.push(p)
  }
  return orden
}

/** Construye la lista ordenada de conectores con su estado real y uso en formaciones. */
export function conectoresDePanel(
  prioridad: readonly Plataforma[],
  clavesConfiguradas: ReadonlySet<string> | readonly string[],
  formacionesPorPlataforma: Readonly<Record<Plataforma, number>>
): ConectorOrigenPanel[] {
  const presentes = new Set(clavesConfiguradas)
  const orden = [...prioridad]
  for (const p of PRIORIDAD_CONECTORES_DEFECTO) if (!orden.includes(p)) orden.push(p)
  return orden.map((platform, idx) => {
    const def = CONECTORES_ORIGEN[platform]
    const estado = estadoConectorOrigen(platform, presentes)
    const faltantes = def.claves.filter((k) => !presentes.has(k))
    const webhookListo = def.clavesWebhook.length === 0 ? null : def.clavesWebhook.every((k) => presentes.has(k))
    return {
      platform,
      etiqueta: def.etiqueta,
      descripcion: def.descripcion,
      prioridad: idx + 1,
      estado,
      estado_etiqueta: ETIQUETAS_ESTADO_CONECTOR[estado],
      claves_minimas: [...def.claves],
      claves_faltantes: faltantes,
      webhook_listo: webhookListo,
      modo: def.modo,
      con_contrato: def.conContrato,
      webhook_path: def.webhookPath,
      formaciones: formacionesPorPlataforma[platform] ?? 0,
    }
  })
}

// ── KPIs por cohorte ────────────────────────────────────────────────────────────────────────────

export const SIN_COHORTE = 'Sin cohorte'

export function claveCohorte(programa: string, cohorte: string | null): string {
  return JSON.stringify([programa, cohorte])
}

export type AlumnoKpiEntrada = {
  formationId: string
  saleId: string
  programa: string
  cohorte: string | null
  sourcePlatform: Plataforma
  formacion: FormacionSeguimiento
  paso: PasoResumen
  progresoMovedAt: string | null
  hitos: readonly HitoGuardado[]
  /** `true` = tiene cuotas vencidas o en mora; `false` = lectura fiable sin deuda vencida. */
  impago: boolean | null
  /** Importe bruto de la venta (`sales.gross_amount`); `null` si no hay importe fiable. */
  ingreso: number | null
  /** NPS de la ficha del contacto (0-10) o `null` si no se ha medido. */
  nps: number | null
  /** `true` = existe al menos un contacto de reactivación con resultado `reactivado`. */
  reactivado: boolean
}

export type ResenaKpiEntrada = { formationId: string; status: string; rating: number | null }
export type ValoracionKpiEntrada = {
  formationId: string
  classRating: number | null
  teacherRating: number | null
}
export type ReferidoKpiEntrada = { formationId: string; status: string }

export type EntradaKpisCohortes = {
  ahora: Date
  alumnos: readonly AlumnoKpiEntrada[]
  resenas: readonly ResenaKpiEntrada[]
  valoraciones: readonly ValoracionKpiEntrada[]
  referidos: readonly ReferidoKpiEntrada[]
}

export type FilaCohorteKpi = {
  clave: string
  programa: string
  cohorte: string | null
  alumnos: number
  /** Alumnos con acceso entregado (base de activación). */
  con_acceso: number
  activados: number
  activacion: number | null
  con_avance: number
  avance: number | null
  exitos: number
  exito: number | null
  en_riesgo: number
  riesgo: number | null
  recuperados: number
  recuperacion: number | null
  satisfaccion: number | null
  resenas_recibidas: number
  nps: number | null
  nps_respuestas: number
  calidad_clases: number | null
  valoraciones_clases: number
  calidad_profesores: number | null
  valoraciones_profesores: number
  referidos_registrados: number
  referidos_activos: number
  referidos_pagados: number
  ingresos: number | null
}

const HITOS_AVANCE = ['primer_modulo', 'clase_asistida', 'primer_resultado'] as const

function redondear(n: number, decimales: number): number {
  const factor = 10 ** decimales
  return Math.round((n + Number.EPSILON) * factor) / factor
}

function porcentaje(parte: number, base: number): number | null {
  // Sin base no hay porcentaje: nunca se enseña un 0 engañoso.
  if (!Number.isFinite(base) || base <= 0) return null
  return redondear((parte / base) * 100, 1)
}

function media(valores: readonly number[]): number | null {
  if (valores.length === 0) return null
  return redondear(valores.reduce((a, b) => a + b, 0) / valores.length, 2)
}

function numeroFinito(v: unknown): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN
  return Number.isFinite(n) ? n : null
}

/** Calcula una fila honesta por cada cohorte (programa + cohorte). Pura y determinista. */
export function calcularKpisCohortes(entrada: EntradaKpisCohortes): FilaCohorteKpi[] {
  const ahora = entrada.ahora
  type Acumulador = {
    programa: string
    cohorte: string | null
    alumnos: AlumnoKpiEntrada[]
    evaluaciones: { alumno: AlumnoKpiEntrada; enRiesgo: boolean; esExito: boolean }[]
  }
  const grupos = new Map<string, Acumulador>()
  for (const a of entrada.alumnos) {
    const programa = a.programa.trim() || 'Sin programa'
    const cohorte = a.cohorte?.trim() ? a.cohorte.trim() : null
    const clave = claveCohorte(programa, cohorte)
    const g = grupos.get(clave) ?? { programa, cohorte, alumnos: [], evaluaciones: [] }
    g.alumnos.push(a)
    const evaluacion = evaluarSeguimientoAlumno({
      formacion: a.formacion,
      paso: a.paso,
      progresoMovedAt: a.progresoMovedAt,
      impago: a.impago,
      // Sin modelo canónico de asistencia: señal «sin datos», nunca un 0.
      asistencia: null,
      hitos: a.hitos,
      ahora,
    })
    const completados = new Set(evaluacion.hitos.filter((h) => h.completado).map((h) => h.clave))
    const esExito = !!a.paso?.is_terminal || completados.has('primer_resultado')
    g.evaluaciones.push({ alumno: a, enRiesgo: evaluacion.estado === 'en_riesgo', esExito })
    grupos.set(clave, g)
  }

  const formacionACohorte = new Map(
    entrada.alumnos.map((a) => [
      a.formationId,
      claveCohorte(a.programa.trim() || 'Sin programa', a.cohorte?.trim() ? a.cohorte.trim() : null),
    ])
  )

  const filas: FilaCohorteKpi[] = []
  for (const [clave, g] of grupos) {
    const total = g.alumnos.length
    let conAcceso = 0
    let activados = 0
    let conAvance = 0
    let exitos = 0
    let enRiesgo = 0
    let recuperados = 0
    const npsValores: number[] = []
    const ingresosValores: number[] = []
    for (const e of g.evaluaciones) {
      const hitos = new Set(e.alumno.hitos.map((h) => h.milestone))
      // Mismos hitos automáticos que evalúa P2: hub visitado o hito manual de primera conexión.
      const acceso = !!e.alumno.formacion.access_url || hitos.has('acceso_entregado')
      if (acceso) conAcceso += 1
      const activado = !!e.alumno.formacion.hub_first_view_at || hitos.has('primera_conexion')
      if (activado) activados += 1
      if (HITOS_AVANCE.some((h) => hitos.has(h))) conAvance += 1
      if (e.esExito) exitos += 1
      if (e.enRiesgo) {
        enRiesgo += 1
        if (e.alumno.reactivado) recuperados += 1
      }
      const nps = numeroFinito(e.alumno.nps)
      if (nps !== null && nps >= 0 && nps <= 10) npsValores.push(nps)
      const ingreso = numeroFinito(e.alumno.ingreso)
      if (ingreso !== null) ingresosValores.push(ingreso)
    }

    const resenas = entrada.resenas.filter((r) => formacionACohorte.get(r.formationId) === clave)
    const resumen = resumenResenas(resenas)
    const valoraciones = entrada.valoraciones.filter((v) => formacionACohorte.get(v.formationId) === clave)
    const notasClase = valoraciones
      .map((v) => numeroFinito(v.classRating))
      .filter((v): v is number => v !== null && v >= 1 && v <= 5)
    const notasProfesor = valoraciones
      .map((v) => numeroFinito(v.teacherRating))
      .filter((v): v is number => v !== null && v >= 1 && v <= 5)
    const referidos = entrada.referidos.filter((r) => formacionACohorte.get(r.formationId) === clave)

    filas.push({
      clave,
      programa: g.programa,
      cohorte: g.cohorte,
      alumnos: total,
      con_acceso: conAcceso,
      activados,
      activacion: porcentaje(activados, conAcceso),
      con_avance: conAvance,
      avance: porcentaje(conAvance, total),
      exitos,
      exito: porcentaje(exitos, total),
      en_riesgo: enRiesgo,
      riesgo: porcentaje(enRiesgo, total),
      recuperados,
      recuperacion: porcentaje(recuperados, enRiesgo),
      satisfaccion: resumen.media,
      resenas_recibidas: resumen.recibidas,
      nps: npsScoreOf(npsValores),
      nps_respuestas: npsValores.length,
      calidad_clases: media(notasClase),
      valoraciones_clases: notasClase.length,
      calidad_profesores: media(notasProfesor),
      valoraciones_profesores: notasProfesor.length,
      referidos_registrados: referidos.length,
      referidos_activos: referidos.filter((r) => r.status === 'activo' || r.status === 'pagado').length,
      referidos_pagados: referidos.filter((r) => r.status === 'pagado').length,
      ingresos:
        ingresosValores.length > 0
          ? redondear(
              ingresosValores.reduce((a, b) => a + b, 0),
              2
            )
          : null,
    })
  }

  return filas.sort(
    (a, b) =>
      a.programa.localeCompare(b.programa, 'es') ||
      // Las cohortes con nombre van antes que «Sin cohorte»: el panel abre en una cohorte real.
      Number(a.cohorte === null) - Number(b.cohorte === null) ||
      (a.cohorte ?? '').localeCompare(b.cohorte ?? '', 'es') ||
      a.clave.localeCompare(b.clave)
  )
}

// ── Exportación CSV ─────────────────────────────────────────────────────────────────────────────

export const COLUMNAS_CSV_KPIS = [
  'programa',
  'cohorte',
  'alumnos',
  'con_acceso',
  'activados',
  'activacion_pct',
  'con_avance',
  'avance_pct',
  'exitos',
  'exito_pct',
  'en_riesgo',
  'riesgo_pct',
  'recuperados',
  'recuperacion_pct',
  'satisfaccion',
  'resenas_recibidas',
  'nps',
  'nps_respuestas',
  'calidad_clases',
  'valoraciones_clases',
  'calidad_profesores',
  'valoraciones_profesores',
  'referidos_registrados',
  'referidos_activos',
  'referidos_pagados',
  'ingresos',
] as const

/**
 * CSV con BOM, separador `;` (Excel es-ES), escape de comillas y neutralización de fórmulas.
 * Las métricas sin base van vacías: nunca como 0.
 */
export function construirCsvKpis(filas: readonly FilaCohorteKpi[]): string {
  const cuerpo = filas.map((f) => [
    f.programa,
    f.cohorte ?? SIN_COHORTE,
    f.alumnos,
    f.con_acceso,
    f.activados,
    f.activacion,
    f.con_avance,
    f.avance,
    f.exitos,
    f.exito,
    f.en_riesgo,
    f.riesgo,
    f.recuperados,
    f.recuperacion,
    f.satisfaccion,
    f.resenas_recibidas,
    f.nps,
    f.nps_respuestas,
    f.calidad_clases,
    f.valoraciones_clases,
    f.calidad_profesores,
    f.valoraciones_profesores,
    f.referidos_registrados,
    f.referidos_activos,
    f.referidos_pagados,
    f.ingresos,
  ])
  return toCsv([[...COLUMNAS_CSV_KPIS], ...cuerpo])
}

// ── Validación de la entrada del panel ──────────────────────────────────────────────────────────

export const DEFINICIONES_KPI = [
  {
    clave: 'activacion',
    etiqueta: 'Activación',
    detalle: 'Alumnos con acceso entregado que abrieron su hub o marcaron «Primera conexión».',
  },
  {
    clave: 'avance',
    etiqueta: 'Avance',
    detalle: 'Alumnos con algún hito de avance: primer módulo, clase asistida o primer resultado.',
  },
  {
    clave: 'exito',
    etiqueta: 'Éxito',
    detalle: 'Alumnos con «Primer resultado» o etapa terminal del journey completada.',
  },
  {
    clave: 'riesgo',
    etiqueta: 'En riesgo',
    detalle: 'Alumnos con alguna alerta de las reglas de seguimiento de P2.',
  },
  {
    clave: 'recuperacion',
    etiqueta: 'Recuperación',
    detalle: 'Alumnos en riesgo con al menos un contacto de reactivación en estado «Reactivado».',
  },
  {
    clave: 'satisfaccion',
    etiqueta: 'Satisfacción',
    detalle: 'Media de las reseñas recibidas (1 a 5).',
  },
  {
    clave: 'nps',
    etiqueta: 'NPS',
    detalle: 'NPS clásico (–100 a 100) calculado con el NPS de la ficha de cada alumno (0 a 10).',
  },
  {
    clave: 'calidad',
    etiqueta: 'Calidad',
    detalle: 'Medias de las valoraciones de clases y profesores de P3.',
  },
  {
    clave: 'ingresos',
    etiqueta: 'Ingresos',
    detalle: 'Suma del importe bruto de las ventas de alumnos de la cohorte (ventas no canceladas).',
  },
] as const
