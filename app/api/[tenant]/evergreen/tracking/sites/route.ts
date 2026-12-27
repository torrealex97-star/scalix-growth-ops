import { NextRequest, NextResponse } from 'next/server'
import { createClient as createSupabaseClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import { createClient } from '@/lib/supabase/server'
import { newPublicKey } from '@/lib/tracking/ingest'
import { TIPOS_EVENTO, origenDe, slugDe } from '@/lib/tracking/sitios'

export const runtime = 'nodejs'

// Escrituras en tracking_sites: la migración define RLS restrictiva y SIN policy de INSERT/UPDATE a
// propósito — los sites se gestionan server-side tras autorizar por rol (requireTenant +
// administraTenant). Lecturas: cliente autenticado (policy tracking_sites_read). El helper devuelve
// null si falta la clave de servicio (local sin secretos) para dar un 500 claro en vez de un crash
// del constructor.
function serviceSb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key) return null
  return createSupabaseClient(url, key, { auth: { persistSession: false } })
}

/** Dominios limpios y sin repetir. `error` si alguno no es una dirección: guardarlo dejaría la web sin medir. */
function dominios(lista: unknown[]): { origenes: string[] } | { error: string } {
  const origenes = new Set<string>()
  for (const bruto of lista) {
    if (!String(bruto).trim()) continue
    const o = origenDe(String(bruto))
    if (!o) return { error: `«${String(bruto).trim().slice(0, 80)}» no es un dominio válido. Ejemplo: midominio.com` }
    origenes.add(o)
  }
  return { origenes: [...origenes].slice(0, 20) }
}

// GET: webs de la subcuenta + datos REALES (24 h, 7 días, por tipo, último recibido). Se cuenta en la base de datos
// (`head`): antes se descargaban las filas y, pasadas las 1.000 del tope de lectura, el número salía corto.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const sb = await createClient()
    const { data: sites, error } = await sb
      .from('tracking_sites')
      .select('id, slug, name, public_key, allowed_origins, allow_localhost, tracking_enabled, created_at')
      .eq('tenant_id', t.tenantId)
      .order('created_at', { ascending: true })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString()
    const [dia, semana] = [hace(24), hace(168)]
    const crudos = (siteId: string, desde: string) =>
      sb
        .from('raw_events')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', t.tenantId)
        .eq('site_id', siteId)
        .gte('received_at', desde)
    const n = (r: { count: number | null; error: unknown }) => (r.error ? null : (r.count ?? 0))

    const [filas, porTipo] = await Promise.all([
      Promise.all(
        (sites ?? []).map(async (s) => {
          const [d, w, e, u] = await Promise.all([
            crudos(s.id, dia),
            crudos(s.id, semana),
            crudos(s.id, dia).eq('processing_status', 'rejected'),
            sb
              .from('raw_events')
              .select('received_at')
              .eq('tenant_id', t.tenantId)
              .eq('site_id', s.id)
              .order('received_at', { ascending: false })
              .limit(1),
          ])
          return {
            ...s,
            events24h: n(d),
            events7d: n(w),
            errors24h: n(e),
            lastEventAt: u.data?.[0]?.received_at ?? null,
          }
        })
      ),
      sites?.length
        ? Promise.all(
            TIPOS_EVENTO.map(async ({ id }) => ({
              id,
              total: n(
                await sb
                  .from('canonical_events')
                  .select('id', { count: 'exact', head: true })
                  .eq('tenant_id', t.tenantId)
                  .eq('event_name', id)
                  .gte('occurred_at', semana)
                  .not('site_id', 'is', null)
              ),
            }))
          )
        : [],
    ])
    return NextResponse.json({ sites: filas, porTipo })
  } catch (err) {
    console.error('[api/tracking/sites GET]', err)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}

// POST: crear site (slug, nombre, orígenes autorizados). La clave pública la genera el servidor.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    if (!t.administraTenant) {
      return NextResponse.json({ error: 'Solo dirección puede gestionar sitios de tracking' }, { status: 403 })
    }

    const body = (await req.json().catch(() => ({}))) as {
      slug?: string
      name?: string
      allowed_origins?: string[]
      allow_localhost?: boolean
    }
    const name = (body.name ?? '').trim()
    // El identificador es interno: si no llega, sale del nombre.
    const slug = (body.slug ?? '').trim().toLowerCase() || `${slugDe(name)}-${crypto.randomUUID().slice(0, 4)}`
    if (!/^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(slug)) {
      return NextResponse.json({ error: 'Slug inválido (minúsculas, números y guiones)' }, { status: 400 })
    }
    if (!name) return NextResponse.json({ error: 'Falta el nombre' }, { status: 400 })
    const d = dominios(body.allowed_origins ?? [])
    if ('error' in d) return NextResponse.json({ error: d.error }, { status: 400 })

    const sb = serviceSb()
    if (!sb)
      return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY no configurada en este entorno' }, { status: 500 })
    const { data, error } = await sb
      .from('tracking_sites')
      .insert({
        tenant_id: t.tenantId,
        slug,
        name,
        public_key: newPublicKey(),
        allowed_origins: d.origenes,
        allow_localhost: !!body.allow_localhost,
        // Arranca APAGADO (migración): activar es una decisión consciente en el toggle.
        tracking_enabled: false,
      })
      .select('id, slug, name, public_key, tracking_enabled')
      .single()
    if (error) {
      if (error.code === '23505') {
        return NextResponse.json({ error: 'Ya existe un sitio con ese slug' }, { status: 409 })
      }
      return NextResponse.json({ error: error.message }, { status: 500 })
    }
    return NextResponse.json({ site: data }, { status: 201 })
  } catch (err) {
    console.error('[api/tracking/sites POST]', err)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}

// PATCH: encender o apagar, nombre y dominios.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    if (!t.administraTenant) {
      return NextResponse.json({ error: 'Solo dirección puede gestionar sitios de tracking' }, { status: 403 })
    }

    const body = (await req.json().catch(() => ({}))) as {
      id?: string
      name?: string
      tracking_enabled?: boolean
      allowed_origins?: string[]
      allow_localhost?: boolean
    }
    if (!body.id) return NextResponse.json({ error: 'Falta el id del sitio' }, { status: 400 })

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (typeof body.tracking_enabled === 'boolean') patch.tracking_enabled = body.tracking_enabled
    if (Array.isArray(body.allowed_origins)) {
      const d = dominios(body.allowed_origins)
      if ('error' in d) return NextResponse.json({ error: d.error }, { status: 400 })
      patch.allowed_origins = d.origenes
    }
    if (typeof body.name === 'string') {
      const nombre = body.name.trim().slice(0, 80)
      if (!nombre) return NextResponse.json({ error: 'Falta el nombre' }, { status: 400 })
      patch.name = nombre
    }
    if (typeof body.allow_localhost === 'boolean') patch.allow_localhost = body.allow_localhost

    const sb = serviceSb()
    if (!sb)
      return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY no configurada en este entorno' }, { status: 500 })
    const { error } = await sb.from('tracking_sites').update(patch).eq('id', body.id).eq('tenant_id', t.tenantId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ ok: true })
  } catch (err) {
    console.error('[api/tracking/sites PATCH]', err)
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 })
  }
}
