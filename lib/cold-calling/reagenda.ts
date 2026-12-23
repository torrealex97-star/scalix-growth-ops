import type { SupabaseClient } from '@supabase/supabase-js'
import { trozos } from '@/lib/launch/filas'
import { esRolColdCalling } from './policy'

// CC-3 — lecturas y permisos de la reagenda de citas desde cold calling. La escritura NO vive
// aquí: se reutiliza la reagenda canónica (`POST /api/[tenant]/evergreen/appointments/reschedule`),
// que llama a la función transaccional `registrar_reagenda_cita`.

export type FilaCitaLead = {
  id: string
  contact_id: string | null
  appointment_datetime: string | null
  status: string
  duration_minutes: number | null
  closer_id: string | null
  external_source: string | null
  calendly_event_uuid: string | null
}

export type CitaLead = {
  id: string
  /** ISO UTC de la cita vigente. */
  at: string
  status: string
  duracion: number
  closerId: string | null
  closerName: string | null
  externalSource: string | null
  /** true si la cita está enlazada a Calendly y la reagenda debe mover el evento allí. */
  reservadaEnCalendly: boolean
}

const PROYECCION_CITA =
  'id, contact_id, appointment_datetime, status, duration_minutes, closer_id, external_source, calendly_event_uuid'
const MAX_CITAS_POR_TROZO = 1000

/**
 * Cita vigente de un lead: la próxima cita activa (scheduled/confirmed) si existe; si no, la más
 * reciente. Ignora las filas viejas de una reagenda (`rescheduled`) y las que no tienen fecha.
 */
export function elegirCita(filas: FilaCitaLead[], ahora: number = Date.now()): FilaCitaLead | null {
  const validas = filas.filter(
    (f): f is FilaCitaLead & { appointment_datetime: string } =>
      Boolean(f.appointment_datetime) && f.status !== 'rescheduled'
  )
  if (validas.length === 0) return null
  const futurasActivas = validas
    .filter((f) => ['scheduled', 'confirmed'].includes(f.status) && Date.parse(f.appointment_datetime) >= ahora)
    .sort((a, b) => Date.parse(a.appointment_datetime) - Date.parse(b.appointment_datetime))
  if (futurasActivas.length > 0) return futurasActivas[0]
  return [...validas].sort((a, b) => Date.parse(b.appointment_datetime) - Date.parse(a.appointment_datetime))[0]
}

/** Citas vigentes de todos los leads de la lista, con el nombre del closer. */
export async function leerCitasDeContactos(
  sb: SupabaseClient,
  tenantId: string,
  contactIds: string[],
  ahora: number = Date.now()
): Promise<Map<string, CitaLead>> {
  const ids = [...new Set(contactIds.filter(Boolean))]
  if (ids.length === 0) return new Map()
  const filas: FilaCitaLead[] = []
  for (const grupo of trozos(ids, 100)) {
    let desde = 0
    for (;;) {
      const { data, error } = await sb
        .from('appointments')
        .select(PROYECCION_CITA)
        .eq('tenant_id', tenantId)
        .in('contact_id', grupo)
        .not('appointment_datetime', 'is', null)
        .order('appointment_datetime', { ascending: false })
        .order('id', { ascending: false })
        .range(desde, desde + MAX_CITAS_POR_TROZO - 1)
      if (error) throw new Error(`No se pudieron leer las citas de tus leads: ${error.message}`)
      const lote = (data ?? []) as FilaCitaLead[]
      filas.push(...lote)
      if (lote.length < MAX_CITAS_POR_TROZO) break
      desde += MAX_CITAS_POR_TROZO
    }
  }
  if (filas.length === 0) return new Map()

  const closerIds = [...new Set(filas.map((f) => f.closer_id).filter((id): id is string => Boolean(id)))]
  const nombreCloser = new Map<string, string>()
  for (const grupo of trozos(closerIds, 100)) {
    const { data, error } = await sb.from('users').select('id, full_name').in('id', grupo)
    if (error) throw new Error(`No se pudo leer el nombre de los closers: ${error.message}`)
    for (const u of (data ?? []) as { id: string; full_name: string | null }[]) {
      nombreCloser.set(u.id, u.full_name || 'Su closer')
    }
  }

  const porContacto = new Map<string, FilaCitaLead[]>()
  for (const fila of filas) {
    if (!fila.contact_id) continue
    const lista = porContacto.get(fila.contact_id) ?? []
    lista.push(fila)
    porContacto.set(fila.contact_id, lista)
  }
  const resultado = new Map<string, CitaLead>()
  for (const [contactId, lista] of porContacto) {
    const elegida = elegirCita(lista, ahora)
    if (!elegida) continue
    resultado.set(contactId, {
      id: elegida.id,
      at: new Date(elegida.appointment_datetime as string).toISOString(),
      status: elegida.status,
      duracion: elegida.duration_minutes ?? 30,
      closerId: elegida.closer_id,
      closerName: elegida.closer_id ? (nombreCloser.get(elegida.closer_id) ?? 'Su closer') : null,
      externalSource: elegida.external_source,
      reservadaEnCalendly: elegida.external_source === 'calendly' && Boolean(elegida.calendly_event_uuid),
    })
  }
  return resultado
}

/**
 * ¿Puede este rol de cold calling reagendar la cita de este lead?
 *  · cold_caller: solo leads de su cartera (asignación suya o cita creada por ella).
 *  · cold_calling_manager: cualquier lead con cartera de cold calling en ESTA subcuenta.
 * La pertenencia y el tenant de la cita ya se comprobaron en la ruta canónica.
 */
export async function puedeReagendarCitaColdCalling(
  sb: SupabaseClient,
  tenantId: string,
  role: string | null | undefined,
  userId: string,
  appt: { contact_id: string | null; cold_caller_id: string | null }
): Promise<boolean> {
  if (!esRolColdCalling(role)) return false
  if (role === 'cold_caller' && appt.cold_caller_id === userId) return true
  if (!appt.contact_id) return false
  let q = sb
    .from('cold_calling_assignments')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('contact_id', appt.contact_id)
    .limit(1)
  if (role === 'cold_caller') q = q.eq('caller_id', userId)
  const { data, error } = await q
  if (error) throw new Error(`No se pudo comprobar el lead de cold calling: ${error.message}`)
  return ((data ?? []) as { id: string }[]).length > 0
}
