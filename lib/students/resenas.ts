// Reseñas, vídeos testimoniales y referidos del alumno (Producto P5).
//
// Módulo puro: lo usan las rutas de servidor, la pantalla de gestión, el hub público y los tests.
// Reglas de honestidad: sin permiso de uso no se publica en landing; una reseña y un vídeo
// testimonio son cosas separadas y no se mezclan; sin valoraciones la media es `null`, no cero.

import { esUuid, fechaDiaValida, urlHttpsValida, type Resultado } from './formaciones'

export const MOMENTOS_RECOMPENSA = ['registro', 'activo', 'pagado'] as const
export type MomentoRecompensa = (typeof MOMENTOS_RECOMPENSA)[number]

export const ETIQUETAS_MOMENTO_RECOMPENSA: Record<MomentoRecompensa, string> = {
  registro: 'Al registrarse el referido',
  activo: 'Cuando el referido tiene venta',
  pagado: 'Cuando la recompensa se entrega',
}

export const ESTADOS_RESENA = ['solicitada', 'recibida', 'aprobada', 'rechazada'] as const
export type EstadoResena = (typeof ESTADOS_RESENA)[number]

export const ETIQUETAS_ESTADO_RESENA: Record<EstadoResena, string> = {
  solicitada: 'Solicitada',
  recibida: 'Recibida',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada',
}

export const ESTADOS_VIDEO = ['recibido', 'aprobado', 'rechazado'] as const
export type EstadoVideo = (typeof ESTADOS_VIDEO)[number]

export const ETIQUETAS_ESTADO_VIDEO: Record<EstadoVideo, string> = {
  recibido: 'Recibido',
  aprobado: 'Aprobado',
  rechazado: 'Rechazado',
}

export const ESTADOS_REFERIDO = ['registrado', 'activo', 'pagado'] as const
export type EstadoReferido = (typeof ESTADOS_REFERIDO)[number]

export const ETIQUETAS_ESTADO_REFERIDO: Record<EstadoReferido, string> = {
  registrado: 'Registrado',
  activo: 'Activo',
  pagado: 'Pagado',
}

export type ConfigReferidos = {
  activa: boolean
  enlace_base: string | null
  recompensa_momento: MomentoRecompensa
  recompensa_descripcion: string | null
}

export function configReferidosPorDefecto(): ConfigReferidos {
  return {
    activa: true,
    enlace_base: null,
    recompensa_momento: 'activo',
    recompensa_descripcion: null,
  }
}

function textoOpcional(valor: unknown, max: number): string | null | undefined {
  if (valor === undefined || valor === null) return null
  if (typeof valor !== 'string') return undefined
  const limpio = valor.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
  if (!limpio) return null
  if (limpio.length > max) return undefined
  return limpio
}

/** Normaliza y valida la configuración de referidos de la subcuenta. */
export function normalizarConfigReferidos(input: unknown): Resultado<ConfigReferidos> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Configuración no válida' }
  const raw = input as Record<string, unknown>
  const base = configReferidosPorDefecto()

  let activa = base.activa
  if (raw.activa !== undefined) {
    if (typeof raw.activa !== 'boolean') return { ok: false, error: 'El interruptor de referidos no es válido' }
    activa = raw.activa
  }

  let enlace_base: string | null = null
  if (raw.enlace_base !== undefined && raw.enlace_base !== null && raw.enlace_base !== '') {
    const url = urlHttpsValida(raw.enlace_base)
    if (!url.ok) return { ok: false, error: 'La URL base debe empezar por https:// y ser válida' }
    enlace_base = url.url
  }

  let recompensa_momento: MomentoRecompensa = base.recompensa_momento
  if (raw.recompensa_momento !== undefined) {
    if (
      typeof raw.recompensa_momento !== 'string' ||
      !(MOMENTOS_RECOMPENSA as readonly string[]).includes(raw.recompensa_momento)
    ) {
      return { ok: false, error: 'El momento de la recompensa no es válido' }
    }
    recompensa_momento = raw.recompensa_momento as MomentoRecompensa
  }

  let recompensa_descripcion: string | null = null
  if (raw.recompensa_descripcion !== undefined && raw.recompensa_descripcion !== null) {
    const d = textoOpcional(raw.recompensa_descripcion, 300)
    if (d === undefined) return { ok: false, error: 'La recompensa no puede superar 300 caracteres' }
    recompensa_descripcion = d
  }

  return { ok: true, data: { activa, enlace_base, recompensa_momento, recompensa_descripcion } }
}

export type ResenaValidada = {
  rating: number
  title: string | null
  body: string
  usePermission: boolean
  publishLanding: boolean
}

