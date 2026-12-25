import type { SupabaseClient } from '@supabase/supabase-js'
import { getTenantConfig, getTenantConfigWithFallback } from '@/lib/config'
import { getInstagramConfig, type IgConfig } from '@/lib/instagram/client'
import {
  comprobarPermisoIg,
  crearContenedor,
  enlaceDeMedia,
  buscarPublicado,
  ErrorPublicarIg,
  estadoContenedor,
  publicarContenedor,
} from '@/lib/instagram/publicar'
import { isYoutubeConfigured, loadYoutubeEnv, type YoutubeEnv } from '@/lib/youtube/client'
import { abrirSesion, consultarSesion, enviarTramo, ErrorSubirYt, TRAMO, type Avance } from '@/lib/youtube/subir'
import { archivoDeBunny, configBunny, idDeVideoBunny, type ArchivoBunny } from '@/lib/vsl/bunny'
import type { EstadoPublicacion, Red } from '@/lib/content/publicar'

// Publica lo aprobado. Tres reglas que no se tocan:
//  1. Una sola pasada a la vez por publicación: se reserva antes de hacer nada y solo quien reservó puede escribir.
//  2. Antes de la acción que hace público el vídeo se anota `intento_at`. Con esa marca no se repite: se pregunta a la
//     red si salió y, si no se sabe, queda «dudosa» para que lo diga una persona.
//  3. Se publica el vídeo aprobado: si la pieza tiene otro, la aprobación ya no vale.

/**
 * Las conexiones con las que se publica. Para leer vale la configuración común de la plataforma; para publicar, no: sin
 * token y cuenta propios, una subcuenta acabaría publicando en el perfil de otra.
 */
export const conexiones = {
  async env(tenantId: string): Promise<Record<string, string | undefined>> {
    const [comun, propia] = await Promise.all([
      getTenantConfigWithFallback(tenantId, true),
      getTenantConfig(tenantId, true),
    ])
    const { INSTAGRAM_ACCESS_TOKEN, META_ACCESS_TOKEN, IG_USER_ID, IG_PAGE_ID } = propia
    return { ...comun, INSTAGRAM_ACCESS_TOKEN, META_ACCESS_TOKEN, IG_USER_ID, IG_PAGE_ID }
  },
  youtube: (sb: SupabaseClient, tenantId: string) => loadYoutubeEnv(sb, tenantId, 'youtube_publish'),
}
export type Conexiones = typeof conexiones

/** La cuenta de Instagram donde se publica. Tiene que estar escrita: nunca se elige una por ella. */
export function cuentaDeInstagram(env: Record<string, string | undefined>): (IgConfig & { igUserId: string }) | null {
  const cfg = getInstagramConfig(env)
  return cfg?.igUserId ? { ...cfg, igUserId: cfg.igUserId } : null
}
const SIN_INSTAGRAM = 'Conecta Instagram en Integraciones, con su token y su IG User ID.'

const RESERVA_MS = 120_000
const FALLOS_MAX = 5
const HORAS_MAX = 24
const pausa = (ms: number) => new Promise((r) => setTimeout(r, ms))

type Fila = {
  id: string
  tenant_id: string
  content_item_id: string | null
  red: Red
  estado: EstadoPublicacion
  video_url: string
  titulo: string | null
  texto: string
  programada_at: string
  envio_ref: string | null
  intento_at: string | null
  reservada_hasta: string | null
  fallos: number
}

/** Cómo acaba una pasada. `esperar` la deja para otra; lo demás es definitivo. */
type Final =
  | { fin: 'publicada'; externo: string | null; enlace: string | null }
  | { fin: 'fallida' | 'dudosa' | 'cancelada'; aviso: string }
  | { fin: 'esperar'; aviso: string; segundos: number }

/** Otra pasada se ha quedado con la fila: no se sigue ni se escribe nada más. */
class ReservaPerdida extends Error {}

