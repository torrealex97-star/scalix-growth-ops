import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'
import { cargarAuditoria } from '@/lib/finance/integrityLoad'
import { aplicarAvisos, planificarAvisos } from '@/lib/ghl/avisosIntegridad'
import { ETIQUETA_POR_HALLAZGO } from '@/lib/ghl/etiquetas'

export const runtime = 'nodejs'
export const maxDuration = 60

const TOPE_POR_LLAMADA = 100

// Avisa a GHL de lo que solo la app sabe (cuota vencida sin cobrar, venta sin pago, suscripción que termina antes)
// poniendo una etiqueta en la ficha del contacto; los workflows de GHL (disparador «Etiqueta añadida») hacen el resto.
// POR DEFECTO ES UN ENSAYO: devuelve a quién se etiquetaría y no toca GHL. Solo con { confirmar: true } escribe.
// A GHL solo viaja la etiqueta: nunca importes ni datos del cobro.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const session = await requireTenant(tenant)
  if ('error' in session) return session.error
  if (!session.isSuperAdmin && !['admin', 'director'].includes(session.role ?? ''))
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  const cuerpo = (await req.json().catch(() => ({}))) as { confirmar?: unknown }
  const confirmar = cuerpo.confirmar === true
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const t = session.tenantId
    const cfg = await getTenantConfigWithFallback(t, true)
    const token = cfg.GHL_API_TOKEN?.trim()
    if (!token) return NextResponse.json({ error: 'GoHighLevel no está conectado en esta subcuenta.' }, { status: 409 })

    const { hallazgos, truncado, avisos: avisosLectura } = await cargarAuditoria(sb, t)
    const ids = [
      ...new Set(
        hallazgos
          .filter((h) => h.contactId && Object.hasOwn(ETIQUETA_POR_HALLAZGO, h.tipo))
          .map((h) => h.contactId as string)
      ),
    ]
    const ghlIdPorContacto = new Map<string, string | null>()
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await sb
        .from('contacts')
        .select('id,ghl_contact_id')
        .eq('tenant_id', t)
        .in('id', ids.slice(i, i + 200))
      if (error) throw new Error(error.message)
      for (const c of data ?? []) ghlIdPorContacto.set(c.id as string, (c.ghl_contact_id as string | null) ?? null)
    }
    const plan = planificarAvisos(hallazgos, ghlIdPorContacto)
    const resumen = {
      etiquetas: Object.values(ETIQUETA_POR_HALLAZGO),
      porEtiqueta: plan.porEtiqueta,
      contactosAvisables: plan.avisos.length,
      sinFichaGhl: plan.sinFichaGhl,
      sinContacto: plan.sinContacto,
      truncado,
      avisosLectura,
    }
    if (!confirmar) return NextResponse.json({ ensayo: true, ...resumen })

    const r = await aplicarAvisos(plan.avisos, {
      token,
      tope: TOPE_POR_LLAMADA,
      deadline: Date.now() + 45_000,
    })
    const { error: errAudit } = await sb.from('audit_logs').insert({
      tenant_id: t,
      actor_user_id: session.userId,
      entity_type: 'integration',
      entity_id: t,
      action: 'ghl_tags_integrity',
      new_values: {
        por_etiqueta: plan.porEtiqueta,
        aplicados: r.aplicados,
        fallidos: r.fallidos.length,
        parada: r.parada,
      },
    })
    if (errAudit) console.warn('[avisar-ghl] no se pudo escribir la auditoría:', errAudit.message)
    return NextResponse.json({ ensayo: false, ...resumen, ...r })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'No se pudo avisar a GHL' }, { status: 500 })
  }
}
