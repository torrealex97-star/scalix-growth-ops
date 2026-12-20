import type { ClaseCampana } from '@/lib/meta/diccionario'

// PARTE · CONSCIENCIA vs CONVERSIÓN (puro): los anuncios de visualización (p. ej. campañas de visualización de vídeo) elevan el nivel
// de conciencia y NO llevan tráfico a la VSL, así que su gasto no puede entrar en CPL, coste por agenda ni CAC.
// Aquí solo se SEPARAN las filas diarias de campaña por clase; las fórmulas de coste siguen siendo las canónicas
// (`embudoPagado` / `consultarMetricas`) aplicadas al ámbito que corresponde.

export type FilaCampDia = {
  campaignId: string
  spend: number
  impressions: number
  reach: number
  clicks: number
  linkClicks: number
  leads: number
  landingViews: number
}

export type Ambito = {
  gasto: number
  impresiones: number
  alcance: number
  clics: number
  clicsEnlace: number
  leads: number
  vistasLanding: number
}

export type SeparacionClase = {
  conversion: Ambito
  consciencia: Ambito
  /** Campañas con filas en el periodo y sin clase en el diccionario: se cuentan como conversión, pero se declaran. */
  sinClasificar: string[]
  campanasConsciencia: number
}

const vacio = (): Ambito => ({
  gasto: 0,
  impresiones: 0,
  alcance: 0,
  clics: 0,
  clicsEnlace: 0,
  leads: 0,
  vistasLanding: 0,
})

const sumar = (a: Ambito, f: FilaCampDia) => {
  a.gasto += f.spend
  a.impresiones += f.impressions
  a.alcance += f.reach
  a.clics += f.clicks
  a.clicsEnlace += f.linkClicks
  a.leads += f.leads
  a.vistasLanding += f.landingViews
}

/**
 * `claseDe` mapea el ID interno de la campaña (el de `campaign_daily.campaign_id`) a su clase. Una campaña
 * ausente del mapa NO se esconde: se trata como conversión (lo prudente para el CAC) y se lista en `sinClasificar`.
 */
export function separarPorClase(filas: FilaCampDia[], claseDe: Map<string, ClaseCampana>): SeparacionClase {
  const conversion = vacio()
  const consciencia = vacio()
  const sinClasificar = new Set<string>()
  const conCons = new Set<string>()
  for (const f of filas) {
    const clase = claseDe.get(f.campaignId)
    if (clase === 'consciencia') {
      sumar(consciencia, f)
      conCons.add(f.campaignId)
    } else {
      if (!clase) sinClasificar.add(f.campaignId)
      sumar(conversion, f)
    }
  }
  return { conversion, consciencia, sinClasificar: [...sinClasificar], campanasConsciencia: conCons.size }
}

export type CostesConsciencia = {
  /** Coste por mil impresiones de los anuncios de consciencia; null = sin impresiones (un hueco, no un 0). */
  cpm: number | null
  /** Coste por mil personas alcanzadas; null = sin alcance. */
  costePorMilAlcance: number | null
}

export function costesConsciencia(a: Ambito): CostesConsciencia {
  return {
    cpm: a.impresiones > 0 ? Math.round((a.gasto * 1000 * 100) / a.impresiones) / 100 : null,
    costePorMilAlcance: a.alcance > 0 ? Math.round((a.gasto * 1000 * 100) / a.alcance) / 100 : null,
  }
}
