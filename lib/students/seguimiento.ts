// Journey 0 → éxito, señales de inactividad, bandeja «necesitan atención» y reactivación (Producto P2).
//
// Módulo puro: lo comparten las rutas de servidor, la pantalla de atención y los tests.
// Regla de honestidad: «un hueco no es un cero». Si no hay una fecha o una medición canónica, la
// señal devuelve `sin_datos` con su explicación y NO se pinta como 0 ni como alerta inventada.

export const HITOS_EXITO = [
  {
    clave: 'acceso_entregado',
    etiqueta: 'Acceso entregado',
    automatico: true,
    descripcion: 'La formación ya tiene un enlace de acceso.',
  },
  {
    clave: 'primera_conexion',
    etiqueta: 'Primera conexión',
    automatico: true,
    descripcion: 'El cliente abrió su hub privado por primera vez.',
  },
  {
    clave: 'primer_modulo',
    etiqueta: 'Primer módulo',
    automatico: false,
    descripcion: 'El cliente completó su primer módulo.',
  },
  {
    clave: 'clase_asistida',
    etiqueta: 'Clase asistida',
    automatico: false,
    descripcion: 'El cliente asistió a su primera clase en directo.',
  },
  {
    clave: 'primer_resultado',
    etiqueta: 'Primer resultado',
    automatico: false,
    descripcion: 'El cliente consiguió su primer resultado medible.',
  },
] as const

export type ClaveHito = (typeof HITOS_EXITO)[number]['clave']
export type HitoManual = Exclude<ClaveHito, 'acceso_entregado' | 'primera_conexion'>

export const CLAVES_HITO: readonly ClaveHito[] = HITOS_EXITO.map((h) => h.clave)
export const HITOS_MANUALES: readonly HitoManual[] = ['primer_modulo', 'clase_asistida', 'primer_resultado']

export function esClaveHito(valor: unknown): valor is ClaveHito {
  return typeof valor === 'string' && (CLAVES_HITO as readonly string[]).includes(valor)
}

export function validarHitoManual(valor: unknown): Resultado<HitoManual> {
  if (typeof valor !== 'string' || !(HITOS_MANUALES as readonly string[]).includes(valor)) {
    return {
      ok: false,
      error: 'Solo se pueden marcar hitos manuales (primer módulo, clase asistida o primer resultado)',
    }
  }
  return { ok: true, data: valor as HitoManual }
}

// ── Plantillas de reactivación ──────────────────────────────────────────────────────────────────

export const PLANTILLAS_REACTIVACION = [
  {
    clave: 'primer_contacto',
    etiqueta: 'Primer contacto',
    asunto: '¿Retomamos tu formación?',
    cuerpo:
      'Hola {{nombre}}: te escribimos por tu formación «{{formacion}}». Hace tiempo que no vemos movimiento y queremos ayudarte a retomar el siguiente paso. ¿Te viene bien que hablemos?',
  },
  {
    clave: 'seguimiento',
    etiqueta: 'Seguimiento',
    asunto: 'Seguimos pendientes de ti',
    cuerpo:
      'Hola {{nombre}}: te escribimos de nuevo por tu formación «{{formacion}}». Seguimos pendientes de ti; dime cuándo te viene bien y te ayudo con lo que necesites.',
  },
  {
    clave: 'ultimo_aviso',
    etiqueta: 'Último aviso',
    asunto: 'Último recordatorio de tu formación',
    cuerpo:
      'Hola {{nombre}}: este es nuestro último recordatorio sobre «{{formacion}}». Si necesitas retomarlo o resolver una duda, responde a este mensaje y te ayudamos.',
  },
] as const

export type ClaveReactivacion = (typeof PLANTILLAS_REACTIVACION)[number]['clave']

