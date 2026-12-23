// Calidad de clases y profesores (Producto P3).
//
// Módulo puro: lo comparten las rutas de servidor, la pantalla de calidad, el hub público y los
// tests. Regla de honestidad: «un hueco no es un cero». Sin valoraciones, la media es `null` y la
// pantalla dice «sin datos»; la tendencia solo se calcula con muestra en las dos ventanas.

import { esUuid, fechaDiaValida, urlHttpsValida, type Resultado } from './formaciones'

export const TIPOS_SESION = ['directa', 'grabada'] as const
export type TipoSesion = (typeof TIPOS_SESION)[number]

export const ETIQUETAS_SESION: Record<TipoSesion, string> = {
  directa: 'En directo',
  grabada: 'Grabada',
}

export const CHECKS_CALIDAD = [
  { clave: 'audio', etiqueta: 'Audio' },
  { clave: 'imagen', etiqueta: 'Imagen' },
  { clave: 'orden', etiqueta: 'Orden' },
  { clave: 'claridad', etiqueta: 'Claridad' },
  { clave: 'materiales', etiqueta: 'Materiales' },
] as const

export type ClaveCheckCalidad = (typeof CHECKS_CALIDAD)[number]['clave']

/** Una valoración baja es menos de 4 estrellas sobre 5 (mismo umbral que el feedback de formularios). */
export const BAJA_CALIDAD = 4
/** Caída mínima de la media (en puntos sobre 5) para avisar de bajada. */
export const CAIDA_MINIMA = 0.5
/** Muestra mínima en cada ventana de 4 semanas para avisar de caída sin ruido. */
export const MUESTRA_MINIMA_CAIDA = 2

const SEMANA = 7 * 86_400_000

export type SesionValidada = {
  formationId: string
  title: string
  kind: TipoSesion
  module: string | null
  teacher: string | null
  heldAt: string
  url: string | null
}

export type ValoracionValidada = {
  sessionId: string
  classRating: number
  teacherRating: number | null
  comment: string | null
}

export type ChecklistValidada = {
  audio: boolean
  imagen: boolean
  orden: boolean
  claridad: boolean
  materiales: boolean
  notes: string | null
}

function textoOpcional(valor: unknown, max: number): string | null | 'largo' {
  if (valor === undefined || valor === null) return null
  if (typeof valor !== 'string') return 'largo'
  const t = valor
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  if (!t) return null
  if (t.length > max) return 'largo'
  return t
}

function entero1a5(valor: unknown): number | null {
  if (typeof valor !== 'number' || !Number.isInteger(valor)) return null
  return valor >= 1 && valor <= 5 ? valor : null
}

/** Valida una sesión (clase) que llega de la UI/API. */
export function validarSesion(input: unknown): Resultado<SesionValidada> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos de la clase no válidos' }
  const raw = input as Record<string, unknown>
  if (!esUuid(raw.formationId)) return { ok: false, error: 'Elige una formación válida' }
  const title = textoOpcional(raw.title, 160)
  if (!title) return { ok: false, error: 'El título de la clase es obligatorio' }
  if (title === 'largo') return { ok: false, error: 'El título no puede superar 160 caracteres' }
  const kindRaw = raw.kind === undefined || raw.kind === null || raw.kind === '' ? 'directa' : raw.kind
  if (typeof kindRaw !== 'string' || !(TIPOS_SESION as readonly string[]).includes(kindRaw)) {
    return { ok: false, error: 'El tipo de clase debe ser directa o grabada' }
  }
  const modulo = textoOpcional(raw.module, 120)
  if (modulo === 'largo') return { ok: false, error: 'El módulo no puede superar 120 caracteres' }
  const teacher = textoOpcional(raw.teacher, 120)
  if (teacher === 'largo') return { ok: false, error: 'El profesor no puede superar 120 caracteres' }
  const heldAt = fechaDiaValida(raw.heldAt)
  if (!heldAt) return { ok: false, error: 'La fecha de la clase no es válida (AAAA-MM-DD)' }
  let url: string | null = null
  const urlRaw = typeof raw.url === 'string' ? raw.url.trim() : raw.url
  if (urlRaw !== undefined && urlRaw !== null && urlRaw !== '') {
    const u = urlHttpsValida(urlRaw)
    if (!u.ok) return { ok: false, error: 'El enlace debe ser una URL https válida' }
    url = u.url
  }
  return {
    ok: true,
    data: {
      formationId: raw.formationId,
      title,
      kind: kindRaw as TipoSesion,
      module: modulo,
      teacher,
      heldAt,
      url,
    },
  }
}

