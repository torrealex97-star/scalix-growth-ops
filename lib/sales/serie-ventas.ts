// Lo vendido, día a día o mes a mes según lo largo del periodo. Los huecos son ceros de verdad: ese día no se vendió.
import { addDaysYmd } from '@/lib/dates/business'

export type PuntoVentas = { clave: string; importe: number; ventas: number }

const MAX_DIAS = 62

export function serieVentas(
  ventas: readonly { fecha: string | null; importe: number }[],
  desde: string | null,
  hasta: string
): { porMes: boolean; puntos: PuntoVentas[] } {
  const fechas = ventas.map((v) => v.fecha?.slice(0, 10)).filter((f): f is string => !!f)
  const primera = fechas.length ? fechas.reduce((a, b) => (a < b ? a : b)) : hasta
  const inicio = desde ?? primera
  // Una venta con fecha posterior al final previsto (hoy) también se pinta: esconderla descuadraría el total.
  const fin = fechas.reduce((a, b) => (a > b ? a : b), hasta)
  const porMes = (Date.parse(fin) - Date.parse(inicio)) / 86_400_000 > MAX_DIAS

  const puntos = new Map<string, PuntoVentas>()
  const poner = (clave: string) => puntos.set(clave, { clave, importe: 0, ventas: 0 })
  if (porMes) {
    let [a, m] = inicio.split('-').map(Number)
    for (let ym = inicio.slice(0, 7); ym <= fin.slice(0, 7); ym = `${a}-${String(m).padStart(2, '0')}`) {
      poner(ym)
      m += 1
      if (m > 12) {
        m = 1
        a += 1
      }
    }
  } else for (let d = inicio; d <= fin; d = addDaysYmd(d, 1)) poner(d)

  for (const v of ventas) {
    const p = v.fecha && puntos.get(v.fecha.slice(0, porMes ? 7 : 10))
    if (!p) continue
    p.importe += v.importe
    p.ventas += 1
  }
  return { porMes, puntos: [...puntos.values()] }
}
