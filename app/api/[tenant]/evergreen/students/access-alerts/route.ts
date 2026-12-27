import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { listarAvisosAcceso, reintentarAvisosTenant, type AvisoAcceso } from '@/lib/students/accesos-outbox-servidor'
import { textoAvisoAccesos } from '@/lib/students/accesos-outbox'

export const runtime = 'nodejs'
export const maxDuration = 30

// P8 — Avisos de accesos sin confirmar para administración, dirección, managers y CSM.
// GET: lista los fallos del outbox. POST: reintenta ahora los pendientes de esta subcuenta.

type ListaAvisos = { avisos: AvisoAcceso[]; total: number; fallidos: number; pendientes: number }

function cuerpoAvisos(lista: ListaAvisos) {
  return {
    ok: true as const,
    total: lista.total,
    fallidos: lista.fallidos,
    pendientes: lista.pendientes,
    mensaje: lista.total > 0 ? textoAvisoAccesos(lista.total, lista.fallidos) : null,
    avisos: lista.avisos,
  }
}

async function autorizado(tenant: string) {
  const t = await requireTenant(tenant)
  if ('error' in t) return { error: t.error as NextResponse }
  const sb = servicioFormaciones()
  if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
    return { error: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) }
  }
  return { t, sb }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const a = await autorizado(tenant)
    if ('error' in a) return a.error
    const lista = await listarAvisosAcceso(a.sb, a.t.tenantId)
    if (!lista.ok) return NextResponse.json({ error: lista.error }, { status: 500 })
    return NextResponse.json(cuerpoAvisos(lista))
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

export async function POST(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const a = await autorizado(tenant)
    if ('error' in a) return a.error
    const resultado = await reintentarAvisosTenant(a.sb, a.t.tenantId)
    const lista = await listarAvisosAcceso(a.sb, a.t.tenantId)
    if (!lista.ok) return NextResponse.json({ error: lista.error }, { status: 500 })
    return NextResponse.json({ ...cuerpoAvisos(lista), resultado })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
