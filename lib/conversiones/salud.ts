import { formatNumber, formatPercent } from '@/lib/utils'
import type { Plataforma } from './catalogo'
import type { RepartoDuenos } from './propietario'

// SALUD DE LA MEDICIÓN (puro): qué estropea lo que aprenden los anuncios, y cómo se arregla. Cada revisión dice qué
// pasa y el siguiente paso; lo que no se ha podido comprobar se dice, no se da por bueno.

export type Revision = {
  id: string
  tono: 'ambar' | 'marca' | 'gris'
  titulo: string
  detalle: string
  solucion?: string
}

export type DatosSalud = {
  total: number
  reparto: RepartoDuenos
  repetidos: number
  /** Personas de 7 días con formulario web, y cuántas de ellas tienen su visita unida. */
  conVisita: { total: number; unidas: number }
  anunciosActivos: { total: number; sinUtm: number } | null
  rechazos: { plataforma: Plataforma; n: number; motivo: string }[]
  /** Eventos que Meta ha recibido en 7 días por su píxel del navegador. null = no se ha podido comprobar. */
  pixelMeta: { evento: string; n: number }[] | null
  metaConectado: boolean
  ultimoEnviado: string | null
}

const NOMBRE: Record<Plataforma, string> = { meta: 'Meta', tiktok: 'TikTok', google_ads: 'Google Ads' }
/** Eventos de resultado: con el envío en la app, por el navegador solo deberían llegar visitas. */
export const EVENTOS_DE_RESULTADO: ReadonlySet<string> = new Set([
  'Lead',
  'CompleteRegistration',
  'SubmitApplication',
  'Schedule',
  'Contact',
  'Purchase',
])
const UTM_META = 'En Meta Ads, abre el anuncio → Seguimiento → Parámetros de URL y pega los de «Meta» en esta pantalla.'

/** Qué hacer con un rechazo, por lo que dice la plataforma. */
export function solucionDeRechazo(motivo: string): string {
  const m = motivo.toLowerCase()
  if (/token|oauth|expired|session|unauthenticated|401/.test(m))
    return 'La clave ha caducado o se ha revocado. Genera otra en la plataforma y pégala en su ficha.'
  if (/permission|authoriz|403|not have access/.test(m))
    return 'La clave no tiene permiso sobre ese píxel o esa cuenta. Dale acceso en la plataforma y haz una prueba.'
  if (/duplicate_order_id|duplicate/.test(m))
    return 'La plataforma ya la tenía: no se ha contado dos veces. No hay nada que hacer.'
  if (/click_not_found|expired_event|too_recent/.test(m))
    return 'Google no encuentra el clic en esa cuenta. Comprueba que la cuenta conectada es la del anuncio.'
  if (/timeout|fetch|network|5\d\d/.test(m)) return 'Fallo pasajero de la plataforma. Se reintenta solo.'
  return 'Abre su ficha y haz una prueba para ver el motivo completo.'
}

