/**
 * Al publicar, los ficheros de la versión anterior desaparecen. Quien tenía la app abierta y cambia de pantalla
 * pide uno que ya no existe: reintentar el render no lo arregla, hay que recargar la página.
 */
export function esVersionVieja(error: { name?: string; message?: string }): boolean {
  return (
    error.name === 'ChunkLoadError' ||
    /Loading (CSS )?chunk .+ failed|dynamically imported module/i.test(error.message ?? '')
  )
}

const CLAVE = 'growth-ops-recarga-version'
const MARGEN_MS = 60_000

/** Como mucho una recarga por minuto: si el fichero falta de verdad, no entra en bucle. */
export function puedeRecargar(almacen: Pick<Storage, 'getItem' | 'setItem'>, ahora = Date.now()): boolean {
  try {
    if (ahora - Number(almacen.getItem(CLAVE) ?? 0) < MARGEN_MS) return false
    almacen.setItem(CLAVE, String(ahora))
    return true
  } catch {
    return false
  }
}