/** Mensajes de un momento concreto. No cuentan como toques de la secuencia de reactivación. */
export const PLANTILLAS_MOMENTO = [
  {
    clave: 'onboarding',
    etiqueta: 'Empezar',
    asunto: 'Tu primer paso',
    cuerpo:
      'Hola {{nombre}}: ya tienes tu plaza en «{{formacion}}» y solo falta la llamada de onboarding para empezar. ¿Qué día te viene bien?',
  },
  {
    clave: 'renovacion',
    etiqueta: 'Renovación',
    asunto: 'Tu siguiente etapa',
    cuerpo:
      'Hola {{nombre}}: tu programa «{{formacion}}» llega a su final. Me gustaría repasar contigo lo que has conseguido y ver si tiene sentido continuar. ¿Hablamos esta semana?',
  },
  {
    clave: 'testimonio',
    etiqueta: 'Testimonio',
    asunto: '¿Nos cuentas tu experiencia?',
    cuerpo:
      'Hola {{nombre}}: has terminado «{{formacion}}», enhorabuena. ¿Nos cuentas en un par de minutos cómo estabas al empezar y qué ha cambiado? Nos ayuda mucho.',
  },
] as const

export const PLANTILLAS_ALUMNO = [...PLANTILLAS_REACTIVACION, ...PLANTILLAS_MOMENTO] as const
export type ClavePlantilla = (typeof PLANTILLAS_ALUMNO)[number]['clave']

export function esClavePlantilla(valor: unknown): valor is ClavePlantilla {
  return typeof valor === 'string' && PLANTILLAS_ALUMNO.some((p) => p.clave === valor)
}

export const CANALES_REACTIVACION = ['email', 'whatsapp'] as const
export type CanalReactivacion = (typeof CANALES_REACTIVACION)[number]

export const RESULTADOS_REACTIVACION = [
  'enviado',
  'sin_respuesta',
  'respondido',
  'reactivado',
  'no_interesado',
] as const
export type ResultadoReactivacion = (typeof RESULTADOS_REACTIVACION)[number]

export const ETIQUETAS_CANAL: Record<CanalReactivacion, string> = {
  email: 'Correo',
  whatsapp: 'WhatsApp',
}

export const ETIQUETAS_RESULTADO: Record<ResultadoReactivacion, string> = {
  enviado: 'Enviado',
  sin_respuesta: 'Sin respuesta',
  respondido: 'Respondió',
  reactivado: 'Reactivado',
  no_interesado: 'No interesado',
}

function limpiarTexto(valor: unknown, max: number): string {
  if (typeof valor !== 'string') return ''
  return valor
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

/** Construye el mensaje de una plantilla con los datos reales del alumno (sin HTML ni enlaces). */
export function construirMensajeReactivacion(
  clave: ClavePlantilla,
  datos: { nombre: string; formacion: string }
): string {
  const plantilla = PLANTILLAS_ALUMNO.find((p) => p.clave === clave)
  if (!plantilla) throw new Error('Plantilla de reactivación no válida')
  const nombre = limpiarTexto(datos.nombre, 80) || 'cliente'
  const formacion = limpiarTexto(datos.formacion, 120) || 'tu formación'
  return plantilla.cuerpo.replace(/\{\{nombre\}\}/g, nombre).replace(/\{\{formacion\}\}/g, formacion)
}

export function asuntoReactivacion(clave: ClavePlantilla, formacion: string): string {
  const plantilla = PLANTILLAS_ALUMNO.find((p) => p.clave === clave)
  const asunto = plantilla?.asunto ?? 'Tu formación'
  const nombreFormacion = limpiarTexto(formacion, 80)
  return nombreFormacion ? `${asunto} · ${nombreFormacion}` : asunto
}

export type ContactoReactivacionValidado = {
  channel: CanalReactivacion
  templateKey: ClavePlantilla
  outcome: ResultadoReactivacion
  notes: string | null
}

/** Valida el registro de un contacto de reactivación. No envía nada: solo valida lo que se guarda. */
export function validarContactoReactivacion(input: unknown): Resultado<ContactoReactivacionValidado> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos del contacto no válidos' }
  const raw = input as Record<string, unknown>
  if (typeof raw.channel !== 'string' || !(CANALES_REACTIVACION as readonly string[]).includes(raw.channel)) {
    return { ok: false, error: 'El canal debe ser correo o WhatsApp' }
  }
  if (!esClavePlantilla(raw.templateKey)) {
    return { ok: false, error: 'La plantilla de reactivación no es válida' }
  }
  if (typeof raw.outcome !== 'string' || !(RESULTADOS_REACTIVACION as readonly string[]).includes(raw.outcome)) {
    return { ok: false, error: 'El resultado del contacto no es válido' }
  }
  const notesRaw = raw.notes
  if (notesRaw !== undefined && notesRaw !== null && typeof notesRaw !== 'string') {
    return { ok: false, error: 'Las notas no son válidas' }
  }
  const notes = typeof notesRaw === 'string' ? notesRaw.trim() : ''
  if (notes.length > 1000) return { ok: false, error: 'Las notas no pueden superar 1000 caracteres' }
  return {
    ok: true,
    data: {
      channel: raw.channel as CanalReactivacion,
      templateKey: raw.templateKey,
      outcome: raw.outcome as ResultadoReactivacion,
      notes: notes || null,
    },
  }
}

