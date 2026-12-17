import { syncContactWatchPct } from '@/lib/vsl/sync'
import { sql } from '@/lib/vsl/db'

/** Une una sesión de vídeo ya identificada por correo con su contacto (visor ↔ contacto y su evento). */
export async function enlazarVisorConContacto(tenantId: string, sessionId: string, email: string): Promise<void> {
  const [contact] = await sql`
    SELECT id FROM contacts
    WHERE tenant_id = ${tenantId} AND lower(email) = ${email}
    ORDER BY created_at ASC LIMIT 1
  `
  const [playback] = await sql`
    SELECT playback_id, viewer_id FROM vsl_playback_sessions
    WHERE tenant_id = ${tenantId} AND legacy_session_id = ${sessionId}
    ORDER BY started_at DESC LIMIT 1
  `
  if (!contact || !playback) return
  await sql`
    INSERT INTO vsl_viewer_identities (tenant_id, viewer_id, contact_id, link_source)
    VALUES (${tenantId}, ${playback.viewer_id}, ${contact.id}, 'verified_form_email')
    ON CONFLICT (tenant_id, viewer_id, contact_id)
    DO UPDATE SET revoked_at = NULL, linked_at = now(), link_source = EXCLUDED.link_source
  `
  await sql`
    INSERT INTO vsl_tracking_events (
      tenant_id, playback_id, event_id, event_type, occurred_at, visibility_state
    ) VALUES (
      ${tenantId}, ${playback.playback_id},
      ${`identity:${playback.playback_id}:${contact.id}`}, 'video_viewer_identified', now(), 'visible'
    )
    ON CONFLICT (tenant_id, event_id) DO NOTHING
  `
}

/** El formulario trae el visor anónimo del vídeo: sus sesiones pasan a ser de ese correo. */
export async function enlazarSesionesDeVideo(tenantId: string, anonId: string, email: string): Promise<void> {
  const sesiones = await sql<
    { id: string; tenant_id: string; lead_email: string; max_position: number; duration: number }[]
  >`
    UPDATE vsl_sessions SET lead_email = ${email}, updated_at = now()
    WHERE tenant_id = ${tenantId} AND anon_id = ${anonId} AND lead_email IS NULL
    RETURNING id, tenant_id, lead_email, max_position, duration
  `
  for (const s of sesiones) {
    await enlazarVisorConContacto(tenantId, s.id, email)
    await syncContactWatchPct(s)
  }
}
