import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requirePantalla } from '@/lib/auth/requirePantalla'
import { isAttended, isCancelled, isRescheduled } from '@/lib/appointments/status'
import { businessEndOfDay, businessStartOfDay, businessToday } from '@/lib/dates/business'
import { fetchAllRows } from '@/lib/supabase/paginate'
import {
  PASOS_POR_DEFECTO,
  VENTANA_HORAS_POR_DEFECTO,
  calcularFunnelEventos,
  type EventoFila,
} from '@/lib/analytics/funnel-eventos'

export const runtime = 'nodejs'

// GET /api/[tenant]/evergreen/funnel-eventos?from=YYYY-MM-DD&to=YYYY-MM-DD&ventana=72
//
// Service-role (para que el recuento no cambie según el rol que mire), así que la autorización es la
// de la pantalla que sirve los datos (mismo criterio que /funnels, auditoría F02) y el tenant sale de
// la sesión validada y se estampa en la consulta: nunca de un parámetro.
const PANTALLA = '/marketing/adquisicion/funnel-eventos'
const MAX_VENTANA_HORAS = 24 * 30

const isIsoDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v))

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const session = await requirePantalla(tenant, PANTALLA)
  if ('error' in session) return session.error

  const url = new URL(req.url)
  const to = url.searchParams.get('to') || businessToday()
  const fromDefault = new Date(`${to}T00:00:00Z`)
  fromDefault.setUTCDate(fromDefault.getUTCDate() - 29)
  const from = url.searchParams.get('from') || fromDefault.toISOString().slice(0, 10)
  if (!isIsoDate(from) || !isIsoDate(to)) {
    return NextResponse.json({ error: 'Las fechas deben ir en formato YYYY-MM-DD' }, { status: 400 })
  }
  if (from > to) {
    return NextResponse.json({ error: 'La fecha de inicio es posterior a la de fin' }, { status: 400 })
  }
  const ventanaParam = Number(url.searchParams.get('ventana') ?? VENTANA_HORAS_POR_DEFECTO)
  if (!Number.isFinite(ventanaParam) || ventanaParam < 1 || ventanaParam > MAX_VENTANA_HORAS) {
    return NextResponse.json({ error: `La ventana debe estar entre 1 y ${MAX_VENTANA_HORAS} horas` }, { status: 400 })
  }

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const inicio = businessStartOfDay(from)
  const fin = businessEndOfDay(to)
  if (!inicio || !fin) return NextResponse.json({ error: 'Fechas inválidas' }, { status: 400 })
  const nombres = [...new Set(PASOS_POR_DEFECTO.flatMap((p) => p.eventos))]

  // Usa el índice (tenant_id, event_name, occurred_at). Solo 4 columnas: nada de properties.
  const { rows, error, truncated } = await fetchAllRows<EventoFila>(() =>
    sb
      .from('canonical_events')
      .select('visitor_id,contact_id,event_name,occurred_at')
      .eq('tenant_id', session.tenantId)
      .in('event_name', nombres)
      // Los días son los del negocio (Europe/Madrid), igual que los filtros de periodo de las pantallas.
      .gte('occurred_at', inicio.toISOString())
      .lte('occurred_at', fin.toISOString())
      .order('id')
  )
  if (error) {
    return NextResponse.json(
      { error: 'No se pudieron leer los eventos', requestId: session.requestId },
      { status: 500 }
    )
  }

  // El pixel no siempre emite appointment_booked/appointment_attended: se completan las agendas
  // (y asistencias) con las citas reales del CRM, enlazadas al visitante del mismo contacto.
  // Si el contacto ya trae el evento del pixel no se duplica; si la lectura del CRM falla se avisa
  // (`agendaCrm: false`) en vez de pintar el hueco como si no hubiera agendas.
  const extra: EventoFila[] = []
  let agendaCrm = true
  type CitaFila = {
    id: string
    contact_id: string | null
    created_at: string | null
    appointment_datetime: string | null
    status: string | null
  }
  // Las agendas del periodo se buscan por fecha de creación y las asistencias por fecha de la cita:
  // una cita creada antes del periodo pero celebrada dentro también cuenta como asistida.
  const consultasCitas = await Promise.all([
    fetchAllRows<CitaFila>(() =>
      sb
        .from('appointments')
        .select('id,contact_id,created_at,appointment_datetime,status')
        .eq('tenant_id', session.tenantId)
        .gte('created_at', inicio.toISOString())
        .lte('created_at', fin.toISOString())
        .order('id')
    ),
    fetchAllRows<CitaFila>(() =>
      sb
        .from('appointments')
        .select('id,contact_id,created_at,appointment_datetime,status')
        .eq('tenant_id', session.tenantId)
        .gte('appointment_datetime', inicio.toISOString())
        .lte('appointment_datetime', fin.toISOString())
        .order('id')
    ),
  ])
  if (consultasCitas.some((r) => r.error)) agendaCrm = false
  const citas = new Map<string, CitaFila>()
  for (const r of consultasCitas) for (const c of r.rows) citas.set(c.id, c)

  const visitorPorContacto = new Map<string, string>()
  const yaAgenda = new Set<string>()
  const yaAsistio = new Set<string>()
  for (const r of rows) {
    if (!r.contact_id) continue
    if (r.visitor_id && !visitorPorContacto.has(r.contact_id)) visitorPorContacto.set(r.contact_id, r.visitor_id)
    if (r.event_name === 'appointment_booked') yaAgenda.add(r.contact_id)
    if (r.event_name === 'appointment_attended') yaAsistio.add(r.contact_id)
  }
  const vistosAgenda = new Set<string>()
  const inicioMs = inicio.getTime()
  const finMs = fin.getTime()
  for (const c of citas.values()) {
    if (!c.contact_id || isCancelled(c.status) || isRescheduled(c.status)) continue
    const visitor_id = visitorPorContacto.get(c.contact_id) ?? null
    const creadaMs = c.created_at ? new Date(c.created_at).getTime() : NaN
    if (
      Number.isFinite(creadaMs) &&
      creadaMs >= inicioMs &&
      creadaMs <= finMs &&
      !yaAgenda.has(c.contact_id) &&
      !vistosAgenda.has(c.contact_id)
    ) {
      vistosAgenda.add(c.contact_id)
      extra.push({
        visitor_id,
        contact_id: c.contact_id,
        event_name: 'appointment_booked',
        occurred_at: c.created_at as string,
      })
    }
    const asistioMs = c.appointment_datetime ? new Date(c.appointment_datetime).getTime() : NaN
    if (
      isAttended(c.status) &&
      Number.isFinite(asistioMs) &&
      asistioMs >= inicioMs &&
      asistioMs <= finMs &&
      !yaAsistio.has(c.contact_id)
    ) {
      yaAsistio.add(c.contact_id)
      extra.push({
        visitor_id,
        contact_id: c.contact_id,
        event_name: 'appointment_attended',
        occurred_at: c.appointment_datetime as string,
      })
    }
  }
  const eventos = [...rows, ...extra]
  // Un funnel con eventos cortados daría conversiones falsas: se avisa, no se disimula.
  const resultado = calcularFunnelEventos(eventos, PASOS_POR_DEFECTO, { ventanaHoras: ventanaParam })
  return NextResponse.json(
    {
      ...resultado,
      truncated: truncated || consultasCitas.some((r) => r.truncated),
      agendaCrm,
      eventosLeidos: eventos.length,
      from,
      to,
      ventanaHoras: ventanaParam,
    },
    { headers: { 'Cache-Control': 'private, max-age=60' } }
  )
}