/** Valida la reseña escrita que envía el alumno desde su hub. */
export function validarResena(input: unknown): Resultado<ResenaValidada> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos de la reseña no válidos' }
  const raw = input as Record<string, unknown>
  if (typeof raw.rating !== 'number' || !Number.isInteger(raw.rating) || raw.rating < 1 || raw.rating > 5) {
    return { ok: false, error: 'La nota debe ser un entero entre 1 y 5' }
  }
  let title: string | null = null
  if (raw.title !== undefined && raw.title !== null) {
    if (typeof raw.title !== 'string') return { ok: false, error: 'El título no es válido' }
    const t = raw.title
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .trim()
      .replace(/\s+/g, ' ')
    if (t.length > 120) return { ok: false, error: 'El título no puede superar 120 caracteres' }
    title = t || null
  }
  if (typeof raw.body !== 'string') return { ok: false, error: 'Escribe tu reseña' }
  const body = raw.body.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim()
  if (body.length < 10) return { ok: false, error: 'La reseña debe tener al menos 10 caracteres' }
  if (body.length > 1500) return { ok: false, error: 'La reseña no puede superar 1500 caracteres' }
  let usePermission = false
  if (raw.usePermission !== undefined) {
    if (typeof raw.usePermission !== 'boolean') return { ok: false, error: 'El permiso de uso no es válido' }
    usePermission = raw.usePermission
  }
  let publishLanding = false
  if (raw.publishLanding !== undefined) {
    if (typeof raw.publishLanding !== 'boolean') {
      return { ok: false, error: 'La opción de publicación no es válida' }
    }
    publishLanding = raw.publishLanding
  }
  if (publishLanding && !usePermission) {
    return { ok: false, error: 'Para publicar en la landing primero da permiso de uso' }
  }
  return { ok: true, data: { rating: raw.rating, title, body, usePermission, publishLanding } }
}

export type VideoValidado = {
  videoUrl: string
  usePermission: boolean
  publishLanding: boolean
}

/** Valida el vídeo testimonio (enlace https) y sus permisos. */
export function validarVideoTestimonio(input: unknown): Resultado<VideoValidado> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos del vídeo no válidos' }
  const raw = input as Record<string, unknown>
  const url = urlHttpsValida(raw.videoUrl)
  if (!url.ok) return { ok: false, error: 'El vídeo debe ser un enlace https válido' }
  if (raw.usePermission !== true) {
    return { ok: false, error: 'Marca el permiso de uso para enviar tu vídeo' }
  }
  let publishLanding = false
  if (raw.publishLanding !== undefined) {
    if (typeof raw.publishLanding !== 'boolean') {
      return { ok: false, error: 'La opción de publicación no es válida' }
    }
    publishLanding = raw.publishLanding
  }
  return { ok: true, data: { videoUrl: url.url, usePermission: true, publishLanding } }
}

/** Códigos de alumno: `AL` + 6 caracteres hexadecimales en mayúsculas (8 en total). */
export function codigoReferidoValido(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const code = valor.trim().toUpperCase()
  return /^AL[A-F0-9]{6}$/.test(code) ? code : null
}

/** Enlace de referido con `ref` y `utm_content` (misma convención que los enlaces de colaborador). */
export function enlaceReferido(base: string | null, code: string): string | null {
  const normalizado = codigoReferidoValido(code)
  if (!normalizado) return null
  if (!base) return null
  try {
    const url = new URL(base)
    url.searchParams.set('utm_content', normalizado)
    url.searchParams.set('ref', normalizado)
    return url.toString()
  } catch {
    const sep = base.includes('?') ? '&' : '?'
    return `${base}${sep}utm_content=${encodeURIComponent(normalizado)}&ref=${encodeURIComponent(normalizado)}`
  }
}

/** Valida la solicitud manual de reseña desde el panel. */
export function validarSolicitudResena(input: unknown): Resultado<{ formationId: string }> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos no válidos' }
  const raw = input as Record<string, unknown>
  if (!esUuid(raw.formationId)) return { ok: false, error: 'Elige un cliente válido' }
  return { ok: true, data: { formationId: raw.formationId } }
}

function validarModeracionBase<T extends string>(
  input: unknown,
  estados: { aprobado: T; rechazado: T }
): Resultado<{ status: T; publishLanding: boolean | null }> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos no válidos' }
  const raw = input as Record<string, unknown>
  if (raw.status !== estados.aprobado && raw.status !== estados.rechazado) {
    return { ok: false, error: 'Indica si se aprueba o se rechaza' }
  }
  let publishLanding: boolean | null = null
  if (raw.publishLanding !== undefined) {
    if (typeof raw.publishLanding !== 'boolean') {
      return { ok: false, error: 'La opción de publicación no es válida' }
    }
    publishLanding = raw.publishLanding
  }
  if (raw.status === estados.rechazado && publishLanding === true) {
    return { ok: false, error: 'No se puede publicar algo rechazado' }
  }
  return { ok: true, data: { status: raw.status as T, publishLanding } }
}

