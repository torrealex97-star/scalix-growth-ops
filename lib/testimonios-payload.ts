// Validación compartida del payload de testimonios (crear y editar), para que POST y
// PATCH acepten exactamente los mismos campos con las mismas reglas.

import { youtubeId, type TestimonioPatch } from './testimonios-shared'

const TEXT_FIELDS = ['avatar', 'sector', 'hook', 'puntoA', 'puntoB', 'vehiculo', 'cifra'] as const
const BOOL_FIELDS = ['hasRevenue', 'consent', 'active'] as const

export function parseTestimonioBody(input: unknown): { patch: TestimonioPatch } | { error: string } {
  // El cuerpo llega de una petición HTTP: se trata como dato desconocido y cada campo se valida
  // por tipo antes de entrar al patch (antes era `any` y se daba por hecho su forma).
  const body: Record<string, unknown> =
    input && typeof input === 'object' && !Array.isArray(input) ? (input as Record<string, unknown>) : {}
  const patch: TestimonioPatch = {}

  if (typeof body?.youtubeUrl === 'string') {
    const url = body.youtubeUrl.trim()
    if (url && !youtubeId(url)) return { error: 'Ese enlace no parece un vídeo de YouTube válido' }
    patch.youtubeUrl = url || null
  }
  if (typeof body?.photoUrl === 'string') patch.photoUrl = body.photoUrl.trim() || null

  // El nombre no puede vaciarse; el resto de textos sí pueden volver a null.
  if (typeof body?.name === 'string' && body.name.trim()) patch.name = body.name.trim()
  // La clave es una unión de literales: se escribe por un mapa del mismo tipo para no relajar el
  // tipo del patch con un `any`.
  const textos = patch as Record<(typeof TEXT_FIELDS)[number], string | null>
  for (const k of TEXT_FIELDS) {
    const v = body[k]
    if (typeof v === 'string') textos[k] = v.trim() || null
  }
  const booleanos = patch as Record<(typeof BOOL_FIELDS)[number], boolean>
  for (const k of BOOL_FIELDS) {
    const v = body[k]
    if (typeof v === 'boolean') booleanos[k] = v
  }
  if (body?.kind === 'alumno' || body?.kind === 'cliente') patch.kind = body.kind
  if (typeof body?.sortOrder === 'number' && Number.isFinite(body.sortOrder)) {
    patch.sortOrder = Math.round(body.sortOrder)
  }

  return { patch }
}