type Guardar = (cambios: Partial<Fila>) => Promise<void>

/** El archivo que se manda a las redes, o por qué todavía no se puede. */
export async function archivoDePieza(
  env: Record<string, string | undefined>,
  videoUrl: string
): Promise<ArchivoBunny | { procesando: true } | { error: string }> {
  const bunny = configBunny(env)
  if (!bunny) return { error: 'Falta conectar Bunny en Integraciones.' }
  const id = idDeVideoBunny(videoUrl, bunny.cdnHostname)
  if (!id) return { error: 'El vídeo no está en tu Bunny. Vuelve a subirlo en el paso «Vídeo».' }
  return archivoDeBunny(bunny, id)
}

/** Lo que pide Instagram a un reel: entre 3 segundos y 15 minutos, y 300 MB. */
export function pegaDeInstagram(a: ArchivoBunny): string | null {
  if (a.segundos && a.segundos < 3) return 'Instagram pide vídeos de 3 segundos o más.'
  if (a.segundos > 15 * 60) return 'Instagram admite reels de 15 minutos como mucho.'
  if (a.bytes > 300_000_000) return 'Instagram admite vídeos de 300 MB como mucho.'
  return null
}

/** Comprobación antes de aprobar: conexión, permiso y vídeo. No publica nada. */
export async function pegaAntesDeAprobar(
  sb: SupabaseClient,
  tenantId: string,
  redes: Red[],
  videoUrl: string
): Promise<string | null> {
  const env = await conexiones.env(tenantId)
  const archivo = await archivoDePieza(env, videoUrl)
  if ('error' in archivo) return archivo.error
  if (redes.includes('instagram')) {
    const cfg = cuentaDeInstagram(env)
    if (!cfg) return SIN_INSTAGRAM
    try {
      await comprobarPermisoIg(cfg, cfg.igUserId)
    } catch (e) {
      return e instanceof ErrorPublicarIg ? e.message : 'No se pudo comprobar la cuenta de Instagram.'
    }
    const pega = 'bytes' in archivo ? pegaDeInstagram(archivo) : null
    if (pega) return pega
  }
  if (redes.includes('youtube') && !isYoutubeConfigured(await conexiones.youtube(sb, tenantId)))
    return 'Autoriza la publicación en Integraciones › YouTube.'
  return null
}

const procesando: Final = { fin: 'esperar', aviso: 'Bunny todavía está procesando el vídeo.', segundos: 60 }