export function saludMedicion(d: DatosSalud): Revision[] {
  const n = formatNumber
  const personas = (x: number) => (x === 1 ? '1 persona' : `${n(x)} personas`)
  const mal: Revision[] = []
  const bien: Revision[] = []

  for (const r of d.rechazos)
    mal.push({
      id: `rechazo-${r.plataforma}`,
      tono: 'ambar',
      titulo: `${NOMBRE[r.plataforma]} ha rechazado ${r.n === 1 ? '1 aviso' : `${n(r.n)} avisos`}`,
      detalle: r.motivo.slice(0, 160),
      solucion: solucionDeRechazo(r.motivo),
    })
  const otros = (d.pixelMeta ?? []).filter((e) => EVENTOS_DE_RESULTADO.has(e.evento) && e.n > 0)
  if (otros.length)
    mal.push({
      id: 'otro-emisor',
      tono: 'ambar',
      titulo: 'Otra herramienta también avisa a Meta',
      detalle: `En 7 días han llegado desde el navegador: ${otros.map((e) => `${e.evento} (${n(e.n)})`).join(', ')}. No los envía esta app.`,
      solucion:
        'Quita esos eventos del píxel de la página, de Typeform, de Calendly o de GoHighLevel. Deja solo las visitas (PageView). Si no, Meta cuenta dos veces y aprende de quien no encaja.',
    })
  if (d.reparto.nadie.utm_sin_rellenar)
    mal.push({
      id: 'utm',
      tono: 'ambar',
      titulo: `${personas(d.reparto.nadie.utm_sin_rellenar)} con el enlace del anuncio mal puesto`,
      detalle: 'Llegó el texto de la plantilla (por ejemplo «{{campaign.id}}») en vez de la campaña.',
      solucion: `Alguien ha pegado esos parámetros en un enlace normal, o faltan en el anuncio. ${UTM_META}`,
    })
  if (d.reparto.nadie.pago_sin_identificar)
    mal.push({
      id: 'pago',
      tono: 'ambar',
      titulo: `${personas(d.reparto.nadie.pago_sin_identificar)} de pago, sin saber de qué plataforma`,
      detalle: 'El enlace dice que es un anuncio, pero ni la campaña ni la fuente coinciden con las tuyas.',
      solucion:
        'Conecta esa cuenta publicitaria en Integraciones o escribe la fuente en el enlace: utm_source=facebook, tiktok o google.',
    })
  if (d.reparto.nadie.facebook_sin_prueba)
    mal.push({
      id: 'facebook',
      tono: 'ambar',
      titulo: `${personas(d.reparto.nadie.facebook_sin_prueba)} de Facebook o Instagram, sin saber si fue un anuncio`,
      detalle:
        'Facebook marca igual un anuncio que una publicación. Sin los parámetros no se puede distinguir, y no se avisa.',
      solucion: UTM_META,
    })
  if (d.anunciosActivos?.sinUtm)
    mal.push({
      id: 'anuncios',
      tono: 'ambar',
      titulo: `${n(d.anunciosActivos.sinUtm)} de ${n(d.anunciosActivos.total)} anuncios activos no dicen de qué campaña vienen`,
      detalle: 'Quien llegue por ellos no se podrá atribuir.',
      solucion: UTM_META,
    })
  const { total, unidas } = d.conVisita
  if (total >= 5 && unidas / total < 0.6)
    mal.push({
      id: 'visitas',
      tono: 'ambar',
      titulo: `Solo el ${formatPercent((unidas / total) * 100, 0)} de quien deja sus datos se une a su visita`,
      detalle: 'Sin esa unión solo queda el enlace del formulario para saber de qué anuncio vino.',
      solucion:
        'Vuelve a copiar el código de tu web y comprueba que está en la página donde se abre el formulario o la agenda. En Typeform, crea el campo oculto «gop_id».',
    })

  if (d.repetidos)
    bien.push({
      id: 'repetidos',
      tono: 'marca',
      titulo: `${d.repetidos === 1 ? '1 repetido evitado' : `${n(d.repetidos)} repetidos evitados`} en 7 días`,
      detalle: 'Quien rellena dos veces el formulario o cambia su cita cuenta una sola vez.',
    })
  if (d.metaConectado && d.pixelMeta && !otros.length)
    bien.push({
      id: 'unico-emisor',
      tono: 'marca',
      titulo: 'Solo esta app avisa a Meta de los resultados',
      detalle: 'Por el navegador no han llegado leads, agendas ni compras en 7 días.',
    })
  if (d.metaConectado && !d.pixelMeta)
    bien.push({
      id: 'sin-comprobar',
      tono: 'gris',
      titulo: 'No se ha podido comprobar si otra herramienta avisa a Meta',
      detalle:
        'La clave guardada no deja leer las estadísticas del píxel. Míralo en el Administrador de eventos de Meta.',
    })
  if (d.ultimoEnviado)
    bien.push({
      id: 'ultimo',
      tono: 'marca',
      titulo: 'Conexión con las plataformas',
      detalle: `Último aviso aceptado el ${new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Madrid' }).format(new Date(d.ultimoEnviado))}.`,
    })
  if (!mal.length && d.total > 0)
    bien.unshift({
      id: 'todo-bien',
      tono: 'marca',
      titulo: 'No hay errores de medición',
      detalle: `Se han revisado ${personas(d.total)} de los últimos 30 días.`,
    })
  return [...mal, ...bien]
}
