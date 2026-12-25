/**
 * Nombre de un archivo listo para el almacén. Supabase Storage rechaza la subida («Invalid key») si la ruta lleva
 * tildes, eñes u otros símbolos: «Factura señal nº3.pdf» → «Factura-senal-n3.pdf». Conserva la extensión.
 */
export function nombreParaAlmacen(nombre: string): string {
  const limpio = nombre
    .normalize('NFD')
    .replace(/[^\w.\- ]+/g, '')
    .trim()
    .replace(/[\s-]+/g, '-')
  const recorte = limpio.length > 120 ? limpio.slice(-120) : limpio
  return /[a-z0-9]/i.test(recorte.replace(/\.\w+$/, '')) ? recorte : `archivo${recorte.match(/\.\w+$/)?.[0] ?? ''}`
}
