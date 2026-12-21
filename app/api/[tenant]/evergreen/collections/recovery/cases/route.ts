import { NextRequest, NextResponse } from 'next/server'
import { cliente, crearCaso, transitarCaso } from '@/lib/recovery/servidor'
import { autorizarRecobro, errorJson } from '@/lib/recovery/ruta'

export const runtime = 'nodejs'
export const maxDuration = 30

// Acciones de un caso: crear (desde una deuda vencida), revisar (borrador → revisado) y cerrar.
// El envío y el resultado de la agencia pasan por exportación e importación CSV, no por aquí.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const auth = await autorizarRecobro(tenant)
    if ('error' in auth) return auth.error
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const accion = body.accion
    const sb = cliente()
    if (accion === 'crear') {
      const caso = await crearCaso(sb, auth.tenantId, auth.userId, body)
      return NextResponse.json(caso, { status: 201 })
    }
    if (accion === 'revisar' || accion === 'cerrar') {
      const caseId = typeof body.caseId === 'string' ? body.caseId : ''
      const nota = typeof body.nota === 'string' ? body.nota : null
      const res = await transitarCaso(
        sb,
        auth.tenantId,
        auth.userId,
        caseId,
        accion === 'revisar' ? 'revisado' : 'cerrado',
        nota
      )
      return NextResponse.json(res)
    }
    return NextResponse.json({ error: 'Acción no válida.' }, { status: 400 })
  } catch (e) {
    return errorJson(e, 'la acción del caso')
  }
}
