import { NextRequest, NextResponse } from 'next/server'
import { cliente, crearAgencia } from '@/lib/recovery/servidor'
import { autorizarRecobro, errorJson } from '@/lib/recovery/ruta'

export const runtime = 'nodejs'
export const maxDuration = 30

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const auth = await autorizarRecobro(tenant)
    if ('error' in auth) return auth.error
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const agencia = await crearAgencia(cliente(), auth.tenantId, auth.userId, body)
    return NextResponse.json({ agencia }, { status: 201 })
  } catch (e) {
    return errorJson(e, 'la creación de la agencia')
  }
}
