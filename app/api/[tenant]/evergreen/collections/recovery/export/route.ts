import { NextRequest, NextResponse } from 'next/server'
import { cliente, exportarCasos } from '@/lib/recovery/servidor'
import { autorizarRecobro, errorJson } from '@/lib/recovery/ruta'

export const runtime = 'nodejs'
export const maxDuration = 30

// Marca los casos revisados como enviados y devuelve el CSV en la respuesta (el archivo lo descarga
// la pantalla). GET no escribe; por eso es POST.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const auth = await autorizarRecobro(tenant)
    if ('error' in auth) return auth.error
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const res = await exportarCasos(cliente(), auth.tenantId, auth.userId, body)
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return errorJson(e, 'la exportación')
  }
}
