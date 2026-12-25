import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { ROLES_GESTION } from '@/lib/conversaciones/acciones'
import { resumirAnalisis } from '@/lib/conversaciones/analisis'
import { diaMadrid } from '@/lib/conversaciones/embudo'
import { leerHasta } from '@/lib/supabase/paginate'

export const runtime = 'nodejs'
export const maxDuration = 30

const TOPE_ANALISIS = 2000
const TOPE_CONTACTOS = 500

const tablaAusente = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205'

export type FilaAnalisisApi = {
  conversation_id: string
  dia: string
  es_perfil: boolean | null
  motivo_perfil: string | null
  agendo: boolean | null
  motivo_agenda: string | null
  fase: string | null
  resumen: string | null
  recomendacion: string | null
  canal: string | null
  setter: string | null
  contacto: string | null
}

// Análisis diarios de las conversaciones reales de esta subcuenta: resumen (perfil sí/no/duda, quién agenda y por
// qué, por setter y por canal) y la lista de conversaciones analizadas. Un filtro por rol de gestión y por tenant.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sesion = await requireTenant(tenant)
  if ('error' in sesion) return sesion.error
  const rol = sesion.isSuperAdmin ? 'admin' : (sesion.role ?? '')
  if (!(ROLES_GESTION as readonly string[]).includes(rol))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const dias = Math.min(Math.max(Number(req.nextUrl.searchParams.get('dias')) || 7, 1), 90)
  const ahora = new Date()
  const desde = diaMadrid(new Date(ahora.getTime() - dias * 86_400_000))
  if (!desde) return NextResponse.json({ error: 'No se pudo calcular el periodo' }, { status: 500 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const tenantId = sesion.tenantId
  const {
    data: analisis,
    error,
    truncado,
  } = await leerHasta(
    () =>
      sb
        .from('conversation_analyses')
        .select('conversation_id,dia,es_perfil,motivo_perfil,agendo,motivo_agenda,fase,resumen,recomendacion')
        .eq('tenant_id', tenantId)
        .gte('dia', desde)
        .order('dia', { ascending: false })
        .order('id'),
    TOPE_ANALISIS
  )
  if (tablaAusente(error))
    return NextResponse.json({ error: 'El análisis diario aún no está activo en la base de datos.' }, { status: 503 })
  if (error) return NextResponse.json({ error: 'No se pudieron leer los análisis' }, { status: 500 })
  const filas = (analisis ?? []) as Omit<FilaAnalisisApi, 'canal' | 'setter' | 'contacto'>[]
  let parcial = truncado
  if (filas.length === 0)
    return NextResponse.json({ dias, parcial, resumen: resumirAnalisis([]), filas: [] as FilaAnalisisApi[] })

  const ids = [...new Set(filas.map((f) => f.conversation_id))]
  const convs: { id: string; channel: string | null; assignee_name: string | null; contact_id: string | null }[] = []
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error: errConv } = await sb
      .from('conversations')
      .select('id,channel,assignee_name,contact_id')
      .eq('tenant_id', tenantId)
      .in('id', ids.slice(i, i + 150))
    if (errConv) return NextResponse.json({ error: 'No se pudieron leer las conversaciones' }, { status: 500 })
    convs.push(...((data ?? []) as typeof convs))
  }
  const convPorId = new Map(convs.map((c) => [c.id, c]))
  const contactIds = [...new Set([...convPorId.values()].map((c) => c.contact_id).filter((id): id is string => !!id))]
  if (contactIds.length > TOPE_CONTACTOS) parcial = true
  const nombrePorContacto = new Map<string, string>()
  if (contactIds.length > 0) {
    const { data: contactos } = await sb
      .from('contacts')
      .select('id,full_name')
      .eq('tenant_id', tenantId)
      .in('id', contactIds.slice(0, TOPE_CONTACTOS))
      .limit(TOPE_CONTACTOS)
    for (const c of (contactos ?? []) as { id: string; full_name: string | null }[])
      if (c.full_name) nombrePorContacto.set(c.id, c.full_name)
  }

  const resultado: FilaAnalisisApi[] = filas.map((f) => {
    const c = convPorId.get(f.conversation_id)
    return {
      ...f,
      canal: c?.channel ?? null,
      setter: c?.assignee_name ?? null,
      contacto: c?.contact_id ? (nombrePorContacto.get(c.contact_id) ?? null) : null,
    }
  })
  const resumen = resumirAnalisis(
    resultado.map((f) => ({
      conversation_id: f.conversation_id,
      dia: f.dia,
      es_perfil: f.es_perfil,
      agendo: f.agendo,
      motivo_agenda: f.motivo_agenda,
      canal: f.canal,
      setter: f.setter,
    }))
  )

  return NextResponse.json({
    dias,
    parcial,
    resumen,
    filas: resultado.slice(0, 200),
  })
}
