import { NextResponse } from 'next/server'
import { sql } from '@/lib/vsl/db'
import { MinuteRateLimiter } from '@/lib/tracking/ingest'
import { syncContactWatchPct } from '@/lib/vsl/sync'
import { origenIdentidadPermitido, type SitioOrigen } from '@/lib/vsl/tracking'

export const dynamic = 'force-dynamic'

// Rate limit (el mismo patrón de session/track): la ruta es pública y escribe filas.
const limiter = new MinuteRateLimiter()

// El id de sesión es un UUID (vsl_sessions.id) y se valida su forma antes de tocar la base de
// datos. Además se exige que el `Origin` sea el de la app o uno de los dominios del pixel de la
// subcuenta: el UUID no es la única capacidad, porque identificar escribe PII sobre la sesión.
// Misma allowlist existente que `/api/track/[site]` (tracking_sites.allowed_origins).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

// Asocia el email (del form de la landing) a la sesión de visionado.
// Así el tracking deja de ser anónimo y se sabe DÓNDE se queda cada lead.
export async function POST(req: Request) {
  try {
    const cuerpo = await req.json()
    const { sessionId, email, name } = (cuerpo && typeof cuerpo === 'object' ? cuerpo : {}) as Record<string, unknown>
    if (typeof sessionId !== 'string' || !UUID_RE.test(sessionId)) {
      return NextResponse.json({ error: 'sessionId requerido' }, { status: 400 })
    }
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'desconocida'
    if (!limiter.allow(`vsl-identify:${ip}`, 60)) {
      return NextResponse.json({ error: 'Demasiadas peticiones' }, { status: 429 })
    }

    // Descarta merge fields sin resolver (p.ej. GHL manda "{{contact.email}}" literal)
    // y valida que el email tenga pinta de email.
    const isUnresolved = (s: string) => s.includes('{{') || s.includes('}}')
    let cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : null
    if (cleanEmail && (isUnresolved(cleanEmail) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail))) {
      cleanEmail = null
    }
    // Un email no puede ser más largo que el límite práctico de la columna/los proveedores.
    if (cleanEmail) cleanEmail = cleanEmail.slice(0, 254)
    let cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : null
    if (cleanName && isUnresolved(cleanName)) cleanName = null

    if (!cleanEmail && !cleanName) {
      return NextResponse.json({ error: 'email o name inválidos' }, { status: 400 })
    }

    // La sesión se lee antes de escribir para conocer su subcuenta: la allowlist de orígenes es
    // POR subcuenta y no se puede comprobar sin ese dato. Un fallo de lectura lanza (500), nunca se
    // trata como "no autorizado" ni como "no existe".
    const [sesion] = await sql<{ id: string; tenant_id: string }[]>`
      SELECT id, tenant_id FROM vsl_sessions WHERE id = ${sessionId}
    `
    if (!sesion) return NextResponse.json({ error: 'Sesión no encontrada' }, { status: 404 })

    const originHeader = req.headers.get('origin')
    const referer = req.headers.get('referer')
    let origen: string | null = originHeader
    if (!origen && referer) {
      try {
        origen = new URL(referer).origin
      } catch {
        origen = null
      }
    }

    const sitios = await sql<SitioOrigen[]>`
      SELECT allowed_origins, allow_localhost FROM tracking_sites WHERE tenant_id = ${sesion.tenant_id}
    `
    if (!origenIdentidadPermitido(origen, new URL(req.url).origin, sitios)) {
      return NextResponse.json({ error: 'Origen no autorizado' }, { status: 403 })
    }

    const [sess] = await sql`
      UPDATE vsl_sessions SET
        lead_email = COALESCE(${cleanEmail}, lead_email),
        lead_name  = COALESCE(${cleanName}, lead_name),
        updated_at = now()
      WHERE id = ${sessionId} AND tenant_id = ${sesion.tenant_id}
      RETURNING id, tenant_id, lead_email, max_position, duration
    `

    // Sin fila no hay nada que identificar: 404 explícito en vez de responder ok sin haber escrito.
    if (!sess) return NextResponse.json({ error: 'Sesión no encontrada' }, { status: 404 })

    if (cleanEmail) {
      const [contact] = await sql`
        SELECT id FROM contacts
        WHERE tenant_id = ${sess.tenant_id} AND lower(email) = ${cleanEmail}
        ORDER BY created_at ASC LIMIT 1
      `
      const [playback] = await sql`
        SELECT playback_id, viewer_id FROM vsl_playback_sessions
        WHERE tenant_id = ${sess.tenant_id} AND legacy_session_id = ${sess.id}
        ORDER BY started_at DESC LIMIT 1
      `
      if (contact && playback) {
        await sql`
          INSERT INTO vsl_viewer_identities (tenant_id, viewer_id, contact_id, link_source)
          VALUES (${sess.tenant_id}, ${playback.viewer_id}, ${contact.id}, 'verified_form_email')
          ON CONFLICT (tenant_id, viewer_id, contact_id)
          DO UPDATE SET revoked_at = NULL, linked_at = now(), link_source = EXCLUDED.link_source
        `
        await sql`
          INSERT INTO vsl_tracking_events (
            tenant_id, playback_id, event_id, event_type, occurred_at, visibility_state
          ) VALUES (
            ${sess.tenant_id}, ${playback.playback_id},
            ${`identity:${playback.playback_id}:${contact.id}`}, 'video_viewer_identified', now(), 'visible'
          )
          ON CONFLICT (tenant_id, event_id) DO NOTHING
        `
      }
    }

    // Al asociar el email, copia de inmediato el % ya visto al contacto (para Leads / cold caller).
    await syncContactWatchPct(sess)

    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('[vsl/identify]', e)
    return NextResponse.json({ error: 'Error al identificar' }, { status: 500 })
  }
}