export type AccionReactivacion = {
  template_key: string
  outcome: string
  contacted_at: string
}

export type Secuencia = {
  estado: 'activa' | 'detenida' | 'completada'
  plantilla: ClaveReactivacion | null
  motivo: string
}

/**
 * Secuencia simple de hasta 3 toques. Se detiene si el alumno respondió, se reactivó o dijo que no;
 * tras el tercer intento sin respuesta queda completada. No inventa esperas mínimas: el equipo
 * decide cuándo pulsar.
 */
export function secuenciaReactivacion(acciones: readonly AccionReactivacion[]): Secuencia {
  const ordenadas = acciones
    .filter((a) => !PLANTILLAS_MOMENTO.some((p) => p.clave === a.template_key))
    .sort((a, b) => Date.parse(b.contacted_at) - Date.parse(a.contacted_at))
  const ultima = ordenadas[0]
  if (ultima && ['respondido', 'reactivado', 'no_interesado'].includes(ultima.outcome)) {
    return {
      estado: 'detenida',
      plantilla: null,
      motivo:
        ultima.outcome === 'no_interesado'
          ? 'El cliente dijo que no; no se sugiere otro mensaje.'
          : ultima.outcome === 'reactivado'
            ? 'El cliente está reactivado; no se sugiere otro mensaje.'
            : 'El cliente respondió; continúa la conversación sin plantilla automática.',
    }
  }
  if (ordenadas.length >= 3) {
    return {
      estado: 'completada',
      plantilla: null,
      motivo: 'La secuencia de 3 toques está completa. Puedes registrar otro contacto manual si hace falta.',
    }
  }
  const siguiente: ClaveReactivacion =
    ordenadas.length === 0 ? 'primer_contacto' : ordenadas.length === 1 ? 'seguimiento' : 'ultimo_aviso'
  return {
    estado: 'activa',
    plantilla: siguiente,
    motivo: ordenadas.length === 0 ? 'Aún no hay ningún contacto registrado.' : `Toque ${ordenadas.length + 1} de 3.`,
  }
}

// ── Señales y evaluación ────────────────────────────────────────────────────────────────────────

export type EstadoSenal = 'alerta' | 'ok' | 'sin_datos'
export type ClaveSenal = 'sin_avanzar' | 'sin_entrar_hub' | 'sin_asistir' | 'impago' | 'sin_resultado'
export type GravedadSenal = 'alta' | 'media'

export type Senal = {
  clave: ClaveSenal
  etiqueta: string
  estado: EstadoSenal
  detalle: string
  dias?: number | null
  gravedad?: GravedadSenal | null
}

export type FormacionSeguimiento = {
  id: string
  created_at: string
  start_date: string | null
  access_url: string | null
  access_active: boolean
  hub_first_view_at: string | null
  hub_last_view_at: string | null
  hub_tracking_since: string | null
}

export type PasoResumen = {
  id: string
  name: string
  category: string | null
  is_terminal: boolean
} | null

export type HitoGuardado = { milestone: string; achieved_at: string }

