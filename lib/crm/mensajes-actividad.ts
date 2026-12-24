// Los mensajes de un contacto, listos para su actividad: un bloque por conversación y día, no uno por mensaje.
import { formatDate } from '@/lib/utils'

export type MensajeContacto = { id: string; direction: string; body: string | null; sent_at: string }
export type ConversacionContacto = { id: string; channel: string; conversation_messages: MensajeContacto[] }
export type BloqueMensajes = { id: string; canal: string; ultimo: string; mensajes: MensajeContacto[] }

const CANALES: Record<string, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  messenger: 'Messenger',
  email: 'Email',
  sms: 'SMS',
}

export function bloquesDeMensajes(conversaciones: ConversacionContacto[]): BloqueMensajes[] {
  const bloques = new Map<string, BloqueMensajes>()
  for (const c of conversaciones) {
    const enOrden = [...(c.conversation_messages ?? [])].sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at))
    for (const m of enOrden) {
      const id = `${c.id}_${formatDate(m.sent_at)}`
      const b = bloques.get(id) ?? { id, canal: CANALES[c.channel] ?? c.channel, ultimo: m.sent_at, mensajes: [] }
      b.mensajes.push(m)
      b.ultimo = m.sent_at
      bloques.set(id, b)
    }
  }
  return [...bloques.values()]
}
