import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ambitoDe } from '@/lib/conversaciones/asignacion'
import { ROLES_GESTION } from '@/lib/conversaciones/acciones'
import { CLAVE_CONFIG_AGENTE, leerConfigAgente } from '@/lib/conversaciones/config'
import { enlacesDelGuion } from '@/lib/conversaciones/redactor'
import {
  calcularEmbudo,
  calcularPorCanal,
  calcularPorPublicacion,
  periodoEmbudo,
  type FilaCitaE,
  type FilaConversacionE,
  type FilaEnlaceE,
  type FilaMensajeE,
  type FilaOrigenE,
  type FilaVentaE,
} from '@/lib/conversaciones/embudo'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { escaparLike } from '@/lib/search/like'
import { leerTodas } from '@/lib/supabase/paginate'

export const runtime = 'nodejs'
export const maxDuration = 30

const TOPE_CONVERSACIONES = 1000
const LOTE = 100
const TOPE_FILAS = 20_000
const TOPE_CONTACTOS = 400

// Embudo de setting del periodo: conversaciones iniciadas → respondidas → enlace de agenda → agendadas → ventas, día a
// día y por origen. Acotado (conversaciones, filas, contactos) por el egress del plan gratuito: si se toca un tope se
// dice (`parcial`); si una fuente no se pudo leer, esa columna llega `null` («sin datos»), nunca 0.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  const rol = sesion.isSuperAdmin ? 'admin' : (sesion.role ?? '')
  if (!(ROLES_GESTION as readonly string[]).includes(rol))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const q = req.nextUrl.searchParams
  const periodo = periodoEmbudo({ dias: q.get('dias'), desde: q.get('desde'), hasta: q.get('hasta') }, new Date())
  const { dias, hasta: ahora } = periodo
  const desde = periodo.desde.toISOString()
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const tenantId = sesion.tenantId

  // El enlace de agenda sale de la configuración guardada; sin él no se puede medir «enlace enviado».
  const { data: cfg, error: errCfg } = await sb
    .from('integration_settings')
    .select('value')
    .eq('tenant_id', tenantId)
    .eq('key', CLAVE_CONFIG_AGENTE)
    .maybeSingle()
  if (errCfg) return NextResponse.json({ error: 'No se pudo leer la configuración' }, { status: 500 })
  // El enlace de agenda puede ser propio por canal: «enlace enviado» cuenta CUALQUIERA de los enlaces del guion.
  const listaEnlaces = enlacesDelGuion(leerConfigAgente((cfg as { value?: string } | null)?.value ?? null).guion)
  // Los comodines del enlace (_ y %) se buscan como texto literal.
  // Además de los enlaces del guion, cualquier enlace personal de setter o closer (llevan `utm_term=`).
  // Y los de Calendly: es lo que el equipo pega a mano cuando la subcuenta no tiene guion configurado.
  const patronesEnlace = [...listaEnlaces, 'utm_term=', 'calendly.com/'].map((e) => `%${escaparLike(e)}%`)

  const canal = req.nextUrl.searchParams.get('canal')
  let consulta = sb
    .from('conversations')
    .select('id,contact_id,channel,created_at,labels,assignee_id,assignee_name')
    .eq('tenant_id', tenantId)
    .gte('last_message_at', desde)
  if (canal === 'instagram' || canal === 'tiktok') consulta = consulta.eq('channel', canal)
  const { data: convs, error } = await consulta.limit(TOPE_CONVERSACIONES)
  if (error) return NextResponse.json({ error: 'No se pudieron leer las conversaciones' }, { status: 500 })
  const leidas = (convs ?? []) as FilaConversacionE[]
  let parcial = leidas.length >= TOPE_CONVERSACIONES
  // `de=mias` (inicio de la setter): la persona sale de la sesión, nunca de la dirección.
  const reparto = q.get('de') === 'mias' ? ambitoDe(leidas, sesion.userId) : null
  const conversaciones = reparto ? reparto.filas : leidas

  const mensajes: FilaMensajeE[] = []
  const origenes: FilaOrigenE[] = []
  let enlaces: FilaEnlaceE[] | null = []
  for (let i = 0; i < conversaciones.length && mensajes.length < TOPE_FILAS; i += LOTE) {
    const ids = conversaciones.slice(i, i + LOTE).map((c) => c.id)
    const [m, o, ...ls] = await Promise.all([
      leerTodas(() =>
        sb
          .from('conversation_messages')
          .select('conversation_id,direction,author,sent_at')
          .eq('tenant_id', tenantId)
          .in('conversation_id', ids)
          .gte('sent_at', desde)
          .order('sent_at')
          .order('id')
      ),
      leerTodas(() =>
        sb
          .from('conversation_events')
          .select('conversation_id,data')
          .eq('tenant_id', tenantId)
          .in('conversation_id', ids)
          .eq('kind', 'origen')
          .order('id')
      ),
      // Solo los SALIENTES que contienen algún enlace, sin traer cuerpos: el filtro vive en la base de datos
      // (una consulta por enlace distinto; suelen ser 1-3).
      ...patronesEnlace.map((patron) =>
        leerTodas(() =>
          sb
            .from('conversation_messages')
            .select('conversation_id,sent_at')
            .eq('tenant_id', tenantId)
            .in('conversation_id', ids)
            .eq('direction', 'saliente')
            .gte('sent_at', desde)
            .ilike('body', patron)
            .order('id')
        )
      ),
    ])
    if (m.error || o.error) return NextResponse.json({ error: 'No se pudieron leer los mensajes' }, { status: 500 })
    mensajes.push(...((m.data ?? []) as FilaMensajeE[]))
    for (const ev of (o.data ?? []) as {
      conversation_id: string
      data: { tipo?: unknown; publicacion?: unknown } | null
    }[])
      origenes.push({ conversation_id: ev.conversation_id, tipo: ev.data?.tipo, publicacion: ev.data?.publicacion })
    for (const l of ls) {
      // Si la consulta de algún enlace falla, esa columna queda «sin datos» (no se enseña 0).
      if (l.error) enlaces = null
      else if (enlaces) enlaces.push(...((l.data ?? []) as FilaEnlaceE[]))
    }
  }
  if (mensajes.length >= TOPE_FILAS) parcial = true
  // Sin enlace configurado y sin ninguno reconocible, no se sabe si se mandó otro: «sin dato», no 0.
  if (listaEnlaces.length === 0 && enlaces?.length === 0) enlaces = null

  // Citas y ventas de los contactos vinculados; si una consulta falla, esa columna queda «sin datos».
  const contactos = [...new Set(conversaciones.map((c) => c.contact_id).filter((x): x is string => !!x))]
  if (contactos.length > TOPE_CONTACTOS) parcial = true
  const ids = contactos.slice(0, TOPE_CONTACTOS)
  let citas: FilaCitaE[] | null = []
  let ventas: FilaVentaE[] | null = []
  const nombresSetter: Record<string, string> = {}
  if (ids.length > 0) {
    const [c, v, u] = await Promise.all([
      leerTodas(() =>
        sb
          .from('appointments')
          .select('contact_id,created_at,status,setter_id')
          .eq('tenant_id', tenantId)
          .in('contact_id', ids)
          .gte('created_at', desde)
          .order('id')
      ),
      leerTodas(() =>
        sb
          .from('sales')
          .select('contact_id,sale_date,status,reservation_completed_at,payment_plans(method)')
          .eq('tenant_id', tenantId)
          .in('contact_id', ids)
          .gte('sale_date', desde.slice(0, 10))
          .order('id')
      ),
      sb
        .from('users')
        .select('id,full_name,tenant_members!inner(tenant_id)')
        .eq('tenant_members.tenant_id', tenantId)
        .limit(500),
    ])
    for (const row of (u.data ?? []) as { id: string; full_name: string | null }[]) {
      if (row.full_name) nombresSetter[row.id] = row.full_name
    }
    citas = c.error ? null : ((c.data ?? []) as FilaCitaE[])
    ventas = v.error
      ? null
      : (
          (v.data ?? []) as {
            contact_id: string | null
            sale_date: string | null
            status: string | null
            reservation_completed_at: string | null
          }[]
        ).map((s) => ({ ...s, payment_plan_method: metodoDePlan(s as { payment_plans?: unknown }) }))
  }

  const entrada = {
    conversaciones,
    mensajes,
    enlaces,
    origenes,
    citas,
    ventas,
    dias,
    ahora,
    nombresSetter,
  }
  return NextResponse.json({
    periodoDias: dias,
    parcial,
    ...(reparto ? { ambito: reparto.ambito, sinAsignar: reparto.sinAsignar } : {}),
    sinEnlaceAgenda: listaEnlaces.length === 0 && enlaces === null,
    ...calcularEmbudo(entrada),
    porCanal: calcularPorCanal(entrada),
    publicaciones: calcularPorPublicacion(entrada),
  })
}
