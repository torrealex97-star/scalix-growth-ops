export type RadarParado = { motivo: 'limite' | 'proveedor'; ultimaLectura: string | null }

/** El radar está parado si su última lectura automática falló. No expone el texto del proveedor. */
export function radarParado(
  automatico: boolean,
  ultima: { status: string | null; error_message?: string | null } | null,
  ultimaCorrecta: string | null
): RadarParado | null {
  if (!automatico || (ultima?.status !== 'error' && ultima?.status !== 'timeout')) return null
  return {
    motivo: /limit|quota/i.test(ultima.error_message || '') ? 'limite' : 'proveedor',
    ultimaLectura: ultimaCorrecta,
  }
}
