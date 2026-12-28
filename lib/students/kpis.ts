// Panel de KPIs por cohorte y conectores de origen por prioridad (Producto P6).
//
// Módulo puro: lo comparten las rutas de servidor, la pantalla y los tests.
// Regla de honestidad: «un hueco no es un cero» y «sin base no hay porcentaje». Si no hay base,
// la métrica es `null` (la UI muestra «Sin datos» y el CSV deja la celda vacía). No se inventan
// clientes, ingresos, NPS ni conexiones.

import { toCsv } from '../forms/csv'
import { npsScoreOf } from '../forms/feedback'
import { PLATAFORMAS, ETIQUETAS_PLATAFORMA, type Plataforma, type Resultado } from './formaciones'
import { resumenResenas } from './resenas'
import { parseFechaDia } from '../sales/plan-cuotas'
import { evaluarSeguimientoAlumno, type FormacionSeguimiento, type HitoGuardado, type PasoResumen } from './seguimiento'

// ── Conectores de origen por prioridad ──────────────────────────────────────────────────────────

export const PRIORIDAD_CONECTORES_DEFECTO: readonly Plataforma[] = [
  'ghl',
  'hotmart',
  'hubspot',
  'skool',
  'whop',
  'propia',
  'otra',
]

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
  /** `true` = el proveedor ya está envuelto por el contrato de conectores (`lib/conectores`). */
  conContrato: boolean
}

export const CONECTORES_ORIGEN: Record<Plataforma, DefinicionConectorOrigen> = {
  ghl: {
    platform: 'ghl',
    etiqueta: ETIQUETAS_PLATAFORMA.ghl,
    descripcion: 'GoHighLevel: contactos, citas y pipeline. Ya tiene conector con contrato.',
    claves: ['GHL_API_TOKEN', 'GHL_LOCATION_ID'],
    clavesWebhook: ['GHL_WEBHOOK_SECRET'],
    conContrato: true,
  },
  hotmart: {
    platform: 'hotmart',
    etiqueta: ETIQUETAS_PLATAFORMA.hotmart,
    descripcion: 'Hotmart: productos y membresías. Se puede conectar por webhook de altas/bajas o importar con CSV.',
    claves: ['HOTMART_API_KEY'],
    clavesWebhook: [],
    conContrato: false,
  },
  hubspot: {
    platform: 'hubspot',
    etiqueta: ETIQUETAS_PLATAFORMA.hubspot,
    descripcion:
      'HubSpot: contactos y automatizaciones. Se puede conectar por webhook de altas/bajas o importar con CSV.',
    claves: ['HUBSPOT_API_KEY'],
    clavesWebhook: [],
    conContrato: false,
  },
  skool: {
    platform: 'skool',
    etiqueta: ETIQUETAS_PLATAFORMA.skool,
    descripcion:
      'Skool: solo se guardan credenciales. No hay API pública estable ni ruta de webhook montada; se usan enlaces manuales y CSV.',
    claves: ['SKOOL_API_KEY'],
    clavesWebhook: [],
    conContrato: false,
  },
  whop: {
    platform: 'whop',
    etiqueta: ETIQUETAS_PLATAFORMA.whop,
    descripcion: 'Whop: membresías y pagos. La lectura de origen todavía no tiene conector con contrato.',
    claves: ['WHOP_API_KEY'],
    clavesWebhook: ['WHOP_WEBHOOK_SECRET'],
    conContrato: false,
  },
  propia: {
    platform: 'propia',
    etiqueta: ETIQUETAS_PLATAFORMA.propia,
    descripcion: 'Plataforma propia o enlaces manuales. Se gestiona con el hub del cliente y la importación CSV.',
    claves: [],
    clavesWebhook: [],
    conContrato: false,
  },
  otra: {
    platform: 'otra',
    etiqueta: ETIQUETAS_PLATAFORMA.otra,
    descripcion: 'Otra plataforma sin conector. Se gestiona con el hub del cliente y la importación CSV.',
    claves: [],
    clavesWebhook: [],
    conContrato: false,
  },
}

