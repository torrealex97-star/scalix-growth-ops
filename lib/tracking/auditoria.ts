// AUDITORÍA DE TRACKING (solo lectura, pura): lo que el plan de tracking pide detectar antes de que contamine las
// métricas. No corrige nada: devuelve hallazgos con qué pasa y dónde.
import { esValorUtmSinResolver } from './utm'

export type AuditCita = {
  id: string
  contact_id: string
  appointment_datetime: string
  status: string
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  utm_content?: string | null
  utm_term?: string | null
}

export type AuditAtribucion = {
  id: string
  contact_id: string
  utm_source?: string | null
  utm_medium?: string | null
  utm_campaign?: string | null
  utm_content?: string | null
  utm_term?: string | null
}

export type HallazgoTracking = {
  tipo: 'cita_sin_estado' | 'utm_sin_resolver'
  ref: string
  detalle: string
}

/** Estados en los que una cita ya pasada sigue «pendiente de saber qué pasó»: nadie la marcó como show/no-show. */
const ESTADOS_SIN_RESOLVER = new Set(['scheduled', 'confirmed', 'seguimiento'])
export const HORAS_GRACIA_CITA = 24
const CAMPOS_UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const

export function auditarTracking(input: {
  ahora: string
  citas: readonly AuditCita[]
  atribuciones: readonly AuditAtribucion[]
}): HallazgoTracking[] {
  const out: HallazgoTracking[] = []
  const limite = new Date(input.ahora).getTime() - HORAS_GRACIA_CITA * 3600_000

  // 1) CITA SIN ESTADO: la hora de la cita pasó hace más de 24 h y sigue agendada/confirmada. Sin show/no-show no hay
  //    tasa de asistencia ni cierre que medir, y el lead no entra en ningún seguimiento.
  for (const c of input.citas) {
    if (!ESTADOS_SIN_RESOLVER.has(c.status)) continue
    const t = new Date(c.appointment_datetime).getTime()
    if (!Number.isFinite(t) || t > limite) continue
    const horas = Math.floor((new Date(input.ahora).getTime() - t) / 3600_000)
    out.push({
      tipo: 'cita_sin_estado',
      ref: c.id,
      detalle: `cita del ${c.appointment_datetime.slice(0, 10)} sigue «${c.status}» ${horas} h después: márcala como show, no-show o cancelada`,
    })
  }

  // 2) UTM SIN RESOLVER: `xxxxx` de plantilla o una macro sin sustituir guardada como si fuera el origen. Se avisa
  //    una vez por registro, con los campos afectados (nunca el valor completo de datos personales: solo UTMs).
  const revisar = (ref: string, donde: string, fila: Record<string, string | null | undefined>) => {
    const malos = CAMPOS_UTM.filter((k) => esValorUtmSinResolver(fila[k]))
    if (malos.length)
      out.push({
        tipo: 'utm_sin_resolver',
        ref,
        detalle: `${donde}: ${malos.map((k) => `${k}=«${fila[k]}»`).join(', ')} es un marcador sin rellenar, no un origen`,
      })
  }
  for (const c of input.citas) revisar(c.id, 'cita', c)
  for (const a of input.atribuciones) revisar(a.id, 'atribución del contacto', a)
  return out
}
