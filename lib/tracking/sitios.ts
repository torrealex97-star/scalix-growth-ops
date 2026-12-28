// WEBS MEDIDAS Y ESTADO DE LA PANTALLA DE TRACKING (puro). Un dominio se autoriza entero: el navegador manda
// «https://midominio.com», nunca la página, así que guardar una ruta («…/gracias») deja la web sin medir.

import type { EstadoConversiones, EstadoDestino } from '@/lib/conversiones/config'
import type { Plataforma } from '@/lib/conversiones/catalogo'

export type WebMedida = {
  id: string
  slug: string
  name: string
  public_key: string
  allowed_origins: string[]
  allow_localhost: boolean
  tracking_enabled: boolean
  /** null = no se pudo contar. Un fallo de lectura no es un 0. */
  events24h: number | null
  events7d: number | null
  errors24h: number | null
  lastEventAt: string | null
}

export const TIPOS_EVENTO = [
  { id: 'page_view', etiqueta: 'Páginas vistas' },
  { id: 'vsl_viewer', etiqueta: 'Vídeos abiertos' },
  { id: 'cta_click', etiqueta: 'Clics en botones' },
  { id: 'form_submit', etiqueta: 'Formularios enviados' },
] as const

/** «midominio.com/gracias» → «https://midominio.com». null si no es una dirección. */
export function origenDe(texto: string): string | null {
  const t = texto.trim()
  if (!t) return null
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
    if (u.hostname !== 'localhost' && !/^([a-z0-9-]+\.)+[a-z0-9-]{2,}$/i.test(u.hostname)) return null
    return u.origin
  } catch {
    return null
  }
}

/** El dominio con y sin «www»: para el navegador son dos webs distintas. Un subdominio va solo. */
export function conWww(origen: string): string[] {
  const u = new URL(origen)
  if (u.hostname.startsWith('www.')) return [origen, origen.replace('://www.', '://')]
  return u.hostname.split('.').length === 2 ? [origen, origen.replace('://', '://www.')] : [origen]
}