/**
 * Estado honesto del conector: `conectado` solo si está envuelto por el contrato y tiene todas sus
 * claves mínimas. Con claves completas pero sin conector de origen implementado => `credenciales`.
 */
export function estadoConectorOrigen(
  platform: Plataforma,
  clavesConfiguradas: ReadonlySet<string>
): EstadoConectorOrigen {
  const def = CONECTORES_ORIGEN[platform]
  if (def.claves.length === 0) return 'manual'
  const hay = def.claves.filter((k) => clavesConfiguradas.has(k)).length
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
  claves_faltantes: string[]
  webhook_listo: boolean | null
  con_contrato: boolean
  /** Formaciones de la subcuenta que declaran esta plataforma como origen. */
  formaciones: number
}

/** Valida una permutación exacta de las cinco plataformas (la prioridad 1 va primero). */
export function validarPrioridadConectores(input: unknown): Resultado<Plataforma[]> {
  const error = `La prioridad debe incluir exactamente ${PLATAFORMAS.join(', ')}`
  const crudo =
    input && typeof input === 'object' && Array.isArray((input as Record<string, unknown>).prioridad)
      ? ((input as Record<string, unknown>).prioridad as unknown[])
      : null
  if (!crudo) return { ok: false, error: 'Indica la prioridad de los conectores' }
  if (crudo.length !== PLATAFORMAS.length) return { ok: false, error }
  const orden: Plataforma[] = []
  for (const item of crudo) {
    if (typeof item !== 'string') return { ok: false, error }
    const p = item.trim().toLowerCase() as Plataforma
    if (!(PLATAFORMAS as readonly string[]).includes(p)) return { ok: false, error }
    if (orden.includes(p)) return { ok: false, error: 'La prioridad no puede repetir conectores' }
    orden.push(p)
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
  clavesConfiguradas: ReadonlySet<string>,
  formacionesPorPlataforma: Readonly<Record<Plataforma, number>>
): ConectorOrigenPanel[] {
  return prioridad.map((platform, idx) => {
    const def = CONECTORES_ORIGEN[platform]
    const estado = estadoConectorOrigen(platform, clavesConfiguradas)
    const faltantes = def.claves.filter((k) => !clavesConfiguradas.has(k))
    const webhookListo =
      def.clavesWebhook.length === 0 ? null : def.clavesWebhook.every((k) => clavesConfiguradas.has(k))
    return {
      platform,
      etiqueta: def.etiqueta,
      descripcion: def.descripcion,
      prioridad: idx + 1,
      estado,
      estado_etiqueta: ETIQUETAS_ESTADO_CONECTOR[estado],
      claves_faltantes: faltantes,
      webhook_listo: webhookListo,
      con_contrato: def.conContrato,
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
  programa: string
  cohorte: string | null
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
  /** Base madura: alumnos con acceso cuya formación empezó hace al menos 48 h. */
  con_base_48h: number
  activados_48h: number
  activacion_48h: number | null
  /** Base madura: alumnos con acceso cuya formación empezó hace al menos 7 días. */
  con_base_7d: number
  activados_7d: number
  activacion_7d: number | null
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

// Ventanas de activación y marcas del hub que demuestran que el cliente ya actuó.
const VENTANA_48H_MS = 48 * 3_600_000
const VENTANA_7D_MS = 7 * 24 * 3_600_000
const HITOS_ACTIVACION = new Set<string>(['primera_conexion', ...HITOS_AVANCE])

/** Inicio del reloj de activación: `start_date` (día UTC) o, si falta, creación de la ficha. */
function inicioFormacion(formacion: FormacionSeguimiento): number | null {
  const dia = formacion.start_date?.trim()
  if (dia) {
    const t = parseFechaDia(dia).getTime()
    if (Number.isFinite(t)) return t
  }
  const t = Date.parse(formacion.created_at)
  return Number.isFinite(t) ? t : null
}

/** Primer instante real de activación: visita al hub o primer hito del hub alcanzado. */
function instanteActivacion(alumno: AlumnoKpiEntrada): number | null {
  const marcas: number[] = []
  const visita = alumno.formacion.hub_first_view_at ? Date.parse(alumno.formacion.hub_first_view_at) : NaN
  if (Number.isFinite(visita)) marcas.push(visita)
  for (const h of alumno.hitos) {
    if (!HITOS_ACTIVACION.has(h.milestone)) continue
    const t = Date.parse(h.achieved_at)
    if (Number.isFinite(t)) marcas.push(t)
  }
  return marcas.length > 0 ? Math.min(...marcas) : null
}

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
  const ahoraMs = ahora.getTime()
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
    let base48 = 0
    let activados48 = 0
    let base7 = 0
    let activados7 = 0
    let conAvance = 0
    let exitos = 0
    let enRiesgo = 0
    let recuperados = 0
    const npsValores: number[] = []
    const ingresosValores: number[] = []
    for (const e of g.evaluaciones) {
      const hitos = new Set(e.alumno.hitos.map((h) => h.milestone))
      // «Han entrado» sigue midiendo la primera visita al hub o «Primera conexión».
      const activado = !!e.alumno.formacion.hub_first_view_at || hitos.has('primera_conexion')
      const instante = instanteActivacion(e.alumno)
      // Si ya abrió el hub o alcanzó un hito, tuvo acceso aunque luego se le retire el enlace.
      const acceso = !!e.alumno.formacion.access_url || hitos.has('acceso_entregado') || activado || instante !== null
      if (acceso) conAcceso += 1
      if (activado) activados += 1
      const inicio = inicioFormacion(e.alumno.formacion)
      if (acceso && inicio !== null) {
        const transcurrido = ahoraMs - inicio
        if (transcurrido >= VENTANA_48H_MS) {
          base48 += 1
          if (instante !== null && instante <= inicio + VENTANA_48H_MS) activados48 += 1
        }
        if (transcurrido >= VENTANA_7D_MS) {
          base7 += 1
          if (instante !== null && instante <= inicio + VENTANA_7D_MS) activados7 += 1
        }
      }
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
      con_base_48h: base48,
      activados_48h: activados48,
      activacion_48h: porcentaje(activados48, base48),
      con_base_7d: base7,
      activados_7d: activados7,
      activacion_7d: porcentaje(activados7, base7),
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
  'con_base_48h',
  'activados_48h',
  'activacion_48h_pct',
  'con_base_7d',
  'activados_7d',
  'activacion_7d_pct',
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
    f.con_base_48h,
    f.activados_48h,
    f.activacion_48h,
    f.con_base_7d,
    f.activados_7d,
    f.activacion_7d,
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
    etiqueta: 'Han entrado',
    detalle: 'Clientes con acceso entregado que abrieron su hub o marcaron «Primera conexión».',
  },
  {
    clave: 'activacion_48h',
    etiqueta: 'Activación a 48 h',
    detalle:
      'Clientes con acceso cuya formación empezó hace al menos 48 h y que abrieron el hub o alcanzaron un hito (primera conexión, primer módulo, clase asistida o primer resultado) en las primeras 48 h. Si no hay base madura, «Sin datos».',
  },
  {
    clave: 'activacion_7d',
    etiqueta: 'Activación a 7 días',
    detalle:
      'Clientes con acceso cuya formación empezó hace al menos 7 días y que abrieron el hub o alcanzaron un hito (primera conexión, primer módulo, clase asistida o primer resultado) en los primeros 7 días. Si no hay base madura, «Sin datos».',
  },
  {
    clave: 'avance',
    etiqueta: 'Avance',
    detalle: 'Clientes con algún hito de avance: primer módulo, clase asistida o primer resultado.',
  },
  {
    clave: 'exito',
    etiqueta: 'Éxito',
    detalle: 'Clientes con «Primer resultado» o etapa terminal del journey completada.',
  },
  {
    clave: 'riesgo',
    etiqueta: 'En riesgo',
    detalle: 'Clientes con alguna alerta de las reglas de seguimiento de P2.',
  },
  {
    clave: 'recuperacion',
    etiqueta: 'Recuperación',
    detalle: 'Clientes en riesgo con al menos un contacto de reactivación en estado «Reactivado».',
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
