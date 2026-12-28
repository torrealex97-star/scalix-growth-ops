import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { fireCourseAccessWebhook, onboardingWebhookConfigured } from '@/lib/ghl'
import { registrarFalloAcceso, resolverFalloAcceso } from '@/lib/students/accesos-outbox-servidor'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { getTenantConfigWithFallback } from '@/lib/config'

export const runtime = 'nodejs'

// Concede/revoca el acceso al curso desde la app (los cursos viven en la plataforma de formación
// del cliente: GHL, Hotmart, HubSpot, Skool, Whop o una propia). Dispara el webhook saliente que
// ya usa el onboarding (misma automatización, evento distinto) y registra en `sales` cuándo se pidió.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const body = await req.json()
    const { saleId, action } = body as { saleId?: string; action?: 'grant' | 'revoke' }
    if (!saleId || (action !== 'grant' && action !== 'revoke')) {
      return NextResponse.json({ error: 'Falta saleId o action inválida' }, { status: 400 })
    }

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    const role = t.role || ''
    if (!t.isSuperAdmin && !(await autorizaAlumnos(sb, role, t.userId)))
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

    const { data: sale, error: saleErr } = await sb
      .from('sales')
      .select('id, contact_id, products(name), contacts(email, phone)')
      .eq('id', saleId)
      .eq('tenant_id', t.tenantId)
      .single()
    // Un fallo de lectura no es "venta no encontrada": no se debe disparar un acceso externo a ciegas.
    if (saleErr) return NextResponse.json({ error: `No se pudo leer la venta: ${saleErr.message}` }, { status: 500 })
    if (!sale) return NextResponse.json({ error: 'Venta no encontrada' }, { status: 404 })

    const contact = sale.contacts as unknown as { email: string | null; phone: string | null } | null
    const product = sale.products as unknown as { name: string } | null

    const ghlEnv = await getTenantConfigWithFallback(t.tenantId)
    // Sin webhook configurado no hay acceso real: no se puede marcar la venta como concedida.
    if (!onboardingWebhookConfigured(ghlEnv)) {
      return NextResponse.json(
        {
          error: 'El webhook de altas/bajas de la plataforma no está configurado; no se ha concedido nada.',
        },
        { status: 503 }
      )
    }
    const accessPayload = {
      saleId,
      contactId: sale.contact_id,
      email: contact?.email ?? null,
      phone: contact?.phone ?? null,
      product: product?.name ?? '',
    }
    const webhookResult = await fireCourseAccessWebhook(ghlEnv, action, accessPayload)
    if (!webhookResult.ok) {
      await registrarFalloAcceso(sb, {
        tenantId: t.tenantId,
        event: action === 'grant' ? 'course_access.grant' : 'course_access.revoke',
        saleId,
        contactId: sale.contact_id,
        payload: { ...accessPayload },
        error: webhookResult.error ?? `HTTP ${webhookResult.status ?? 'desconocido'}`,
      })
      return NextResponse.json(
        {
          error: `No se pudo ejecutar el acceso al curso en la plataforma: ${webhookResult.error ?? 'error desconocido'}`,
        },
        { status: 502 }
      )
    }

    await resolverFalloAcceso(sb, {
      tenantId: t.tenantId,
      event: action === 'grant' ? 'course_access.grant' : 'course_access.revoke',
      saleId,
    })

    const now = new Date().toISOString()
    const patch =
      action === 'grant'
        ? { course_access_granted_at: now, course_access_revoked_at: null }
        : { course_access_revoked_at: now }
    const { data: updated, error } = await sb
      .from('sales')
      .update(patch)
      .eq('id', saleId)
      .eq('tenant_id', t.tenantId)
      .select()
      .single()
    if (error)
      return NextResponse.json(
        {
          error: `La plataforma confirmó ${action === 'grant' ? 'el acceso' : 'la revocación'} pero no se pudo registrar en la venta: ${error.message}. Revisa la venta antes de reintentar.`,
          externalApplied: true,
        },
        { status: 500 }
      )

    const { error: auditErr } = await sb.from('audit_logs').insert({
      tenant_id: t.tenantId,
      actor_user_id: t.userId,
      entity_type: 'sale',
      entity_id: saleId,
      action: `course_access_${action}`,
      new_values: { ...patch, webhookResult },
    })
    if (auditErr) console.error('[students/course-access] no se pudo registrar audit_logs:', auditErr.message)

    return NextResponse.json({
      ok: true,
      sale: updated,
      webhookConfigured: onboardingWebhookConfigured(ghlEnv),
      webhookResult,
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