export const dominioVisible = (origen: string) => origen.replace(/^https?:\/\//, '').replace(/\/+$/, '')

const raiz = (origen: string) => dominioVisible(origenDe(origen) ?? origen).replace(/^www\./, '')

/** Otra web encendida que ya mide alguno de estos dominios: un segundo código en el mismo dominio sobra. */
export function webRepetida(web: WebMedida, todas: readonly WebMedida[]): WebMedida | null {
  const mios = new Set(web.allowed_origins.map(raiz).filter((d) => !d.startsWith('localhost')))
  return (
    todas.find(
      (o) =>
        o.id !== web.id &&
        o.tracking_enabled &&
        (o.events7d ?? 0) > 0 &&
        o.allowed_origins.some((x) => mios.has(raiz(x)))
    ) ?? null
  )
}

export function slugDe(nombre: string): string {
  const s = nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  return s.length >= 3 ? s : `web-${s || '1'}`
}

export type TonoEstado = 'marca' | 'ambar' | 'gris'
export type EstadoVisible = { tono: TonoEstado; texto: string }

export function estadoWeb(web: WebMedida, todas: readonly WebMedida[] = []): EstadoVisible {
  if (!web.tracking_enabled) return { tono: 'gris', texto: 'Apagada' }
  if (web.events7d === null) return { tono: 'gris', texto: 'Sin dato' }
  if (web.events7d > 0) return { tono: 'marca', texto: 'Midiendo' }
  return webRepetida(web, todas) ? { tono: 'gris', texto: 'Repetida' } : { tono: 'ambar', texto: 'No llega nada' }
}

export type Barrido = Record<string, { enviados: number; fallidos: number; omitidos: number }> | null

export function estadoPlataforma(d: EstadoDestino, e: EstadoConversiones, barrido: Barrido): EstadoVisible {
  if (!d.configurado) return { tono: 'gris', texto: 'Sin conectar' }
  if (!d.habilitado) return { tono: 'gris', texto: 'Apagada' }
  if (!e.emisorActivo) return { tono: 'ambar', texto: 'Envío apagado' }
  if ((barrido?.[d.plataforma]?.fallidos ?? 0) > 0) return { tono: 'ambar', texto: 'Con fallos' }
  if (e.consentimiento === 'exigir') return { tono: 'ambar', texto: 'Solo con permiso' }
  return { tono: 'marca', texto: 'Enviando' }
}

export type Destino = { tipo: 'nueva' } | { tipo: 'web'; id: string } | { tipo: Plataforma } | { tipo: 'envio' }
export type Diagnostico = { bien: boolean; titulo: string; detalle: string; accion?: { texto: string; abre: Destino } }

export const NOMBRE_PLATAFORMA: Record<Plataforma, string> = {
  meta: 'Meta',
  tiktok: 'TikTok',
  google_ads: 'Google Ads',
}

/** Una frase con cómo está todo y el siguiente paso. Solo el primero que falta: uno cada vez. */
export function diagnostico(webs: readonly WebMedida[], e: EstadoConversiones | null, barrido: Barrido): Diagnostico {
  if (webs.length === 0)
    return {
      bien: false,
      titulo: 'Todavía no se mide ninguna web',
      detalle:
        'Añade tu dominio y pega un código en la página. A partir de ahí verás las visitas y de qué anuncio vienen.',
      accion: { texto: 'Añadir mi web', abre: { tipo: 'nueva' } },
    }
  if (webs.every((w) => w.events7d === null))
    return {
      bien: false,
      titulo: 'No se ha podido comprobar si llegan visitas',
      detalle: 'La lectura ha fallado. Tus webs siguen midiendo igual; vuelve a intentarlo en un momento.',
    }
  if (!webs.some((w) => w.tracking_enabled && (w.events7d ?? 0) > 0)) {
    const w = webs.find((x) => x.tracking_enabled) ?? webs[0]
    return {
      bien: false,
      titulo: w.tracking_enabled ? 'No llega ninguna visita de tu web' : 'Tu web está apagada',
      detalle: w.tracking_enabled
        ? 'En los últimos 7 días no ha entrado nada. Suele faltar el código en la página o el dominio.'
        : 'El código no guarda nada hasta que la enciendas.',
      accion: { texto: `Revisar ${w.name}`, abre: { tipo: 'web', id: w.id } },
    }
  }
  if (!e)
    return {
      bien: false,
      titulo: 'Tus webs se miden',
      detalle: 'No se ha podido leer el estado de Meta, TikTok y Google Ads. Vuelve a intentarlo en un momento.',
    }
  const listas = e.destinos.filter((d) => d.configurado)
  if (listas.length === 0)
    return {
      bien: false,
      titulo: 'Tus webs se miden. Tus anuncios aún no saben quién agenda ni quién compra',
      detalle: 'Conecta una plataforma para que busque a más personas como las que te compran.',
      accion: { texto: 'Conectar Meta', abre: { tipo: 'meta' } },
    }
  const encendidas = listas.filter((d) => d.habilitado)
  if (encendidas.length === 0)
    return {
      bien: false,
      titulo: `Tus webs se miden. ${NOMBRE_PLATAFORMA[listas[0].plataforma]} está conectada pero apagada`,
      detalle: 'Haz un envío de prueba y, si llega, enciéndela.',
      accion: { texto: `Abrir ${NOMBRE_PLATAFORMA[listas[0].plataforma]}`, abre: { tipo: listas[0].plataforma } },
    }
  if (!e.emisorActivo)
    return {
      bien: false,
      titulo: 'Falta encender el envío',
      detalle: 'La plataforma está lista, pero mientras el envío esté apagado no sale nada.',
      accion: { texto: 'Revisar el envío', abre: { tipo: 'envio' } },
    }
  const conFallos = encendidas.find((d) => (barrido?.[d.plataforma]?.fallidos ?? 0) > 0)
  if (conFallos)
    return {
      bien: false,
      titulo: `${NOMBRE_PLATAFORMA[conFallos.plataforma]} ha rechazado envíos esta semana`,
      detalle: 'Suele ser un token caducado o sin permiso. Haz una prueba para ver el motivo.',
      accion: { texto: `Revisar ${NOMBRE_PLATAFORMA[conFallos.plataforma]}`, abre: { tipo: conFallos.plataforma } },
    }
  if (e.consentimiento === 'exigir')
    return {
      bien: false,
      titulo: 'El envío solo sale con permiso, y tu web no lo guarda',
      detalle: 'Tal como está, las plataformas no reciben nada. Decide qué hacer con quien no ha respondido al aviso.',
      accion: { texto: 'Decidir el permiso', abre: { tipo: 'envio' } },
    }
  return {
    bien: true,
    titulo: 'Todo en marcha',
    detalle: 'Tus webs se miden y tus anuncios saben quién agenda, quién asiste y quién compra.',
  }
}
