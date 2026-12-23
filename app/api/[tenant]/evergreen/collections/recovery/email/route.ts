import { NextRequest, NextResponse } from 'next/server'
import { cliente } from '@/lib/recovery/servidor'
import { enviarInformeAgencia } from '@/lib/recovery/correo'
import { autorizarRecobro, errorJson } from '@/lib/recovery/ruta'

export const runtime = 'nodejs'
export const maxDuration = 30

// Envío manual del informe CSV por correo a una agencia con canal 'email'. Marca los casos como
// enviados; si el envío falla, los devuelve a revisado.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const auth = await autorizarRecobro(tenant)
    if ('error' in auth) return auth.error
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const res = await enviarInformeAgencia(cliente(), auth.tenantId, auth.userId, body.agencyId)
    return NextResponse.json(res, { status: 200 })
  } catch (e) {
    return errorJson(e, 'el envío del informe por correo')
  }
}
