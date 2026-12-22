import { NextRequest, NextResponse } from 'next/server'
import { cliente, importarResultados } from '@/lib/recovery/servidor'
import { autorizarRecobro, errorJson } from '@/lib/recovery/ruta'

export const runtime = 'nodejs'
export const maxDuration = 30

// Vista previa (aplicar:false) y aplicación (aplicar:true) del CSV que devuelve la agencia.
// Solo se escriben las filas sin error, sin cambio pendiente y con transición válida.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const auth = await autorizarRecobro(tenant)
    if ('error' in auth) return auth.error
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const res = await importarResultados(cliente(), auth.tenantId, auth.userId, body)
    return NextResponse.json(res, { headers: { 'Cache-Control': 'no-store' } })
  } catch (e) {
    return errorJson(e, 'la importación del resultado')
  }
}
