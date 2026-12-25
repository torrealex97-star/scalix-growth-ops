import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { hashDeClave, nuevaClave } from '@/lib/conexiones-app/clave'
import { leerClientes, sbConexiones } from '@/lib/conexiones-app/servidor'

export const runtime = 'nodejs'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const COLUMNAS = 'id, nombre, clave_final, producto_ids, creada_at, ultimo_uso_at'
const fallo = (error: string, status: number) => NextResponse.json({ error }, { status })

async function administrador(params: Promise<{ tenant: string }>) {
  const t = await requireTenant((await params).tenant)
  if ('error' in t) return t
  if (!t.administraTenant) return { error: fallo('Solo quien administra la subcuenta puede conectar otra app.', 403) }
  return t
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const t = await administrador(params)
  if ('error' in t) return t.error
  const sb = sbConexiones()
  const [conexiones, productos] = await Promise.all([
    sb
      .from('conexiones_app')
      .select(COLUMNAS)
      .eq('tenant_id', t.tenantId)
      .is('revocada_at', null)
      .order('creada_at', { ascending: false })
      .limit(50),
    sb.from('products').select('id, name').eq('tenant_id', t.tenantId).order('name').limit(200),
  ])
  if (conexiones.error) return fallo(`No se pudieron leer las conexiones: ${conexiones.error.message}`, 500)
  if (productos.error) return fallo(`No se pudieron leer los productos: ${productos.error.message}`, 500)
  const origen = req.nextUrl.origin
  return NextResponse.json(
    {
      conexiones: conexiones.data,
      productos: productos.data,
      api: `${origen}/api/conexiones/clientes`,
      mcp: `${origen}/api/mcp`,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const t = await administrador(params)
  if ('error' in t) return t.error
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const sb = sbConexiones()

  if (body?.action === 'probar') {
    // Lo mismo que recibirá la otra app, en recuentos: así se comprueba antes de dar la clave.
    try {
      const { clientes, sin_email } = await leerClientes(sb, {
        id: '',
        tenant_id: t.tenantId,
        producto_ids: null,
        ultimo_uso_at: null,
      })
      const recuento: Record<string, number> = {}
      for (const c of clientes) recuento[c.estado] = (recuento[c.estado] ?? 0) + 1
      return NextResponse.json({ total: clientes.length, sin_email, recuento })
    } catch (error) {
      return fallo(error instanceof Error ? error.message : 'No se pudo leer la lista', 503)
    }
  }

  if (body?.action === 'revocar') {
    if (typeof body.id !== 'string' || !UUID.test(body.id)) return fallo('Falta la conexión', 400)
    const { data, error } = await sb
      .from('conexiones_app')
      .update({ revocada_at: new Date().toISOString() })
      .eq('id', body.id)
      .eq('tenant_id', t.tenantId)
      .is('revocada_at', null)
      .select('id')
    if (error) return fallo(`No se pudo revocar: ${error.message}`, 500)
    if (!data?.length) return fallo('Conexión no encontrada', 404)
    await auditar(sb, t, body.id, 'conexion_app_revocada')
    return NextResponse.json({ ok: true })
  }

  if (body?.action !== 'crear') return fallo('Acción no soportada', 400)
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : ''
  if (!nombre || nombre.length > 80) return fallo('Pon un nombre de hasta 80 caracteres.', 400)
  const pedidos = Array.isArray(body.producto_ids) ? [...new Set(body.producto_ids)] : []
  if (pedidos.some((id) => typeof id !== 'string' || !UUID.test(id))) return fallo('Producto no válido', 400)
  if (pedidos.length) {
    const { count, error } = await sb
      .from('products')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', t.tenantId)
      .in('id', pedidos as string[])
    if (error) return fallo(`No se pudieron comprobar los productos: ${error.message}`, 500)
    if (count !== pedidos.length) return fallo('Ese producto no es de esta subcuenta', 400)
  }
  const clave = nuevaClave()
  const { data, error } = await sb
    .from('conexiones_app')
    .insert({
      tenant_id: t.tenantId,
      nombre,
      clave_hash: hashDeClave(clave),
      clave_final: clave.slice(-4),
      producto_ids: pedidos.length ? pedidos : null,
      creada_por: t.userId,
    })
    .select(COLUMNAS)
    .single()
  if (error) return fallo(`No se pudo crear la conexión: ${error.message}`, 500)
  await auditar(sb, t, data.id, 'conexion_app_creada')
  // Única vez que sale la clave: en la base solo queda su huella.
  return NextResponse.json({ conexion: data, clave }, { status: 201, headers: { 'Cache-Control': 'no-store' } })
}

async function auditar(
  sb: ReturnType<typeof sbConexiones>,
  t: { tenantId: string; userId: string },
  id: string,
  action: string
) {
  const { error } = await sb.from('audit_logs').insert({
    tenant_id: t.tenantId,
    actor_user_id: t.userId,
    entity_type: 'conexion_app',
    entity_id: id,
    action,
    new_values: {},
  })
  if (error) console.error('[conexiones-app] no se pudo registrar audit_logs:', error.message)
}
