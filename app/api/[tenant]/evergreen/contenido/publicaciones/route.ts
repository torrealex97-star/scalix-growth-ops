import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { requireTenant } from '@/lib/auth/requireTenant'
import {
  avanzarPublicacion,
  conexiones,
  cuentaDeInstagram,
  marcarPieza,
  pegaAntesDeAprobar,
} from '@/lib/content/publicaciones'
import {
  leerAprobacion,
  NOMBRE_RED,
  redLibre,
  ROLES_APRUEBAN,
  ROLES_VEN_PUBLICACIONES,
  ultimaPorRed,
  type Red,
} from '@/lib/content/publicar'

export const runtime = 'nodejs'
export const maxDuration = 60

// Aprobar y publicar una pieza. La tabla no admite escrituras desde el navegador: aquí se comprueba quién aprueba.
//
// GET  ?pieza=… → estado de cada red, qué cuentas hay conectadas y si esta persona puede aprobar.
// POST { pieza, accion: 'aprobar' | 'seguir' | 'cancelar' | 'aclarar', … }

const svc = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const no = (error: string, status = 400) => NextResponse.json({ error }, { status })

async function piezaDe(sb: SupabaseClient, tenantId: string, id: unknown) {
  if (typeof id !== 'string' || !UUID.test(id)) return null
  const { data, error } = await sb
    .from('content_items')
    .select('id, content_type, video_url, video_thumbnail_url')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

async function filasDe(sb: SupabaseClient, tenantId: string, piezaId: string) {
  const { data, error } = await sb
    .from('publicaciones_contenido')
    .select(
      'id, red, estado, programada_at, publicada_at, enlace, aviso, reservada_hasta, aprobada:users!aprobada_por(full_name)'
    )
    .eq('tenant_id', tenantId)
    .eq('content_item_id', piezaId)
    .order('aprobada_at', { ascending: false })
    .limit(20)
  if (error) throw new Error(error.message)
  return ultimaPorRed(data ?? [])
}

const vista = (filas: Awaited<ReturnType<typeof filasDe>>) =>
  filas.map(({ reservada_hasta: _, aprobada, ...f }) => ({
    ...f,
    aprobada_por: (aprobada as unknown as { full_name: string | null } | null)?.full_name ?? null,
  }))

/** La primera publicación real de una subcuenta la aprueba administración: se estrena la conexión con las cuentas. */
async function faltaEstreno(sb: SupabaseClient, tenantId: string): Promise<boolean> {
  const { data, error } = await sb
    .from('publicaciones_contenido')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('estado', 'publicada')
    .limit(1)
  if (error) throw new Error(error.message)
  return !data?.length
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  if (!auth.role || !ROLES_VEN_PUBLICACIONES.includes(auth.role)) return no('No autorizado', 403)
  const sb = svc()
  try {
    const pieza = await piezaDe(sb, auth.tenantId, req.nextUrl.searchParams.get('pieza'))
    if (!pieza) return no('No se encuentra la pieza', 404)
    const [filas, estreno, env, google] = await Promise.all([
      filasDe(sb, auth.tenantId, pieza.id),
      faltaEstreno(sb, auth.tenantId),
      conexiones.env(auth.tenantId),
      sb
        .from('google_oauth_connections')
        .select('google_email')
        .eq('tenant_id', auth.tenantId)
        .eq('provider', 'youtube_publish')
        .eq('status', 'conectada')
        .maybeSingle(),
    ])
    if (google.error) throw new Error(google.error.message)
    const aprueba = ROLES_APRUEBAN.includes(auth.role)
    const instagram = !!cuentaDeInstagram(env)
    return NextResponse.json({
      publicaciones: vista(filas),
      video: pieza.video_url,
      miniatura: pieza.video_thumbnail_url,
      puede: aprueba && (!estreno || auth.role === 'admin'),
      motivo: !aprueba ? 'rol' : estreno && auth.role !== 'admin' ? 'estreno' : null,
      cuentas: {
        instagram: { conectada: instagram, nombre: instagram ? env.IG_HANDLE || null : null },
        youtube: { conectada: !!google.data, nombre: google.data?.google_email ?? null },
      },
    })
  } catch (e) {
    console.error('[contenido/publicaciones GET]', e instanceof Error ? e.message : e)
    return no('No se pudo cargar la publicación', 500)
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const plazo = Date.now() + 30_000
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  if (!auth.role || !ROLES_VEN_PUBLICACIONES.includes(auth.role)) return no('No autorizado', 403)
  const cuerpo = (await req.json().catch(() => ({}))) as Record<string, unknown>
  const { accion } = cuerpo
  // «seguir» solo empuja lo que ya aprobó otra persona; todo lo demás es decidir.
  if (accion !== 'seguir' && !ROLES_APRUEBAN.includes(auth.role))
    return no('Lo aprueba administración, dirección, manager o marketing.', 403)
  const sb = svc()
  try {
    const pieza = await piezaDe(sb, auth.tenantId, cuerpo.pieza)
    if (!pieza) return no('No se encuentra la pieza', 404)
    const filas = await filasDe(sb, auth.tenantId, pieza.id)

    if (accion === 'aprobar') {
      if (auth.role !== 'admin' && (await faltaEstreno(sb, auth.tenantId)))
        return no('La primera publicación la aprueba administración.', 403)
      const a = leerAprobacion(cuerpo, pieza.content_type, new Date())
      if ('error' in a) return no(a.error)
      if (!pieza.video_url) return no('Falta subir el vídeo terminado.')
      // Se aprueba lo que se ha visto en pantalla: si alguien cambió el vídeo mientras, hay que volver a mirarlo.
      if (cuerpo.video !== pieza.video_url) return no('El vídeo ha cambiado. Míralo de nuevo antes de aprobar.', 409)
      const ocupada = a.redes.find((r) => !redLibre(filas.find((f) => f.red === r)))
      if (ocupada) return no(`Esta pieza ya está en marcha en ${NOMBRE_RED[ocupada]}.`, 409)
      const pega = await pegaAntesDeAprobar(sb, auth.tenantId, a.redes, pieza.video_url)
      if (pega) return no(pega)
      const { error } = await sb.from('publicaciones_contenido').insert(
        a.redes.map((red) => ({
          tenant_id: auth.tenantId,
          content_item_id: pieza.id,
          red,
          video_url: pieza.video_url,
          titulo: red === 'youtube' ? a.titulo : null,
          texto: a.texto,
          programada_at: a.cuando.toISOString(),
          aprobada_por: auth.userId,
        }))
      )
      if (error?.code === '23505') return no('Otra persona acaba de aprobar esta pieza.', 409)
      if (error) throw new Error(error.message)
    } else if (accion === 'seguir') {
      await Promise.all(
        filas
          .filter((f) => f.estado === 'programada' || f.estado === 'enviando')
          .map((f) => avanzarPublicacion(sb, f.id, plazo))
      )
    } else if (accion === 'cancelar') {
      const { data, error } = await sb
        .from('publicaciones_contenido')
        .update({ estado: 'cancelada', aviso: null })
        .eq('tenant_id', auth.tenantId)
        .eq('content_item_id', pieza.id)
        .eq('estado', 'programada')
        .in(
          'red',
          Object.keys(NOMBRE_RED).filter((r) => r === cuerpo.red)
        )
        .select('id')
      if (error) throw new Error(error.message)
      if (!data?.length) return no('Ya no se puede cancelar: ha empezado a publicarse.', 409)
    } else if (accion === 'aclarar') {
      const f = filas.find((x) => x.red === cuerpo.red && x.estado === 'dudosa')
      if (!f) return no('Esta publicación ya está aclarada.', 409)
      const salio = cuerpo.salio === true
      const enlace = enlaceDeRed(f.red as Red, cuerpo.enlace)
      if (salio && !enlace) return no(`Pega el enlace de ${NOMBRE_RED[f.red as Red]}.`)
      const { data, error } = await sb
        .from('publicaciones_contenido')
        .update(
          salio
            ? { estado: 'publicada', enlace, aviso: null, publicada_at: new Date().toISOString() }
            : { estado: 'fallida', aviso: 'Comprobado: no salió.' }
        )
        .eq('id', f.id)
        .eq('estado', 'dudosa')
        .select('id')
      if (error) throw new Error(error.message)
      if (!data?.length) return no('Esta publicación ya está aclarada.', 409)
      if (salio) await marcarPieza(sb, auth.tenantId, pieza.id, f.red as Red, enlace)
    } else return no('Acción no válida')

    return NextResponse.json({ publicaciones: vista(await filasDe(sb, auth.tenantId, pieza.id)) })
  } catch (e) {
    console.error('[contenido/publicaciones POST]', e instanceof Error ? e.message : e)
    return no('No se ha podido completar. Vuelve a intentarlo.', 500)
  }
}

function enlaceDeRed(red: Red, valor: unknown): string | null {
  try {
    const u = new URL(String(valor ?? '').trim())
    const host = u.hostname.replace(/^(www|m)\./, '')
    const vale = red === 'instagram' ? host === 'instagram.com' : host === 'youtube.com' || host === 'youtu.be'
    return u.protocol === 'https:' && vale ? u.toString().slice(0, 500) : null
  } catch {
    return null
  }
}
