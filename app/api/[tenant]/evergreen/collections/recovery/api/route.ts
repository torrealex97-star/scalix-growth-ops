import { NextRequest, NextResponse } from 'next/server'
import { cliente } from '@/lib/recovery/servidor'
import { exportarCasosApi, sincronizarEstadoApi } from '@/lib/recovery/api-servidor'
import { autorizarRecobro, errorJson } from '@/lib/recovery/ruta'

export const runtime = 'nodejs'
export const maxDuration = 30

// Canal API de recobro: exportar los casos revisados de una agencia y sincronizar el estado de los
// casos abiertos. Requiere RECOBROS_API_ACTIVA en Integraciones (apagado por defecto).
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const auth = await autorizarRecobro(tenant)
    if ('error' in auth) return auth.error
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const sb = cliente()
    if (body.accion === 'exportar') {
      const res = await exportarCasosApi(sb, auth.tenantId, auth.userId, body.agencyId)
      return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (body.accion === 'sincronizar') {
      const res = await sincronizarEstadoApi(sb, auth.tenantId, auth.userId, body.agencyId)
      return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } })
    }
    return NextResponse.json({ error: 'Acción no válida (exportar o sincronizar).' }, { status: 400 })
  } catch (e) {
    return errorJson(e, 'la acción por API de recobro')
  }
}
