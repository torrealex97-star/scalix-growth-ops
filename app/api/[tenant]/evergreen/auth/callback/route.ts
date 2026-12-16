import { createServerClient } from '@supabase/ssr'
import { rutaInternaSegura } from '@/lib/security/redirect'
import { cookies } from 'next/headers'
import { NextRequest, NextResponse } from 'next/server'
import type { EmailOtpType } from '@supabase/supabase-js'

// Callback de enlaces de email (invitación, recuperación, confirmación).
// Soporta AMBOS flujos de Supabase:
//   - PKCE:  ?code=...            → exchangeCodeForSession
//   - OTP:   ?token_hash=&type=   → verifyOtp  (invite / recovery / signup / email)
export async function GET(request: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const { searchParams, origin } = new URL(request.url)
    const code = searchParams.get('code')
    const tokenHash = searchParams.get('token_hash')
    const type = (searchParams.get('type') as EmailOtpType | null) ?? undefined
    // Solo rutas de esta app: `next` llega por la URL y `${origin}${next}` era una redirección abierta.
    const next = rutaInternaSegura(searchParams.get('next'), `/${tenant}/dashboard`)

    const cookieStore = await cookies()
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll()
          },
          setAll(cookiesToSet: { name: string; value: string; options?: Parameters<typeof cookieStore.set>[2] }[]) {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options))
          },
        },
      }
    )

    let ok = false
    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code)
      ok = !error
    } else if (tokenHash && type) {
      const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
      ok = !error
    }

    if (ok) {
      // OAuth autentica la identidad, no concede acceso a una subcuenta. La consulta pasa por RLS:
      // solo devuelve fila para miembros de este tenant o superadmins de plataforma.
      const { data: tenantRow, error: tenantError } = await supabase
        .from('tenants')
        .select('id, status')
        .eq('slug', tenant)
        .maybeSingle()
      // Un fallo de lectura NO es «no tienes acceso»: antes se cerraba la sesión recién creada y se
      // culpaba a los permisos. Se deja la sesión y se pide reintentar.
      if (tenantError) {
        return NextResponse.redirect(`${origin}/${tenant}/login?error=access_check_failed`)
      }
      if (!tenantRow || tenantRow.status !== 'active') {
        await supabase.auth.signOut()
        return NextResponse.redirect(`${origin}/${tenant}/login?error=no_tenant_access`)
      }
      return NextResponse.redirect(`${origin}${next}`)
    }
    // Un enlace de EMAIL (invitación/recuperación) que falla es un enlace caducado o ya usado: no es Google.
    // Distinguirlo permite decirle a la persona qué hacer en vez de culpar a un proveedor que no intervino.
    const motivo = tokenHash && !code ? 'enlace_caducado' : 'auth_callback_failed'
    return NextResponse.redirect(`${origin}/${tenant}/login?error=${motivo}`)
  } catch (err) {
    console.error('[api/auth/callback GET]', err)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}
