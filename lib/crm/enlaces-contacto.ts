/** Número para wa.me: solo dígitos y con prefijo de país. Sin prefijo se devuelve null: abriría el chat de otra persona. */
export function numeroWhatsapp(telefono: string | null | undefined): string | null {
  const t = (telefono ?? '').trim()
  const digitos = t.replace(/\D/g, '')
  if (t.startsWith('+')) return digitos.length >= 8 ? digitos : null
  if (digitos.startsWith('00')) return digitos.length >= 10 ? digitos.slice(2) : null
  return digitos.length >= 11 ? digitos : null
}

export function enlaceLlamada(telefono: string | null | undefined): string | null {
  const limpio = (telefono ?? '').replace(/[^\d+]/g, '')
  return limpio.replace(/\D/g, '').length >= 6 ? `tel:${limpio}` : null
}