/** Valida la moderación de una reseña escrita (`aprobada` / `rechazada`). */
export function validarModeracion(
  input: unknown
): Resultado<{ status: 'aprobada' | 'rechazada'; publishLanding: boolean | null }> {
  return validarModeracionBase<'aprobada' | 'rechazada'>(input, { aprobado: 'aprobada', rechazado: 'rechazada' })
}

/** Valida la moderación de un vídeo testimonio (`aprobado` / `rechazado`, como su CHECK). */
export function validarModeracionVideo(
  input: unknown
): Resultado<{ status: 'aprobado' | 'rechazado'; publishLanding: boolean | null }> {
  return validarModeracionBase<'aprobado' | 'rechazado'>(input, { aprobado: 'aprobado', rechazado: 'rechazado' })
}

/** Valida la marca manual de recompensa entregada (pagado) o su reversión. */
export function validarRecompensaReferido(input: unknown): Resultado<{ pagado: boolean }> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'Datos no válidos' }
  const raw = input as Record<string, unknown>
  if (typeof raw.pagado !== 'boolean') return { ok: false, error: 'Indica si la recompensa está pagada' }
  return { ok: true, data: { pagado: raw.pagado } }
}

/** Resumen honesto de reseñas: media `null` si no hay ninguna valoración. */
export function resumenResenas(resenas: readonly { status: string; rating: number | null }[]): {
  total: number
  recibidas: number
  aprobadas: number
  rechazadas: number
  pendientes: number
  media: number | null
} {
  let recibidas = 0
  let aprobadas = 0
  let rechazadas = 0
  let pendientes = 0
  let suma = 0
  let conNota = 0
  for (const r of resenas) {
    if (r.status === 'solicitada') {
      pendientes += 1
      continue
    }
    recibidas += 1
    if (r.status === 'aprobada') aprobadas += 1
    if (r.status === 'rechazada') rechazadas += 1
    if (typeof r.rating === 'number' && r.rating >= 1 && r.rating <= 5) {
      suma += r.rating
      conNota += 1
    }
  }
  return {
    total: resenas.length,
    recibidas,
    aprobadas,
    rechazadas,
    pendientes,
    media: conNota > 0 ? Math.round((suma / conNota) * 100) / 100 : null,
  }
}

/** Fecha civil legible (helpers UTC); «—» si no es válida. */
export function fechaCorta(fecha: string | null | undefined): string {
  if (!fecha) return '—'
  const dia = fecha.slice(0, 10)
  if (!fechaDiaValida(dia)) return '—'
  const d = new Date(`${dia}T00:00:00Z`)
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    d
  )
}

export type TocaResena = {
  clave:
    | 'pedir'
    | 'esperando'
    | 'hablar'
    | 'revisar'
    | 'revisar_video'
    | 'publicar'
    | 'publicada'
    | 'sin_permiso'
    | 'rechazada'
  texto: string
}

type ResenaMinima = { status: string; rating: number | null; use_permission: boolean; publish_landing: boolean }

/** Publicada de verdad: aprobada, con permiso y marcada para la página. */
export const enTuPagina = (r: ResenaMinima | null | undefined): boolean =>
  !!r && r.status === 'aprobada' && r.use_permission && r.publish_landing

/** Lo siguiente que hay que hacer con un alumno. Una nota baja pide hablar con la persona antes que aprobar nada. */
export function queTocaResena(
  nombre: string,
  resena: ResenaMinima | null | undefined,
  videoPorRevisar = false
): TocaResena {
  if (resena?.status === 'recibida') {
    return resena.rating !== null && resena.rating <= 3
      ? { clave: 'hablar', texto: `Hablar con ${nombre.trim().split(/\s+/)[0] || 'el cliente'}` }
      : { clave: 'revisar', texto: 'Revisar reseña' }
  }
  if (videoPorRevisar) return { clave: 'revisar_video', texto: 'Revisar vídeo' }
  if (!resena) return { clave: 'pedir', texto: 'Pedir reseña' }
  if (resena.status === 'solicitada') return { clave: 'esperando', texto: 'Esperando' }
  if (resena.status === 'rechazada') return { clave: 'rechazada', texto: 'Rechazada' }
  if (enTuPagina(resena)) return { clave: 'publicada', texto: 'En tu página' }
  if (!resena.use_permission) return { clave: 'sin_permiso', texto: 'Aprobada · sin permiso' }
  return { clave: 'publicar', texto: 'Publicar' }
}