async function porInstagram(f: Fila, env: Record<string, string | undefined>, guardar: Guardar, plazo: number) {
  const cfg = cuentaDeInstagram(env)
  if (!cfg) return { fin: 'fallida', aviso: SIN_INSTAGRAM } satisfies Final
  const ig = cfg.igUserId
  // Ya se pidió publicar: solo se pregunta si salió. No se vuelve a pedir.
  if (f.intento_at) {
    const { estado } = await estadoContenedor(cfg, f.envio_ref!)
    return estado === 'PUBLISHED' ? yaSalio(cfg, ig, f) : DUDOSA_IG
  }
  let contenedor = f.envio_ref
  if (!contenedor) {
    const archivo = await archivoDePieza(env, f.video_url)
    if ('procesando' in archivo) return procesando
    const pega = 'error' in archivo ? archivo.error : pegaDeInstagram(archivo)
    if ('error' in archivo || pega) return { fin: 'fallida', aviso: pega! } satisfies Final
    contenedor = await crearContenedor(cfg, ig, archivo.url, f.texto)
    await guardar({ envio_ref: contenedor })
  }
  for (;;) {
    const { estado, nota } = await estadoContenedor(cfg, contenedor)
    if (estado === 'FINISHED') break
    if (estado === 'ERROR')
      return { fin: 'fallida', aviso: `Instagram no ha aceptado el vídeo. ${nota}`.trim() } satisfies Final
    if (estado === 'EXPIRED') {
      await guardar({ envio_ref: null })
      return { fin: 'esperar', aviso: 'Se prepara de nuevo el envío a Instagram.', segundos: 15 } satisfies Final
    }
    if (Date.now() + 5_000 > plazo)
      return { fin: 'esperar', aviso: 'Instagram está procesando el vídeo.', segundos: 15 } satisfies Final
    await pausa(5_000)
  }
  if (Date.now() > plazo)
    return { fin: 'esperar', aviso: 'Instagram ya tiene el vídeo listo.', segundos: 5 } satisfies Final

  await guardar({ intento_at: new Date().toISOString() })
  let media: string
  try {
    media = await publicarContenedor(cfg, ig, contenedor)
  } catch (e) {
    if (!(e instanceof ErrorPublicarIg) || !e.seguro)
      return { fin: 'esperar', aviso: 'Comprobando con Instagram si ha salido.', segundos: 20 } satisfies Final
    const r = await estadoContenedor(cfg, contenedor).catch(() => null)
    if (r?.estado === 'PUBLISHED') return yaSalio(cfg, ig, f)
    return { fin: 'fallida', aviso: e.message } satisfies Final
  }
  // Ya está publicado: sin el enlace se guarda igual, nunca se repite por eso.
  return { fin: 'publicada', externo: media, enlace: await enlaceDeMedia(cfg, media).catch(() => null) } satisfies Final
}

const DUDOSA_IG: Final = {
  fin: 'dudosa',
  aviso: 'Instagram no confirmó si se publicó. Míralo en tu perfil y dinos si salió.',
}

/** Instagram dice que salió pero no nos dio su id: se busca entre lo último publicado. */
async function yaSalio(cfg: IgConfig, ig: string, f: Fila): Promise<Final> {
  const m = await buscarPublicado(cfg, ig, f.texto, Date.parse(f.intento_at!)).catch(() => null)
  return { fin: 'publicada', externo: m?.id ?? null, enlace: m?.enlace ?? null }
}

async function porYoutube(
  yt: YoutubeEnv,
  f: Fila,
  env: Record<string, string | undefined>,
  corto: boolean,
  guardar: Guardar,
  plazo: number
): Promise<Final> {
  // Una subida a medias sigue con su propia sesión; para empezar otra hace falta la autorización.
  if (!f.envio_ref && !yt.YOUTUBE_ACCESS_TOKEN)
    return { fin: 'fallida', aviso: 'Autoriza la publicación en Integraciones › YouTube.' }
  const archivo = await archivoDePieza(env, f.video_url)
  if ('procesando' in archivo) return procesando
  if ('error' in archivo)
    return f.intento_at ? { fin: 'dudosa', aviso: DUDOSA_YT } : { fin: 'fallida', aviso: archivo.error }

  let sesion = f.envio_ref
  let avance: Avance = { desde: 0 }
  if (sesion) avance = await consultarSesion(sesion, archivo.bytes)
  else {
    sesion = await abrirSesion(yt.YOUTUBE_ACCESS_TOKEN!, f.titulo || '', f.texto, archivo.bytes)
    await guardar({ envio_ref: sesion })
  }
  for (;;) {
    if ('videoId' in avance) {
      const enlace = corto
        ? `https://youtube.com/shorts/${avance.videoId}`
        : `https://www.youtube.com/watch?v=${avance.videoId}`
      return { fin: 'publicada', externo: avance.videoId, enlace }
    }
    if ('caducada' in avance) {
      if (f.intento_at) return { fin: 'dudosa', aviso: DUDOSA_YT }
      await guardar({ envio_ref: null })
      return { fin: 'esperar', aviso: 'Se empieza de nuevo la subida a YouTube.', segundos: 15 }
    }
    if (Date.now() > plazo) {
      const parte = Math.floor((avance.desde / archivo.bytes) * 100)
      return { fin: 'esperar', aviso: `Subiendo a YouTube: ${parte} %.`, segundos: 5 }
    }
    // El último tramo es el que crea el vídeo en el canal.
    if (avance.desde + TRAMO >= archivo.bytes && !f.intento_at) {
      f.intento_at = new Date().toISOString()
      await guardar({ intento_at: f.intento_at })
    }
    avance = await enviarTramo(sesion, archivo, avance.desde)
  }
}

