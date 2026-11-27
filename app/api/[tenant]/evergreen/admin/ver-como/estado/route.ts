import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { abrirTicket, cookieNombre } from '@/lib/auth/ver-como'

export const runtime = 'nodejs'

// GET — estado del modo "ver como" para ESTA subcuenta. El ticket es httpOnly: el navegador no
// puede leer su contenido, así que el banner pregunta aquí. Solo expone lo que el banner pinta
// (nombre, email, caducidad) — jamás tokens. Requiere sesión en la subcuenta (cualquier miembro
// la puede llamar: solo contesta "activo: false" si no hay modo). Además informa si el QUE
// LLAMA es super admin, para pintar los botones "Ver como" sin una llamada extra.
export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  // Un fallo de lectura NO es «no hay modo ver como»: el banner es la ÚNICA salida de una sesión
  // ajena, así que se devuelve el error tal cual (500/401/403) y el cliente CONSERVA el banner que
  // ya tenía en vez de borrarlo. Antes, un corte de red hacía desaparecer la salida de "ver como".
  if ('error' in auth) return auth.error

  const t = abrirTicket(req.cookies.get(cookieNombre())?.value)
  const activo = t.ok && t.ticket.tenant === tenant
  return NextResponse.json({
    activo,
    superadmin: auth.isSuperAdmin,
    ...(activo ? { nombre: t.ticket.objetivo.nombre, email: t.ticket.objetivo.email, expira: t.ticket.exp } : {}),
  })
}
