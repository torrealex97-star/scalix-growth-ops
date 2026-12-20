import crypto from 'node:crypto'

// IDENTIDAD DEL CONTACTO (puro): normalización y hash de los datos personales que las plataformas aceptan como
// claves de emparejamiento. Cada plataforma pide ligeras variantes; aquí están todas juntas y probadas. Nunca se
// envía un dato personal sin hashear y nunca se adivina uno: si no se puede normalizar con seguridad, es null.

export const sha256 = (v: string): string => crypto.createHash('sha256').update(v, 'utf8').digest('hex')

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Minúsculas y sin espacios. null si no parece un correo. */
export function normalizarEmail(v: string | null | undefined): string | null {
  const e = (v ?? '').trim().toLowerCase()
  return EMAIL.test(e) ? e : null
}

/** Google Ads, además, quita los puntos de la parte local en gmail.com y googlemail.com. */
export function normalizarEmailGoogle(v: string | null | undefined): string | null {
  const e = normalizarEmail(v)
  if (!e) return null
  const [local, dominio] = e.split('@')
  return dominio === 'gmail.com' || dominio === 'googlemail.com' ? `${local.replace(/\./g, '')}@${dominio}` : e
}

/**
 * Teléfono en formato E.164 (+34600111222). Acepta «+», «00» o un móvil/fijo español de 9 dígitos. Cualquier otro
 * número sin prefijo de país es ambiguo y devuelve null: es mejor no enviarlo que enviar uno equivocado.
 */
export function normalizarTelefonoE164(
  v: string | null | undefined,
  paisPorDefecto: 'ES' | null = 'ES'
): string | null {
  let s = (v ?? '').trim()
  if (!s) return null
  const tienePlus = s.startsWith('+')
  s = s.replace(/[^\d]/g, '')
  if (!s) return null
  if (tienePlus) return s.length >= 8 && s.length <= 15 ? `+${s}` : null
  if (s.startsWith('00')) {
    s = s.slice(2)
    return s.length >= 8 && s.length <= 15 ? `+${s}` : null
  }
  if (paisPorDefecto === 'ES' && /^[6789]\d{8}$/.test(s)) return `+34${s}`
  return null
}

export const hashEmailEstandar = (v: string | null | undefined): string | null => {
  const e = normalizarEmail(v)
  return e ? sha256(e) : null
}

export const hashEmailGoogle = (v: string | null | undefined): string | null => {
  const e = normalizarEmailGoogle(v)
  return e ? sha256(e) : null
}

/** TikTok y Google hashean el teléfono en E.164 CON el «+». (Meta, que lo pide solo con dígitos, vive en lib/meta/capi.) */
export const hashTelefonoE164 = (v: string | null | undefined): string | null => {
  const t = normalizarTelefonoE164(v)
  return t ? sha256(t) : null
}

export const hashIdentificadorExterno = (v: string | null | undefined): string | null => {
  const t = (v ?? '').trim()
  return t ? sha256(t) : null
}