/** Valida la valoración que envía el alumno desde su hub. */
export function validarValoracion(input: unknown, sesionTieneProfesor: boolean): Resultado<ValoracionValidada> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Valoración no válida' }
  const raw = input as Record<string, unknown>
  if (!esUuid(raw.sessionId)) return { ok: false, error: 'Clase no válida' }
  const classRating = entero1a5(raw.classRating)
  if (classRating === null) return { ok: false, error: 'Puntúa la clase con un número entero del 1 al 5' }
  let teacherRating: number | null = null
  if (raw.teacherRating !== undefined && raw.teacherRating !== null && raw.teacherRating !== '') {
    teacherRating = entero1a5(raw.teacherRating)
    if (teacherRating === null) {
      return { ok: false, error: 'La puntuación del profesor debe ser un número entero del 1 al 5' }
    }
    if (!sesionTieneProfesor) {
      return { ok: false, error: 'Esta clase no tiene profesor asignado' }
    }
  }
  let comment: string | null = null
  if (raw.comment !== undefined && raw.comment !== null) {
    if (typeof raw.comment !== 'string') return { ok: false, error: 'Comentario no válido' }
    const c = raw.comment.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
    if (c.length > 1000) return { ok: false, error: 'El comentario no puede superar 1000 caracteres' }
    comment = c || null
  }
  return { ok: true, data: { sessionId: raw.sessionId, classRating, teacherRating, comment } }
}

/** Valida la checklist de calidad del equipo (los cinco puntos son obligatorios). */
export function validarChecklist(input: unknown): Resultado<ChecklistValidada> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Checklist no válida' }
  const raw = input as Record<string, unknown>
  const salida: Partial<ChecklistValidada> = {}
  for (const { clave } of CHECKS_CALIDAD) {
    if (typeof raw[clave] !== 'boolean') {
      return { ok: false, error: 'Marca los cinco puntos de la checklist' }
    }
    salida[clave] = raw[clave] as boolean
  }
  const notes = textoOpcional(raw.notes, 1000)
  if (notes === 'largo') return { ok: false, error: 'Las notas no pueden superar 1000 caracteres' }
  return {
    ok: true,
    data: {
      audio: salida.audio as boolean,
      imagen: salida.imagen as boolean,
      orden: salida.orden as boolean,
      claridad: salida.claridad as boolean,
      materiales: salida.materiales as boolean,
      notes,
    },
  }
}

// ── Resumen de calidad ──────────────────────────────────────────────────────────────────────────

export type SesionCalidad = {
  id: string
  formation_id: string
  program_name: string
  title: string
  kind: TipoSesion
  module: string | null
  teacher: string | null
  held_at: string
  url: string | null
}

export type ValoracionCalidad = {
  session_id: string
  formation_id: string
  class_rating: number
  teacher_rating: number | null
  comment: string | null
  created_at: string
}

export type ChecklistCalidad = {
  session_id: string
  audio: boolean
  imagen: boolean
  orden: boolean
  claridad: boolean
  materiales: boolean
  notes: string | null
  reviewed_at: string
}

export type AlertaCalidad = {
  tipo: 'clase_baja' | 'clase_caida' | 'profesor_bajo' | 'profesor_caida' | 'checklist'
  titulo: string
  detalle: string
}

export type ChecklistResumen = {
  porcentaje: number
  fallos: { clave: ClaveCheckCalidad; etiqueta: string }[]
  notes: string | null
  reviewed_at: string
}

export type ClaseCalidadResumen = SesionCalidad & {
  respuestas: number
  media_clase: number | null
  media_profesor: number | null
  muestras_profesor: number
  checklist: ChecklistResumen | null
  alertas: AlertaCalidad[]
  comentarios: { rating: number; comment: string; created_at: string }[]
}

export type GrupoCalidad = {
  nombre: string
  respuestas: number
  media: number | null
  tendencia: number | null
  alerta: 'baja' | 'caida' | null
  detalle: string
}

export type ResumenCalidad = {
  sesiones: number
  valoraciones: number
  con_checklist: number
  media_clases: number | null
  media_profesores: number | null
  clases: ClaseCalidadResumen[]
  profesores: GrupoCalidad[]
  formaciones: GrupoCalidad[]
  alertas: AlertaCalidad[]
}

