import { ghlHeaders } from './conversaciones'

// ETIQUETAS EN GHL: la forma de que la app AVISE a GoHighLevel de algo que solo la app sabe (una cuota vencida sin
// cobrar, una venta sin pago…). La app pone una etiqueta en la ficha del contacto y los workflows de GHL, que ya envían
// WhatsApp, SMS y email, reaccionan con el disparador «Etiqueta añadida». Sin IDs de workflow que configurar.
//
// A GHL solo viaja la ETIQUETA, nunca importes ni datos del cobro. El token necesita el permiso de escritura de
// contactos (contacts.write); si no lo tiene, el error lo dice.
//
// Convención para el workflow de GHL: que su ÚLTIMO paso sea «Quitar etiqueta» con la misma etiqueta. GHL solo dispara al
// AÑADIR una etiqueta que no estaba: si se queda puesta, el siguiente aviso del mismo tipo no volvería a disparar nada.

const BASE = 'https://services.leadconnectorhq.com'

export class GhlEtiquetasError extends Error {
  readonly status: number
  constructor(mensaje: string, status: number) {
    super(mensaje)
    this.name = 'GhlEtiquetasError'
    this.status = status
  }
}

/** Etiqueta que la app pone por cada tipo de hallazgo de la auditoría de integridad. Fijas: las lee un workflow. */
export const ETIQUETA_POR_HALLAZGO = {
  cuota_vencida_sin_cobrar: 'app-cuota-vencida',
  venta_sin_pago: 'app-venta-sin-pago',
  suscripcion_termina_antes: 'app-suscripcion-termina-antes',
} as const

export type HallazgoConEtiqueta = keyof typeof ETIQUETA_POR_HALLAZGO

export const etiquetaDeHallazgo = (tipo: string): string | null =>
  (ETIQUETA_POR_HALLAZGO as Record<string, string>)[tipo] ?? null

const ETIQUETA_VALIDA = /^[a-z0-9][a-z0-9\-_ ]{0,60}$/

function mensajeDeHttp(status: number, accion: string): string {
  if (status === 401 || status === 403)
    return `El token de GHL no tiene permiso para ${accion}. Añade el permiso de escritura de contactos (contacts.write) al token.`
  if (status === 404) return `GHL no encuentra el contacto al ${accion}: puede que lo hayan borrado en GHL.`
  if (status === 429) return `GHL ha limitado las peticiones al ${accion}: se reintenta en la siguiente pasada.`
  return `GHL respondió ${status} al ${accion}.`
}

async function llamar(
  metodo: 'POST' | 'DELETE',
  p: { token: string; contactId: string; tags: readonly string[]; fetchImpl?: typeof fetch },
  accion: string
): Promise<void> {
  const tags = [...new Set(p.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))]
  if (!p.contactId.trim()) throw new GhlEtiquetasError('El contacto no tiene ficha en GHL', 400)
  if (tags.length === 0) throw new GhlEtiquetasError('No hay etiquetas que aplicar', 400)
  if (tags.some((t) => !ETIQUETA_VALIDA.test(t))) throw new GhlEtiquetasError('Etiqueta no válida', 400)
  const f = p.fetchImpl ?? fetch
  const res = await f(`${BASE}/contacts/${encodeURIComponent(p.contactId)}/tags`, {
    method: metodo,
    headers: ghlHeaders(p.token),
    body: JSON.stringify({ tags }),
    signal: AbortSignal.timeout(15_000),
  })
  if (!res.ok) throw new GhlEtiquetasError(mensajeDeHttp(res.status, accion), res.status)
}

/** Añade etiquetas a un contacto de GHL. Idempotente: añadir una que ya está no la duplica ni la vuelve a disparar. */
export const anadirEtiquetasGhl = (p: Parameters<typeof llamar>[1]) => llamar('POST', p, 'poner la etiqueta en GHL')

/** Quita etiquetas de un contacto de GHL (para poder volver a disparar el workflow en el siguiente aviso). */
export const quitarEtiquetasGhl = (p: Parameters<typeof llamar>[1]) => llamar('DELETE', p, 'quitar la etiqueta en GHL')
