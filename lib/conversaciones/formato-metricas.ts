// Formato compartido de las métricas de conversaciones (Métricas y el panel de KPIs del agente). Un hueco es
// «Sin datos», nunca un 0.
import { formatNumber, formatPercent } from '@/lib/utils'

export const SIN_DATOS = 'Sin datos'
export const pct = (v: number | null, decimales = 0) => (v === null ? SIN_DATOS : formatPercent(v, decimales))
export const minutosALegible = (v: number | null) =>
  v === null
    ? SIN_DATOS
    : v < 60
      ? `${formatNumber(Math.round(v))} min`
      : `${formatNumber(Math.round((v / 60) * 10) / 10)} h`
