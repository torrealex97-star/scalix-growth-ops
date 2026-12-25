import crypto from 'node:crypto'

// Clave de una conexión con otra app. 256 bits al azar: basta un sha256 sin sal para guardarla.
const PREFIJO = 'gops_'
const FORMA = /^gops_[A-Za-z0-9_-]{43}$/

export const nuevaClave = () => PREFIJO + crypto.randomBytes(32).toString('base64url')
export const hashDeClave = (clave: string) => crypto.createHash('sha256').update(clave, 'utf8').digest('hex')

/** La clave de una cabecera `Authorization: Bearer gops_…`, o null si no lo es (p. ej. un token OAuth del MCP). */
export function claveDeCabecera(cabecera: string | null): string | null {
  const clave = /^Bearer\s+(\S+)$/i.exec(cabecera ?? '')?.[1] ?? ''
  return FORMA.test(clave) ? clave : null
}
