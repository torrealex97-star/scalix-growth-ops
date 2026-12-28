import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { cargarPanelToques, guardarAjusteCliente, guardarAjusteGlobal } from '@/lib/students/toques-servidor'

export const runtime = 'nodejs'

// P7-bis — ajustes de toques automáticos (día 1, día 3, día 7). Solo admin/dirección/manager/CSM
// (o «también CSM»). La lectura de BD nunca se convierte en una lista vacía: si falla, responde 500.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const resultado = await cargarPanelToques(sb, t.tenantId)
    if (!resultado.ok) {
      return NextResponse.json(
        { error: `No se pudieron cargar los toques automáticos: ${resultado.error}` },
        { status: 500 }
      )
    }
    return NextResponse.json({ ok: true, ...resultado.panel }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const body = (await req.json().catch(() => null)) as {
      scope?: unknown
      formation_id?: unknown
      enabled?: unknown
    } | null
    if (!body || typeof body.enabled !== 'boolean') {
      return NextResponse.json({ error: 'Falta indicar si se activan o desactivan los toques' }, { status: 400 })
    }
    if (body.scope === 'global') {
      const r = await guardarAjusteGlobal(sb, t.tenantId, body.enabled, t.userId)
      if (!r.ok) return NextResponse.json({ error: `No se pudo guardar el ajuste: ${r.error}` }, { status: 500 })
      return NextResponse.json({ ok: true })
    }
    if (typeof body.formation_id === 'string') {
      const r = await guardarAjusteCliente(sb, t.tenantId, body.formation_id, body.enabled, t.userId)
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
      return NextResponse.json({ ok: true })
    }
    return NextResponse.json({ error: 'Ajuste no válido' }, { status: 400 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
