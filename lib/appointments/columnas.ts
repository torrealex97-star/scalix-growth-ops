import type { AppointmentWithRelations, ContactoDeCita } from '@/lib/types/database'

/**
 * Lo que pide una LISTA de citas: todo menos `transcript` y `raw_payload`. Eran casi todo lo que se descargaba al abrir
 * Agendas. La transcripción la lee la ficha al abrirse; del envío original del proveedor solo se piden las respuestas
 * del formulario (`conFormulario`), que es lo único que usan la lista y la ficha.
 *
 * Una columna nueva de `appointments` se añade aquí; `tests/citas-ligeras.test.mjs` avisa si falta.
 */
export const COLUMNAS_CITA = [
  'id',
  'external_source',
  'external_id',
  'contact_id',
  'appointment_datetime',
  'status',
  'setter_id',
  'closer_id',
  'source',
  'pipeline_name',
  'pipeline_stage',
  'calendar_name',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_content',
  'utm_term',
  'notes',
  'created_at',
  'updated_at',
  'recording_url',
  'result',
  'appointment_type',
  'origin_appointment_id',
  'event_type',
  'grade',
  'triager_id',
  'cold_caller_id',
  'affiliate_id',
  'pipe_value',
  'offered',
  'payment_deal',
  'qualification',
  'transcript_drive_url',
  'transcript_status',
  'ai_call_score',
  'ai_lead_score',
  'ai_suggested_stage',
  'ai_summary',
  'ai_analysis',
  'ai_analyzed_at',
  'duration_minutes',
  'meeting_url',
  'reschedule_url',
  'calendly_event_uuid',
  'needs_followup',
  'calendly_cleanup_pending',
  'calendly_cleanup_event_uuid',
  'followup_at',
  'followup_stage',
  'last_contacted_at',
  'rescheduled_from_status',
  'library_shared',
  'tenant_id',
  'fathom_meeting_id',
  'offered_by',
  'offered_at',
  'ghl_calendar_id',
  'attribution_first',
  'attribution_second',
  'attribution_last',
  'attribution_booking',
  'attribution_status',
  'rescheduled_from_datetime',
  'rescheduled_at',
  'rescheduled_by',
].join(', ')

/** Las mismas rutas que lee `extraerRespuestas` (lib/metrics/respuestas-formulario.ts). */
const FORMULARIO =
  'f_preguntas:raw_payload->invitee->questions_and_answers, f_typeform:raw_payload->form_response, f_notas:raw_payload->notes, f_descripcion:raw_payload->description'

export const CAMPOS_CONTACTO_DE_CITA = [
  'id',
  'full_name',
  'email',
  'phone',
  'country',
  'instagram',
  'lead_status',
  'set_source',
  'campaign_id',
] as const satisfies readonly (keyof ContactoDeCita)[]

export const SELECT_CITA = `${COLUMNAS_CITA}, ${FORMULARIO}, contacts(${CAMPOS_CONTACTO_DE_CITA.join(', ')}), setter:setter_id(id, full_name), closer:closer_id(id, full_name)`

/** Devuelve la cita con un `raw_payload` que solo lleva el formulario, en la forma que espera `extraerRespuestas`. */
export function conFormulario(fila: unknown): AppointmentWithRelations {
  const { f_preguntas, f_typeform, f_notas, f_descripcion, ...cita } = fila as Record<string, unknown>
  const raw: Record<string, unknown> = {}
  if (f_preguntas != null) raw.invitee = { questions_and_answers: f_preguntas }
  if (f_typeform != null) raw.form_response = f_typeform
  if (f_notas != null) raw.notes = f_notas
  if (f_descripcion != null) raw.description = f_descripcion
  return { ...cita, raw_payload: Object.keys(raw).length ? raw : null } as unknown as AppointmentWithRelations
}
