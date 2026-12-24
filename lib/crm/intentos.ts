// Intentos de contacto: lo que el equipo registra al llamar o escribir (tabla `activities`).

/** Regla del dueño: 7 intentos en menos de 2 horas. */
export const INTENTOS_OBJETIVO = 7

export const CANALES_INTENTO = [
  { value: 'llamada', label: 'Llamada' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'dm_instagram', label: 'Instagram' },
  { value: 'email', label: 'Email' },
  { value: 'sms', label: 'SMS' },
]

export const RESULTADOS_INTENTO = [
  { value: 'contactado', label: 'Contactado' },
  { value: 'no_contesta', label: 'No contesta' },
  { value: 'buzon', label: 'Buzón de voz' },
  { value: 'conversacion', label: 'Conversación' },
  { value: 'cita_agendada', label: 'Cita agendada' },
]

const etiqueta = (lista: { value: string; label: string }[], v: string | null | undefined) =>
  lista.find((x) => x.value === v)?.label ?? v ?? ''
export const etiquetaCanal = (v: string | null | undefined) => etiqueta(CANALES_INTENTO, v)
export const etiquetaResultado = (v: string | null | undefined) => etiqueta(RESULTADOS_INTENTO, v)

/** Al reprogramar una cita la app apunta sola una «llamada»: nadie llamó, así que no es un intento. */
export function esIntento(a: { direction: string | null; result: string | null; notes: string | null }): boolean {
  if (a.direction === 'entrante') return false
  return !(a.result === 'cita_agendada' && /^Reagendada de /.test(a.notes ?? ''))
}
