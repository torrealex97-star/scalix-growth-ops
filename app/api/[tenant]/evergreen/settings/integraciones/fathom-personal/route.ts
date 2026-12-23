import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import {
  borrarConexionPersonal,
  esTablaInexistente,
  guardarConexionPersonal,
  leerConexionPersonal,
  listarConexionesPersonales,
  sincronizarConexionPersonal,
} from '@/lib/fathom/conexion-personal'
import { leerCoberturaFathom } from '@/lib/fathom/cobertura'

export const runtime = 'nodejs'
export const maxDuration = 60

function svc(): SupabaseClient {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

async function requireAdmin(
  tenantSlug: string
): Promise<{ ok: true; tenantId: string } | { ok: false; res: NextResponse }> {
  const t = await requireTenant(tenantSlug)
  if ('error' in t) return { ok: false, res: t.error }
  if (t.role !== 'admin' && t.role !== 'director') {
    return { ok: false, res: NextResponse.json({ error: 'No autorizado' }, { status: 403 }) }
  }
  return { ok: true, tenantId: t.tenantId }
}

async function leerFilas(sb: SupabaseClient, tenantId: string) {
  try {
    return await listarConexionesPersonales(sb, tenantId)
  } catch (e) {
    const message = e instanceof Error ? e.message : 'No se pudieron leer las conexiones'
    if (esTablaInexistente(message)) return []
    throw e
  }
}

async function leerCoberturaSegura(sb: SupabaseClient, tenantId: string) {
  try {
    return await leerCoberturaFathom(sb, tenantId)
  } catch (e) {
    console.warn('[fathom-personal] no se pudo calcular la cobertura:', e instanceof Error ? e.message : e)
    return null
  }
}

/** GET — todas las conexiones personales + closers/equipo sin conectar + cobertura por mes. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireAdmin(tenant)
  if (!auth.ok) return auth.res
  const sb = svc()
  try {
    const [filas, cobertura] = await Promise.all([leerFilas(sb, auth.tenantId), leerCoberturaSegura(sb, auth.tenantId)])
    return NextResponse.json({ filas, cobertura })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'No se pudieron leer las conexiones de Fathom' },
      { status: 500 }
    )
  }
}

/** POST — admin/director conecta o reemplaza la clave de un usuario listado (la clave va cifrada). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireAdmin(tenant)
  if (!auth.ok) return auth.res
  const body = (await req.json().catch(() => ({}))) as { userId?: string; apiKey?: string }
  const userId = String(body.userId ?? '').trim()
  if (!userId) return NextResponse.json({ error: 'Falta indicar el usuario' }, { status: 400 })

  const sb = svc()
  try {
    const filas = await leerFilas(sb, auth.tenantId)
    if (!filas.some((f) => f.userId === userId)) {
      return NextResponse.json({ error: 'Usuario no válido para esta subcuenta' }, { status: 404 })
    }
    const guardada = await guardarConexionPersonal(sb, auth.tenantId, userId, String(body.apiKey ?? ''))
    if (!guardada.ok) {
      return NextResponse.json(
        { error: guardada.error, codigo: guardada.codigo },
        { status: guardada.codigo === 'vacia' ? 400 : 422 }
      )
    }
    // Primera pasada acotada al dueño de la conexión. Si falla o se corta, la clave ya está guardada
    // y el cron continúa.
    try {
      const conexion = await leerConexionPersonal(sb, auth.tenantId, userId)
      if (conexion) {
        await sincronizarConexionPersonal(sb, conexion, {
          paginas: 1,
          porPagina: 25,
          deadlineMs: Date.now() + 20_000,
        })
      }
    } catch {
      // La conexión guardada y su estado los lee la siguiente carga.
    }
    const [nuevasFilas, cobertura] = await Promise.all([
      leerFilas(sb, auth.tenantId),
      leerCoberturaSegura(sb, auth.tenantId),
    ])
    return NextResponse.json({ ok: true, filas: nuevasFilas, cobertura })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'No se pudo guardar la conexión de Fathom' },
      { status: 500 }
    )
  }
}

/** DELETE — admin/director desconecta la cuenta personal de un usuario listado. */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireAdmin(tenant)
  if (!auth.ok) return auth.res
  const { searchParams } = new URL(req.url)
  const userId = String(searchParams.get('userId') ?? '').trim()
  if (!userId) return NextResponse.json({ error: 'Falta indicar el usuario' }, { status: 400 })
  const sb = svc()
  try {
    const filas = await leerFilas(sb, auth.tenantId)
    if (!filas.some((f) => f.userId === userId)) {
      return NextResponse.json({ error: 'Usuario no válido para esta subcuenta' }, { status: 404 })
    }
    await borrarConexionPersonal(sb, auth.tenantId, userId)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'No se pudo desconectar Fathom' },
      { status: 500 }
    )
  }
}