const DUDOSA_YT = 'YouTube no confirmó si se publicó. Míralo en tu canal y dinos si salió.'

/** Avanza una publicación todo lo que dé tiempo. Se puede llamar las veces que haga falta. */
export async function avanzarPublicacion(
  sb: SupabaseClient,
  id: string,
  plazo: number,
  con: Conexiones = conexiones
): Promise<void> {
  const { data, error } = await sb.from('publicaciones_contenido').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  const f = data as Fila | null
  const ahora = Date.now()
  if (!f || !['programada', 'enviando'].includes(f.estado) || Date.parse(f.programada_at) > ahora) return
  if (f.reservada_hasta && Date.parse(f.reservada_hasta) > ahora) return

  const reserva = new Date(ahora + RESERVA_MS).toISOString()
  const base = sb
    .from('publicaciones_contenido')
    .update({ estado: 'enviando', reservada_hasta: reserva })
    .eq('id', id)
    .eq('estado', f.estado)
  const { data: mia, error: errorReserva } = await (
    f.reservada_hasta ? base.eq('reservada_hasta', f.reservada_hasta) : base.is('reservada_hasta', null)
  ).select('id')
  if (errorReserva) throw new Error(errorReserva.message)
  if (!mia?.length) return

  const guardar: Guardar = async (cambios) => {
    const { data: escrita, error } = await sb
      .from('publicaciones_contenido')
      .update(cambios)
      .eq('id', id)
      .eq('reservada_hasta', reserva)
      .select('id')
    if (error) throw new Error(error.message)
    if (!escrita?.length) throw new ReservaPerdida()
    if (cambios.intento_at) f.intento_at = cambios.intento_at
  }

  // Si ya se había pedido publicar, ningún error prueba que no saliera: nunca acaba en «fallida», que deja repetir.
  const yaPedida = !!f.intento_at
  let final: Final
  try {
    final = await intentar(sb, f, guardar, plazo, con)
  } catch (e) {
    if (e instanceof ReservaPerdida) return
    const conocido = e instanceof ErrorPublicarIg || e instanceof ErrorSubirYt
    if (!conocido) console.error('[publicaciones]', f.red, e instanceof Error ? e.message : e)
    const aviso = conocido ? e.message : `No se pudo conectar con ${f.red === 'instagram' ? 'Instagram' : 'YouTube'}.`
    if (conocido && e.seguro) final = { fin: yaPedida ? 'dudosa' : 'fallida', aviso }
    else if (f.fallos + 1 < FALLOS_MAX) {
      await guardar({ fallos: f.fallos + 1 })
      final = { fin: 'esperar', aviso: `${aviso} Se vuelve a intentar solo.`, segundos: 60 * (f.fallos + 1) }
    } else if (f.intento_at) final = { fin: 'dudosa', aviso: f.red === 'youtube' ? DUDOSA_YT : aviso }
    else final = { fin: 'fallida', aviso }
  }
  if (final.fin === 'esperar' && f.intento_at && Date.now() - Date.parse(f.intento_at) > HORAS_MAX * 3_600_000)
    final = f.red === 'youtube' ? { fin: 'dudosa', aviso: DUDOSA_YT } : DUDOSA_IG
  await cerrar(sb, f, final, guardar)
}

