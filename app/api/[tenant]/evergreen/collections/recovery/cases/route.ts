import { NextRequest, NextResponse } from 'next/server'
import { cliente, crearCaso, ErrorRecobro, transitarCaso } from '@/lib/recovery/servidor'
import { pausarAccesoCaso, restaurarAccesoCaso } from '@/lib/recovery/acceso'
import { autorizarRecobro, errorJson } from '@/lib/recovery/ruta'

export const runtime = 'nodejs'
export const maxDuration = 30

// Acciones de un caso: crear (desde una deuda vencida), revisar (borrador → revisado), cerrar y
// pausar/restaurar el acceso al curso (flujo canónico de GHL). El envío y el resultado de la agencia
// pasan por exportación e importación CSV/API, no por aquí.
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
    if (accion === 'pausar_acceso' || accion === 'restaurar_acceso') {
      const caseId = typeof body.caseId === 'string' ? body.caseId.trim() : ''
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(caseId)) {
        return NextResponse.json({ error: 'Caso no válido.' }, { status: 400 })
      }
      const res =
        accion === 'pausar_acceso'
          ? await pausarAccesoCaso(sb, auth.tenantId, auth.userId, caseId, { manual: true })
          : await restaurarAccesoCaso(sb, auth.tenantId, auth.userId, caseId, { manual: true })
      if (res.estado === 'error') {
        throw new ErrorRecobro(
          res.motivo || 'No se pudo cambiar el acceso al curso.',
          res.motivo?.includes('webhook') ? 503 : 502
        )
      }
      return NextResponse.json(res)
    }
    return NextResponse.json({ error: 'Acción no válida.' }, { status: 400 })
  } catch (e) {
    return errorJson(e, 'la acción del caso')
  }
}