export type EntradaEvaluacion = {
  formacion: FormacionSeguimiento
  paso: PasoResumen
  progresoMovedAt: string | null
  /** `null` = no hay lectura fiable de cuotas; `false` = no hay deuda vencida en mora. */
  impago: boolean | null
  /** `null` = no hay modelo de asistencia conectado; no se inventa un 0. */
  asistencia: { asistidas: number; total: number } | null
  hitos: readonly HitoGuardado[]
  ahora?: Date
}

export type HitoEstado = {
  clave: ClaveHito
  etiqueta: string
  automatico: boolean
  descripcion: string
  completado: boolean
  achievedAt: string | null
}

export type EstadoSeguimiento = 'exito' | 'en_riesgo' | 'al_dia'
export type PrioridadSeguimiento = 'urgente' | 'alta' | 'media' | 'baja'

export type EvaluacionSeguimiento = {
  estado: EstadoSeguimiento
  prioridad: PrioridadSeguimiento
  senales: Senal[]
  motivos: Senal[]
  hitos: HitoEstado[]
  hitosCompletados: number
}

export const DIAS_SIN_AVANCE_ATENCION = 7
export const DIAS_SIN_AVANCE_ALTO = 14
export const DIAS_SIN_HUB = 7
export const DIAS_MINIMOS_TRACKING_HUB = 7
export const UMBRAL_BAJA_ASISTENCIA = 0.5

function fechaValida(iso: string | null | undefined): number | null {
  if (!iso) return null
  const t = Date.parse(iso)
  return Number.isFinite(t) ? t : null
}

function diasDesde(iso: string | null | undefined, ahora: Date): number | null {
  const t = fechaValida(iso)
  if (t === null) return null
  return Math.max(0, Math.floor((ahora.getTime() - t) / 86_400_000))
}

/** Hitos de la formación combinando los guardados con las fuentes automáticas de la ficha. */
export function hitosDeAlumno(formacion: FormacionSeguimiento, hitos: readonly HitoGuardado[]): HitoEstado[] {
  const porClave = new Map(hitos.map((h) => [h.milestone, h.achieved_at]))
  return HITOS_EXITO.map((h) => {
    const guardado = porClave.get(h.clave) ?? null
    let completado = !!guardado
    let achievedAt = guardado
    if (h.clave === 'acceso_entregado' && formacion.access_url) {
      completado = true
      achievedAt = guardado ?? formacion.created_at
    }
    if (h.clave === 'primera_conexion' && formacion.hub_first_view_at) {
      completado = true
      achievedAt = guardado ?? formacion.hub_first_view_at
    }
    return {
      clave: h.clave,
      etiqueta: h.etiqueta,
      automatico: h.automatico,
      descripcion: h.descripcion,
      completado,
      achievedAt,
    }
  })
}

/**
 * Evalúa a un alumno con las señales disponibles. Devuelve `sin_datos` (nunca `ok` ni `alerta`) en
 * las señales que aún no tienen una fuente canónica: asistencia a clases y avance porcentual del
 * curso. El impago es `null` cuando la lectura de cuotas no es fiable.
 */
