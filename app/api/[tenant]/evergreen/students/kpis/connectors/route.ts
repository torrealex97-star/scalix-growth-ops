import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { guardarPrioridadConectores } from '@/lib/students/kpis-servidor'
import { validarPrioridadConectores } from '@/lib/students/kpis'

export const runtime = 'nodejs'

// P6 — Guarda el orden de prioridad de los conectores de origen de la subcuenta.
export async function PUT(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const body = await req.json().catch(() => null)
    const validado = validarPrioridadConectores(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const guardado = await guardarPrioridadConectores(sb, t.tenantId, validado.data)
    if (!guardado.ok) return NextResponse.json({ error: guardado.error }, { status: 500 })
    return NextResponse.json({ ok: true, prioridad: validado.data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