export function porcentajeChecklist(
  c: Pick<ChecklistCalidad, 'audio' | 'imagen' | 'orden' | 'claridad' | 'materiales'>
) {
  const total = CHECKS_CALIDAD.length
  const bien = CHECKS_CALIDAD.filter(({ clave }) => c[clave]).length
  return Math.round((bien / total) * 100)
}

export function fallosChecklist(c: Pick<ChecklistCalidad, 'audio' | 'imagen' | 'orden' | 'claridad' | 'materiales'>) {
  return CHECKS_CALIDAD.filter(({ clave }) => !c[clave]).map(({ clave, etiqueta }) => ({ clave, etiqueta }))
}

const media = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

type ValorConFecha = { valor: number; fecha: string }

function tendencia4Semanas(
  vals: ValorConFecha[],
  ahora: number
): { tendencia: number | null; recientes: number; previas: number } {
  const recientes = vals.filter((v) => ahora - Date.parse(v.fecha) < 4 * SEMANA).map((v) => v.valor)
  const previas = vals
    .filter((v) => {
      const edad = ahora - Date.parse(v.fecha)
      return edad >= 4 * SEMANA && edad < 8 * SEMANA
    })
    .map((v) => v.valor)
  const a = media(recientes)
  const b = media(previas)
  return {
    tendencia: a !== null && b !== null ? a - b : null,
    recientes: recientes.length,
    previas: previas.length,
  }
}

function evaluarGrupo(nombre: string, vals: ValorConFecha[], ahora: number): GrupoCalidad {
  const valores = vals.map((v) => v.valor)
  const m = media(valores)
  const { tendencia, recientes, previas } = tendencia4Semanas(vals, ahora)
  let alerta: 'baja' | 'caida' | null = null
  let detalle = ''
  if (m !== null && m < BAJA_CALIDAD) {
    alerta = 'baja'
    detalle = `Media ${m.toFixed(2)}/5 en ${valores.length} ${valores.length === 1 ? 'valoración' : 'valoraciones'} (por debajo de ${BAJA_CALIDAD})`
  } else if (
    tendencia !== null &&
    tendencia <= -CAIDA_MINIMA &&
    recientes >= MUESTRA_MINIMA_CAIDA &&
    previas >= MUESTRA_MINIMA_CAIDA
  ) {
    alerta = 'caida'
    detalle = `Bajó ${Math.abs(tendencia).toFixed(2)} puntos frente a las 4 semanas anteriores (${recientes} valoraciones recientes)`
  }
  return {
    nombre,
    respuestas: valores.length,
    media: m,
    tendencia,
    alerta,
    detalle,
  }
}

/**
 * Resumen de calidad de clases, profesores y formaciones. Las medias se calculan SOLO con las
 * valoraciones reales de cada concepto (la nota de clase no se mezcla con la de profesor). Si no
 * hay valoraciones, la media es `null` y las listas quedan vacías para que la pantalla muestre
 * «sin datos», nunca un cero.
 */