export function evaluarSeguimientoAlumno(entrada: EntradaEvaluacion): EvaluacionSeguimiento {
  const ahora = entrada.ahora ?? new Date()
  const f = entrada.formacion
  const hitos = hitosDeAlumno(f, entrada.hitos)
  const completados = new Set(hitos.filter((h) => h.completado).map((h) => h.clave))
  const senales: Senal[] = []

  // 1. Sin avanzar: días desde el último movimiento del journey o, si no hay progreso, desde el alta.
  const refAvance =
    fechaValida(entrada.progresoMovedAt) !== null
      ? entrada.progresoMovedAt
      : fechaValida(f.created_at) !== null
        ? f.created_at
        : null
  const diasAvance = diasDesde(refAvance, ahora)
  if (diasAvance === null) {
    senales.push({
      clave: 'sin_avanzar',
      etiqueta: 'Sin avanzar',
      estado: 'sin_datos',
      detalle: 'Sin fecha de alta ni de último avance',
      dias: null,
      gravedad: null,
    })
  } else if (diasAvance >= DIAS_SIN_AVANCE_ALTO) {
    senales.push({
      clave: 'sin_avanzar',
      etiqueta: 'Sin avanzar',
      estado: 'alerta',
      detalle: `${diasAvance} días sin avanzar`,
      dias: diasAvance,
      gravedad: 'alta',
    })
  } else if (diasAvance >= DIAS_SIN_AVANCE_ATENCION) {
    senales.push({
      clave: 'sin_avanzar',
      etiqueta: 'Sin avanzar',
      estado: 'alerta',
      detalle: `${diasAvance} días sin avanzar`,
      dias: diasAvance,
      gravedad: 'media',
    })
  } else {
    senales.push({
      clave: 'sin_avanzar',
      etiqueta: 'Sin avanzar',
      estado: 'ok',
      detalle: `Sin cambios hace ${diasAvance} ${diasAvance === 1 ? 'día' : 'días'}`,
      dias: diasAvance,
      gravedad: null,
    })
  }

  // 2. Sin entrar al hub: última visita real o, si nunca entró, ventana de seguimiento suficiente.
  const diasUltimaVisita = diasDesde(f.hub_last_view_at, ahora)
  if (diasUltimaVisita !== null) {
    if (diasUltimaVisita >= DIAS_SIN_HUB) {
      senales.push({
        clave: 'sin_entrar_hub',
        etiqueta: 'Sin entrar al hub',
        estado: 'alerta',
        detalle:
          diasUltimaVisita === 0
            ? 'Entró al hub hoy'
            : `Última visita al hub hace ${diasUltimaVisita} ${diasUltimaVisita === 1 ? 'día' : 'días'}`,
        dias: diasUltimaVisita,
        gravedad: diasUltimaVisita >= DIAS_SIN_AVANCE_ALTO ? 'alta' : 'media',
      })
    } else {
      senales.push({
        clave: 'sin_entrar_hub',
        etiqueta: 'Sin entrar al hub',
        estado: 'ok',
        detalle:
          diasUltimaVisita === 0
            ? 'Entró al hub hoy'
            : `Última visita al hub hace ${diasUltimaVisita} ${diasUltimaVisita === 1 ? 'día' : 'días'}`,
        dias: diasUltimaVisita,
        gravedad: null,
      })
    }
  } else {
    const diasTracking = diasDesde(f.hub_tracking_since, ahora)
    if (!f.access_url) {
      // La ficha se crea sola con la venta: sin acceso puesto, no entrar no es culpa del alumno.
      senales.push({
        clave: 'sin_entrar_hub',
        etiqueta: 'Sin entrar al hub',
        estado: 'sin_datos',
        detalle: 'Su ficha aún no tiene enlace de acceso',
        dias: null,
        gravedad: null,
      })
    } else if (diasTracking === null) {
      senales.push({
        clave: 'sin_entrar_hub',
        etiqueta: 'Sin entrar al hub',
        estado: 'sin_datos',
        detalle: 'Sin fecha de inicio del seguimiento del hub',
        dias: null,
        gravedad: null,
      })
    } else if (diasTracking >= DIAS_MINIMOS_TRACKING_HUB) {
      senales.push({
        clave: 'sin_entrar_hub',
        etiqueta: 'Sin entrar al hub',
        estado: 'alerta',
        detalle: `Sin ninguna visita al hub en ${diasTracking} días de seguimiento`,
        dias: diasTracking,
        gravedad: diasTracking >= DIAS_SIN_AVANCE_ALTO ? 'alta' : 'media',
      })
    } else {
      senales.push({
        clave: 'sin_entrar_hub',
        etiqueta: 'Sin entrar al hub',
        estado: 'sin_datos',
        detalle: `Aún no hay histórico suficiente del hub (${diasTracking} de ${DIAS_MINIMOS_TRACKING_HUB} días)`,
        dias: diasTracking,
        gravedad: null,
      })
    }
  }

  // 3. Impago: dato real de cuotas vencidas/morosas; si no hay lectura fiable, sin datos.
  if (entrada.impago === null) {
    senales.push({
      clave: 'impago',
      etiqueta: 'Impago',
      estado: 'sin_datos',
      detalle: 'Sin lectura fiable de cuotas',
      gravedad: null,
    })
  } else if (entrada.impago) {
    senales.push({
      clave: 'impago',
      etiqueta: 'Impago',
      estado: 'alerta',
      detalle: 'Tiene cuotas vencidas o en mora',
      gravedad: 'alta',
    })
  } else {
    senales.push({
      clave: 'impago',
      etiqueta: 'Impago',
      estado: 'ok',
      detalle: 'Sin cuotas vencidas en mora',
      gravedad: null,
    })
  }

  // 4. Sin asistir: aún no existe un modelo canónico de asistencia a clases (llega con P3).
  if (!entrada.asistencia) {
    senales.push({
      clave: 'sin_asistir',
      etiqueta: 'Sin asistir',
      estado: 'sin_datos',
      detalle: 'Sin datos de asistencia a clases',
      gravedad: null,
    })
  } else if (entrada.asistencia.total <= 0) {
    senales.push({
      clave: 'sin_asistir',
      etiqueta: 'Sin asistir',
      estado: 'sin_datos',
      detalle: 'Sin clases registradas',
      gravedad: null,
    })
  } else {
    const asistidas = Math.max(0, Math.min(entrada.asistencia.asistidas, entrada.asistencia.total))
    const ratio = asistidas / entrada.asistencia.total
    senales.push({
      clave: 'sin_asistir',
      etiqueta: 'Sin asistir',
      estado: ratio < UMBRAL_BAJA_ASISTENCIA ? 'alerta' : 'ok',
      detalle: `Asistencia ${asistidas}/${entrada.asistencia.total}`,
      gravedad: ratio < UMBRAL_BAJA_ASISTENCIA ? 'media' : null,
    })
  }

  // 5. Sin resultado: el hito manual manda; el avance porcentual del curso aún no está conectado.
  if (completados.has('primer_resultado')) {
    senales.push({
      clave: 'sin_resultado',
      etiqueta: 'Sin resultado',
      estado: 'ok',
      detalle: 'Primer resultado marcado',
      gravedad: null,
    })
  } else {
    senales.push({
      clave: 'sin_resultado',
      etiqueta: 'Sin resultado',
      estado: 'sin_datos',
      detalle: 'Sin avance de curso conectado; marca «Primer resultado» cuando lo tengas',
      gravedad: null,
    })
  }

  const motivos = senales.filter((s) => s.estado === 'alerta')
  const esExito = !!entrada.paso?.is_terminal || completados.has('primer_resultado')
  const estado: EstadoSeguimiento = motivos.length > 0 ? 'en_riesgo' : esExito ? 'exito' : 'al_dia'

  let prioridad: PrioridadSeguimiento = 'baja'
  if (motivos.length > 0) {
    if (motivos.some((m) => m.clave === 'impago')) prioridad = 'urgente'
    else if (motivos.length >= 2 || motivos.some((m) => m.gravedad === 'alta')) prioridad = 'alta'
    else prioridad = 'media'
  }

  return {
    estado,
    prioridad,
    senales,
    motivos,
    hitos,
    hitosCompletados: hitos.filter((h) => h.completado).length,
  }
}

/** Regla principal que da nombre a la tarea de atención (clave estable y corta). */
export function reglaPrincipal(evaluacion: EvaluacionSeguimiento): ClaveSenal | 'riesgo' {
  const prioridad: ClaveSenal[] = ['impago', 'sin_avanzar', 'sin_entrar_hub', 'sin_asistir', 'sin_resultado']
  for (const clave of prioridad) {
    if (evaluacion.motivos.some((m) => m.clave === clave)) return clave
  }
  return 'riesgo'
}

export function fuenteTareaAtencion(formationId: string, regla: string): string {
  return `alumno_atencion:${formationId}:${regla}`.slice(0, 80)
}

export function formacionIdDeFuenteAtencion(source: string | null | undefined): string | null {
  if (!source || !source.startsWith('alumno_atencion:')) return null
  const formationId = source.split(':')[1]
  return formationId && esUuid(formationId) ? formationId : null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function esUuid(valor: unknown): valor is string {
  return typeof valor === 'string' && UUID.test(valor)
}

export type Resultado<T> = { ok: true; data: T } | { ok: false; error: string }
