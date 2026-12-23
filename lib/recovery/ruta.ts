import { NextResponse } from 'next/server'
import { requirePantalla } from '@/lib/auth/requirePantalla'

// Autorización común de las rutas de recobro: la pantalla de Morosidad manda (mismos roles que la
// ven: admin, director, manager y cobros; gestoría solo lectura). El super admin y quien administra
// la subcuenta entran siempre.

const LECTURA = ['admin', 'director', 'manager', 'cobros', 'gestoria', 'super_admin']
const ESCRITURA = ['admin', 'director', 'manager', 'cobros', 'super_admin']

export async function autorizarRecobro(
  tenant: string,
  opts: { escritura?: boolean } = { escritura: true }
): Promise<{ userId: string; tenantId: string } | { error: NextResponse }> {
  const sesion = await requirePantalla(tenant, '/finanzas/morosidad')
  if ('error' in sesion) return sesion
  const permitidos = opts.escritura === false ? LECTURA : ESCRITURA
  if (!sesion.isSuperAdmin && !sesion.administraTenant && !permitidos.includes(sesion.role ?? '')) {
    return {
      error: NextResponse.json({ error: 'No tienes permiso para esta acción de recobro.' }, { status: 403 }),
    }
  }
  return { userId: sesion.userId, tenantId: sesion.tenantId }
}

export function errorJson(e: unknown, contexto: string): NextResponse {
  const status = typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : 500
  const mensaje =
    e instanceof Error && status < 500 ? e.message : `No se pudo completar ${contexto}. Inténtalo de nuevo.`
  if (status >= 500) console.error(`[recobro] ${contexto}:`, e)
  return NextResponse.json({ error: mensaje }, { status })
}