export function resumenCalidad(
  sesiones: readonly SesionCalidad[],
  valoraciones: readonly ValoracionCalidad[],
  checklists: readonly ChecklistCalidad[],
  ahora: number = Date.now()
): ResumenCalidad {
  const valoracionesPorSesion = new Map<string, ValoracionCalidad[]>()
  for (const v of valoraciones) {
    const lista = valoracionesPorSesion.get(v.session_id) ?? []
    lista.push(v)
    valoracionesPorSesion.set(v.session_id, lista)
  }
  const checklistPorSesion = new Map(checklists.map((c) => [c.session_id, c]))
  const alertas: AlertaCalidad[] = []

  const clases: ClaseCalidadResumen[] = sesiones
    .map((s) => {
      const vs = valoracionesPorSesion.get(s.id) ?? []
      const ratingsClase = vs
        .filter((v) => typeof v.class_rating === 'number')
        .map((v) => ({ valor: v.class_rating, fecha: v.created_at }))
      const ratingsProfesor = vs
        .filter((v) => typeof v.teacher_rating === 'number')
        .map((v) => ({ valor: v.teacher_rating as number, fecha: v.created_at }))
      const mediaClase = media(ratingsClase.map((r) => r.valor))
      const mediaProfesor = media(ratingsProfesor.map((r) => r.valor))
      const ck = checklistPorSesion.get(s.id)
      const checklist: ChecklistResumen | null = ck
        ? {
            porcentaje: porcentajeChecklist(ck),
            fallos: fallosChecklist(ck),
            notes: ck.notes,
            reviewed_at: ck.reviewed_at,
          }
        : null
      const propias: AlertaCalidad[] = []
      if (mediaClase !== null && mediaClase < BAJA_CALIDAD) {
        propias.push({
          tipo: 'clase_baja',
          titulo: `Clase con media baja: ${s.title}`,
          detalle: `Media ${mediaClase.toFixed(2)}/5 en ${ratingsClase.length} ${ratingsClase.length === 1 ? 'valoración' : 'valoraciones'} (por debajo de ${BAJA_CALIDAD})`,
        })
      }
      if (ratingsClase.length > 0) {
        const { tendencia, recientes, previas } = tendencia4Semanas(ratingsClase, ahora)
        if (
          mediaClase !== null &&
          mediaClase >= BAJA_CALIDAD &&
          tendencia !== null &&
          tendencia <= -CAIDA_MINIMA &&
          recientes >= MUESTRA_MINIMA_CAIDA &&
          previas >= MUESTRA_MINIMA_CAIDA
        ) {
          propias.push({
            tipo: 'clase_caida',
            titulo: `Clase a la baja: ${s.title}`,
            detalle: `Bajó ${Math.abs(tendencia).toFixed(2)} puntos frente a las 4 semanas anteriores`,
          })
        }
      }
      if (checklist && checklist.fallos.length > 0) {
        propias.push({
          tipo: 'checklist',
          titulo: `Checklist con fallos: ${s.title}`,
          detalle: `Sin cumplir: ${checklist.fallos.map((f) => f.etiqueta).join(', ')}`,
        })
      }
      alertas.push(...propias)
      return {
        ...s,
        respuestas: ratingsClase.length,
        media_clase: mediaClase,
        media_profesor: mediaProfesor,
        muestras_profesor: ratingsProfesor.length,
        checklist,
        alertas: propias,
        comentarios: vs
          .filter((v) => v.comment && v.comment.trim())
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 8)
          .map((v) => ({ rating: v.class_rating, comment: v.comment as string, created_at: v.created_at })),
      }
    })
    .sort(
      (a, b) => b.held_at.localeCompare(a.held_at) || a.title.localeCompare(b.title, 'es') || a.id.localeCompare(b.id)
    )

  // Profesores: SOLO la nota del profesor (no la de la clase), agrupada por nombre del profesor.
  const porProfesor = new Map<string, ValorConFecha[]>()
  const porFormacion = new Map<string, ValorConFecha[]>()
  const sesionPorId = new Map(sesiones.map((s) => [s.id, s]))
  for (const v of valoraciones) {
    const s = sesionPorId.get(v.session_id)
    if (!s) continue
    if (s.teacher && typeof v.teacher_rating === 'number') {
      const lista = porProfesor.get(s.teacher) ?? []
      lista.push({ valor: v.teacher_rating, fecha: v.created_at })
      porProfesor.set(s.teacher, lista)
    }
    if (typeof v.class_rating === 'number') {
      const nombre = s.program_name || 'Sin formación'
      const lista = porFormacion.get(nombre) ?? []
      lista.push({ valor: v.class_rating, fecha: v.created_at })
      porFormacion.set(nombre, lista)
    }
  }

  const profesores = [...porProfesor.entries()]
    .map(([nombre, vals]) => evaluarGrupo(nombre, vals, ahora))
    .sort((a, b) => b.respuestas - a.respuestas || a.nombre.localeCompare(b.nombre, 'es'))
  for (const p of profesores) {
    if (p.alerta === 'baja') {
      alertas.push({ tipo: 'profesor_bajo', titulo: `Profesor con media baja: ${p.nombre}`, detalle: p.detalle })
    } else if (p.alerta === 'caida') {
      alertas.push({ tipo: 'profesor_caida', titulo: `Profesor a la baja: ${p.nombre}`, detalle: p.detalle })
    }
  }

  const formaciones = [...porFormacion.entries()]
    .map(([nombre, vals]) => evaluarGrupo(nombre, vals, ahora))
    .sort((a, b) => b.respuestas - a.respuestas || a.nombre.localeCompare(b.nombre, 'es'))

  const todasClases = valoraciones.map((v) => v.class_rating).filter((n) => typeof n === 'number')
  const todasProfesores = valoraciones.map((v) => v.teacher_rating).filter((n): n is number => typeof n === 'number')

  return {
    sesiones: sesiones.length,
    valoraciones: todasClases.length,
    con_checklist: checklists.length,
    media_clases: media(todasClases),
    media_profesores: media(todasProfesores),
    clases,
    profesores,
    formaciones,
    alertas,
  }
}
