import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requirePantalla } from '@/lib/auth/requirePantalla'
import { ROLES_GESTION } from '@/lib/conversaciones/acciones'
import { esLiderazgo } from '@/lib/conversaciones/asignacion'
import { asignarSetterDeLaAgenda, candidatasDeAgenda } from '@/lib/conversaciones/vinculo'

export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const fallo = (error: string, status: number) => ({ error: NextResponse.json({ error }, { status }) })

type Params = { params: Promise<{ tenant: string; id: string }> }
type Conversacion = {
  id: string
  contact_id: string | null
  assignee_id: string | null
  contacts: { full_name: string | null } | { full_name: string | null }[] | null
}
type Cita = {
  id: string
  contact_id: string
  setter_id: string | null
  appointment_datetime: string | null
  contacts: { full_name: string | null } | { full_name: string | null }[] | null
}
const nombreDe = (c: Conversacion['contacts']) => (Array.isArray(c) ? c[0] : c)?.full_name ?? null

// Quién pregunta y sobre qué conversación. Una setter solo toca las suyas y las libres.
async function contexto({ params }: Params) {
  const { tenant, id } = await params
  const sesion = await requirePantalla(tenant, '/conversaciones')
  if ('error' in sesion) return { error: sesion.error }
  const rol = sesion.isSuperAdmin ? 'admin' : (sesion.role ?? '')
  if (!(ROLES_GESTION as readonly string[]).includes(rol)) return fallo('No autorizado', 403)
  if (!UUID.test(id)) return fallo('Conversación no válida', 400)
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data, error } = await sb
    .from('conversations')
    .select('id,contact_id,assignee_id,contacts(full_name)')
    .eq('tenant_id', sesion.tenantId)
    .eq('id', id)
    .maybeSingle()
  if (error) return fallo('No se pudo leer la conversación', 500)
  const conv = data as unknown as Conversacion | null
  if (!conv) return fallo('Conversación no encontrada', 404)
  const lidera = esLiderazgo(rol)
  if (!lidera && conv.assignee_id && conv.assignee_id !== sesion.userId)
    return fallo('Esa conversación la lleva otra persona', 403)
  // Agendas que vienen de setting. Quien no lidera solo recibe las suyas.
  const agendas = () => {
    const q = sb
      .from('appointments')
      .select('id,contact_id,setter_id,appointment_datetime,contacts!inner(full_name)')
      .eq('tenant_id', sesion.tenantId)
    return lidera ? q.not('setter_id', 'is', null) : q.eq('setter_id', sesion.userId)
  }
  // Si se unió antes, a qué ficha apuntaba: permite deshacerlo.
  const ultimoVinculo = async () => {
    const r = await sb
      .from('conversation_events')
      .select('data')
      .eq('tenant_id', sesion.tenantId)
      .eq('conversation_id', id)
      .eq('kind', 'vinculo')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (r.error) throw new Error(r.error.message)
    const v = (r.data as { data: { de: string | null; a: string | null } } | null)?.data ?? null
    return v && v.a === conv.contact_id && !('deshecho' in v) ? v : null
  }
  return { sesion, sb, conv, agendas, ultimoVinculo }
}

export async function GET(_req: NextRequest, p: Params) {
  const c = await contexto(p)
  if ('error' in c) return c.error
  const [citas, suya, vinculo] = await Promise.all([
    c.agendas().order('appointment_datetime', { ascending: false }).limit(300),
    c.conv.contact_id
      ? c.agendas().eq('contact_id', c.conv.contact_id).order('appointment_datetime', { ascending: false }).limit(1)
      : null,
    c.ultimoVinculo().catch(() => null),
  ])
  if (citas.error || suya?.error) return fallo('No se pudieron leer las agendas', 500).error
  const mia = ((suya?.data ?? []) as unknown as Cita[])[0] ?? null
  return NextResponse.json({
    unida: mia ? { nombre: nombreDe(mia.contacts), fecha: mia.appointment_datetime } : null,
    separable: !!vinculo,
    candidatas: mia
      ? []
      : candidatasDeAgenda(
          ((citas.data ?? []) as unknown as Cita[]).map((a) => ({ ...a, nombre: nombreDe(a.contacts) })),
          nombreDe(c.conv.contacts)
        ).map(({ id, nombre, fecha, pista }) => ({ id, nombre, fecha, pista })),
  })
}

// { citaId } une la conversación a la ficha de esa agenda; { citaId: null } deshace la última unión.
export async function POST(req: NextRequest, p: Params) {
  const c = await contexto(p)
  if ('error' in c) return c.error
  const cuerpo = (await req.json().catch(() => null)) as { citaId?: unknown } | null
  const { sb, conv, sesion } = c
  let destino: string | null
  let setter: string | null = null
  if (cuerpo?.citaId === null) {
    const v = await c.ultimoVinculo().catch(() => undefined)
    if (v === undefined) return fallo('No se pudo leer la unión anterior', 500).error
    if (!v) return fallo('Esta conversación no se ha unido a mano', 409).error
    destino = v.de
  } else {
    if (typeof cuerpo?.citaId !== 'string' || !UUID.test(cuerpo.citaId)) return fallo('Agenda no válida', 400).error
    const { data, error } = await c.agendas().eq('id', cuerpo.citaId).maybeSingle()
    if (error) return fallo('No se pudo leer la agenda', 500).error
    const cita = data as unknown as Cita | null
    if (!cita) return fallo('Esa agenda no existe o no es tuya', 404).error
    if (cita.contact_id === conv.contact_id) return NextResponse.json({ ok: true })
    destino = cita.contact_id
    setter = cita.setter_id
  }

  const cambio = sb
    .from('conversations')
    .update({ contact_id: destino, updated_at: new Date().toISOString() })
    .eq('tenant_id', sesion.tenantId)
    .eq('id', conv.id)
  // Solo si nadie la ha cambiado entre medias.
  const { data: hecho, error: errUp } = await (
    conv.contact_id ? cambio.eq('contact_id', conv.contact_id) : cambio.is('contact_id', null)
  )
    .select('id')
    .maybeSingle()
  if (errUp) return fallo('No se pudo guardar', 500).error
  if (!hecho) return fallo('Otra persona acaba de cambiarla. Recarga.', 409).error
  const { error: errEvento } = await sb.from('conversation_events').insert({
    tenant_id: sesion.tenantId,
    conversation_id: conv.id,
    actor_user_id: sesion.userId,
    kind: 'vinculo',
    data: { de: conv.contact_id, a: destino, metodo: 'manual', ...(cuerpo.citaId === null ? { deshecho: true } : {}) },
  })
  if (errEvento) console.error('[conversaciones] unión sin evento de bitácora:', errEvento.message)
  await asignarSetterDeLaAgenda(sb, sesion.tenantId, conv.id, setter)
  return NextResponse.json({ ok: true })
}
