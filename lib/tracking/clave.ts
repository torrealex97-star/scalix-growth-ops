import { timingSafeEqual } from 'node:crypto'

/**
 * ¿El token recibido coincide con alguna de las claves de servidor válidas?
 * Las vacías no cuentan nunca (una clave sin definir no puede dejar pasar a nadie) y la comparación
 * es de tiempo constante para no filtrar la clave por latencia.
 */
export function claveValida(recibido: string, validas: string[]): boolean {
  const a = Buffer.from(recibido)
  if (a.length === 0) return false
  let ok = false
  for (const v of validas) {
    const clave = (v ?? '').trim()
    if (!clave) continue
    const b = Buffer.from(clave)
    if (b.length === a.length && timingSafeEqual(a, b)) ok = true
  }
  return ok
}
