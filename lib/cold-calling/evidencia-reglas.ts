// Reglas puras de las capturas de llamada (CC-2). Las comparten cliente, servidor y pruebas.
import { ErrorColdCalling } from './policy'

export const BUCKET_EVIDENCIAS = 'capturas-llamadas'
export const MAX_BYTES_EVIDENCIA = 8 * 1024 * 1024

export const MIME_EVIDENCIAS = ['image/png', 'image/jpeg', 'image/webp', 'image/heic'] as const
export type MimeEvidencia = (typeof MIME_EVIDENCIAS)[number]

export type EstadoEvidencia = 'pendiente' | 'subida' | 'aprobada' | 'rechazada'

export type EvidenciaLead = {
  id: string
  assignmentId: string
  callerId: string
  fileName: string
  mimeType: string
  sizeBytes: number
  status: EstadoEvidencia
  createdAt: string
  reviewedAt: string | null
}

export const ESTADO_EVIDENCIA_LABEL: Record<EstadoEvidencia, string> = {
  pendiente: 'Subiendo',
  subida: 'Por revisar',
  aprobada: 'Aprobada',
  rechazada: 'Rechazada',
}

export function normalizarMime(v: unknown): MimeEvidencia | null {
  if (typeof v !== 'string') return null
  const m = v.trim().toLowerCase()
  return (MIME_EVIDENCIAS as readonly string[]).includes(m) ? (m as MimeEvidencia) : null
}

export function extensionDeMime(mime: MimeEvidencia): string {
  switch (mime) {
    case 'image/png':
      return 'png'
    case 'image/jpeg':
      return 'jpg'
    case 'image/webp':
      return 'webp'
    case 'image/heic':
      return 'heic'
  }
}

/** Nombre visible del archivo: sin rutas ni caracteres de control, con tope de longitud. */
export function nombreArchivoLimpio(v: unknown): string {
  const base = typeof v === 'string' ? (v.replace(/\\/g, '/').split('/').pop() ?? '') : ''
  const limpio = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .trim()
    .slice(0, 180)
  return limpio || 'captura'
}

export function esEstadoEvidencia(v: unknown): v is EstadoEvidencia {
  return v === 'pendiente' || v === 'subida' || v === 'aprobada' || v === 'rechazada'
}

export function validarEvidenciaEntrada(e: { mimeType: unknown; sizeBytes: unknown }): {
  mimeType: MimeEvidencia
  sizeBytes: number
} {
  const mimeType = normalizarMime(e.mimeType)
  if (!mimeType) throw new ErrorColdCalling('Formato de captura no admitido: usa PNG, JPG, WEBP o HEIC')
  const sizeBytes = typeof e.sizeBytes === 'number' ? e.sizeBytes : Number(e.sizeBytes)
  if (!Number.isFinite(sizeBytes) || !Number.isInteger(sizeBytes) || sizeBytes <= 0) {
    throw new ErrorColdCalling('La captura está vacía')
  }
  if (sizeBytes > MAX_BYTES_EVIDENCIA) {
    throw new ErrorColdCalling('La captura pesa más de 8 MB: reduce la imagen e inténtalo de nuevo')
  }
  return { mimeType, sizeBytes }
}

/**
 * Ruta idempotente dentro del bucket privado. La extensión sale del MIME validado, nunca del
 * nombre del archivo que manda el navegador.
 */
export function rutaEvidencia(tenantId: string, assignmentId: string, evidenceId: string, mime: MimeEvidencia): string {
  return `${tenantId}/${assignmentId}/${evidenceId}.${extensionDeMime(mime)}`
}
