import { NextRequest, NextResponse } from 'next/server'
import { conexionDeCabecera, leerClientes, sbConexiones } from '@/lib/conexiones-app/servidor'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * API para otras apps: estado de acceso de los clientes de UNA subcuenta, la de la clave. Solo lectura.
 * `Authorization: Bearer gops_…` (se crea en Configuración → Conectar otra app). Guía: docs/CONEXIONES_APP.md.
 */
export async function GET(request: NextRequest) {
  const sb = sbConexiones()
  try {
    const conexion = await conexionDeCabecera(sb, request.headers.get('authorization'))
    if (!conexion) {
      return NextResponse.json(
        { error: 'Clave no válida o revocada' },
        { status: 401, headers: { ...NO_STORE, 'WWW-Authenticate': 'Bearer realm="conexiones"' } }
      )
    }
    return NextResponse.json(await leerClientes(sb, conexion), { headers: NO_STORE })
  } catch (error) {
    console.error('[conexiones-app]', error instanceof Error ? error.message : error)
    return NextResponse.json(
      { error: 'No se pudo leer la lista completa. No cambies ningún acceso con esta respuesta y vuelve a probar.' },
      { status: 503, headers: { ...NO_STORE, 'Retry-After': '300' } }
    )
  }
}