async function intentar(sb: SupabaseClient, f: Fila, guardar: Guardar, plazo: number, con: Conexiones): Promise<Final> {
  let corto = true
  if (!f.intento_at) {
    if (!f.content_item_id) return { fin: 'cancelada', aviso: 'La pieza se borró antes de publicarse.' }
    if (Date.now() - Date.parse(f.programada_at) > HORAS_MAX * 3_600_000)
      return { fin: 'fallida', aviso: 'Pasó un día sin poder publicarse. Revísala y vuelve a aprobarla.' }
  }
  if (f.content_item_id) {
    const { data: pieza, error } = await sb
      .from('content_items')
      .select('video_url, content_type')
      .eq('id', f.content_item_id)
      .eq('tenant_id', f.tenant_id)
      .maybeSingle()
    if (error) throw new Error(error.message)
    if (!f.intento_at && pieza?.video_url !== f.video_url)
      return { fin: 'cancelada', aviso: 'El vídeo cambió después de aprobarlo. Revísalo y vuelve a aprobar.' }
    corto = pieza?.content_type !== 'video_largo'
  }
  const env = await con.env(f.tenant_id)
  if (f.red === 'instagram') return porInstagram(f, env, guardar, plazo)
  return porYoutube(await con.youtube(sb, f.tenant_id), f, env, corto, guardar, plazo)
}

async function cerrar(sb: SupabaseClient, f: Fila, final: Final, guardar: Guardar): Promise<void> {
  if (final.fin === 'esperar') {
    await guardar({
      aviso: final.aviso,
      reservada_hasta: new Date(Date.now() + final.segundos * 1000).toISOString(),
    } as Partial<Fila>)
    return
  }
  const cambios =
    final.fin === 'publicada'
      ? {
          externo_id: final.externo,
          enlace: final.enlace,
          aviso: null,
          publicada_at: new Date().toISOString(),
        }
      : { aviso: final.aviso.slice(0, 500) }
  await guardar({ estado: final.fin, reservada_hasta: null, ...cambios } as Partial<Fila>)
  if (final.fin === 'publicada') await marcarPieza(sb, f.tenant_id, f.content_item_id, f.red, final.enlace)
}

/** La pieza pasa a «Publicado» con su enlace. Manda el de Instagram, que es con el que se mide el resultado. */
export async function marcarPieza(
  sb: SupabaseClient,
  tenantId: string,
  piezaId: string | null,
  red: Red,
  enlace: string | null
): Promise<void> {
  if (!piezaId) return
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date())
  const { data: pieza, error: errorLectura } = await sb
    .from('content_items')
    .select('our_reel_url')
    .eq('id', piezaId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const poner = enlace && !errorLectura && pieza && (!pieza.our_reel_url || red === 'instagram')
  const { error } = await sb
    .from('content_items')
    .update({ status: 'publicado', publish_date: hoy, ...(poner ? { our_reel_url: enlace } : {}) })
    .eq('id', piezaId)
    .eq('tenant_id', tenantId)
  // El vídeo ya está publicado y su fila lo dice: esto solo mueve la pieza en el tablero.
  if (error) console.error('[publicaciones] no se pudo marcar la pieza como publicada:', error.message)
}

/** Publica lo que ya toca, de lo más antiguo a lo más nuevo, sin pasarse del plazo. */
export async function publicarLoPendiente(sb: SupabaseClient, plazo: number): Promise<{ vistas: number }> {
  const { data, error } = await sb
    .from('publicaciones_contenido')
    .select('id')
    .in('estado', ['programada', 'enviando'])
    .lte('programada_at', new Date().toISOString())
    .order('programada_at')
    .limit(50)
  if (error) throw new Error(error.message)
  let vistas = 0
  for (const { id } of data ?? []) {
    if (Date.now() > plazo) break
    vistas++
    // Una que falla no frena a las demás.
    await avanzarPublicacion(sb, id, plazo).catch((e) =>
      console.error('[publicaciones]', id, e instanceof Error ? e.message : e)
    )
  }
  return { vistas }
}
