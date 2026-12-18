// Etiqueta legible del canal de una conversación (`conversations.channel`). Fuente única para la bandeja y
// las métricas: lo que no está en el mapa se capitaliza, y vacío es «Chat» (nunca un hueco en pantalla).

const CANAL_LEGIBLE: Record<string, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  email: 'Email',
  call: 'Llamada',
  chat: 'Chat',
}

export function canalLegible(canal: string | null | undefined): string {
  const c = (canal ?? '').trim().toLowerCase()
  if (!c) return 'Chat'
  return CANAL_LEGIBLE[c] ?? c.charAt(0).toUpperCase() + c.slice(1)
}
