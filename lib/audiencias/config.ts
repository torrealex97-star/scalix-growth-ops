import { SEGMENTOS_LISTA, type SegmentoId } from './segmentos'

// CONFIGURACIÓN DE AUDIENCIAS (puro): apagada por defecto y con destinos EXPLÍCITOS. Solo se escribe en las audiencias
// cuyo id se ha puesto a mano: nunca se crea ni se toca una audiencia por iniciativa propia (MONEY.md D10 aplicado a
// anuncios: un token compartido no autoriza a escribir en «todo»).
//
//   AUDIENCIAS_ACTIVAS   interruptor general (apagado por defecto)
//   AUDIENCIAS_DESTINOS  {"compradoras":{"meta":"<id de la audiencia>","google_ads":"<id de la lista de usuarios>"}, …}
//   Para subir contactos se aplica la misma política de consentimiento que las conversiones
//   (CONVERSIONES_CONSENTIMIENTO). Las BAJAS no la exigen: sacar a alguien de una lista siempre es seguro.

type Cfg = Record<string, string | undefined>

export type DestinoAudiencia = { meta?: string; google_ads?: string }
export type DestinosAudiencias = Partial<Record<SegmentoId, DestinoAudiencia>>

export const audienciasActivas = (cfg: Cfg): boolean => /^(1|true)$/i.test((cfg.AUDIENCIAS_ACTIVAS ?? '').trim())

export function destinosAudiencias(cfg: Cfg): { destinos: DestinosAudiencias; errores: string[] } {
  const destinos: DestinosAudiencias = {}
  const errores: string[] = []
  const bruto = (cfg.AUDIENCIAS_DESTINOS ?? '').trim()
  if (!bruto) return { destinos, errores }
  let json: unknown
  try {
    json = JSON.parse(bruto)
  } catch {
    return { destinos, errores: ['AUDIENCIAS_DESTINOS no es un JSON válido: se ignora entero.'] }
  }
  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    return { destinos, errores: ['AUDIENCIAS_DESTINOS debe ser un objeto {segmento: {plataforma: id}}.'] }
  }
  for (const [segmento, valor] of Object.entries(json as Record<string, unknown>)) {
    if (!(SEGMENTOS_LISTA as string[]).includes(segmento)) {
      errores.push(`Segmento desconocido: ${segmento}.`)
      continue
    }
    const v = (valor ?? {}) as Record<string, unknown>
    const d: DestinoAudiencia = {}
    const meta = typeof v.meta === 'string' ? v.meta.trim() : ''
    const google = typeof v.google_ads === 'string' ? v.google_ads.trim() : ''
    if (meta) {
      if (/^\d{8,20}$/.test(meta)) d.meta = meta
      else errores.push(`${segmento}: el id de la audiencia de Meta no es válido.`)
    }
    if (google) {
      if (/^\d{5,20}$/.test(google)) d.google_ads = google
      else errores.push(`${segmento}: el id de la lista de Google Ads no es válido.`)
    }
    if (v.tiktok)
      errores.push(
        `${segmento}: TikTok no está soportado todavía (exige subir un fichero y un tamaño mínimo de audiencia).`
      )
    if (d.meta || d.google_ads) destinos[segmento as SegmentoId] = d
  }
  return { destinos, errores }
}
