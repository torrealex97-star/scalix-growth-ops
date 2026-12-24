// Intento de cobro: canal, resultado y nota, guardados como texto en `payment_follow_ups` (con autor y hora).
// No va a `activities`: ahí contaría como intento del setter y falsearía su objetivo de 7.
import { CANALES_INTENTO, RESULTADOS_INTENTO } from '@/lib/crm/intentos'

export const CANALES_COBRO = CANALES_INTENTO
export const RESULTADOS_COBRO = [
  ...RESULTADOS_INTENTO.filter((r) => r.value !== 'cita_agendada'),
  { value: 'promete_pagar', label: 'Promete pagar' },
]

export function textoIntento(canal: string, resultado: string, nota = ''): string {
  const c = CANALES_COBRO.find((x) => x.value === canal)?.label
  const r = RESULTADOS_COBRO.find((x) => x.value === resultado)?.label
  const limpia = nota.trim()
  return [[c, r].filter(Boolean).join(' · '), limpia].filter(Boolean).join(' — ')
}
