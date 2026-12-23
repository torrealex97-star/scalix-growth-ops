import { NextRequest, NextResponse } from 'next/server'
import { cliente, listarRecobro } from '@/lib/recovery/servidor'
import { autorizarRecobro, errorJson } from '@/lib/recovery/ruta'

export const runtime = 'nodejs'
export const maxDuration = 30

// Estado completo de la pestaña Recobro: agencias, casos y deudas vencidas elegibles.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const auth = await autorizarRecobro(tenant, { escritura: false })
    if ('error' in auth) return auth.error
    const hoy = new Date().toISOString().slice(0, 10)
    const datos = await listarRecobro(cliente(), auth.tenantId, hoy)
    return NextResponse.json(datos, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return errorJson(e, 'la carga de recobro')
  }
}
