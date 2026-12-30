// TOTALES DE GASTO DEL ÁMBITO QUE SE VE EN EL EMBUDO DE ADS.
// El embudo muestra el ROAS de la cuenta y las campañas seleccionadas; el % de gasto sin campaña
// tiene que medirse sobre ese mismo ámbito. Si no, se mezcla el gasto global de todas las cuentas
// con un ROAS filtrado y el porcentaje no explica la cifra que tiene al lado.
export function totalesDeGastoSegunAmbito(
  byCampaign: Record<string, { spend: number }>,
  /** Ids de campaña del catálogo Meta del tenant (las que tienen nombre y se pueden filtrar). */
  idsConocidas: ReadonlySet<string>,
  /** Campañas seleccionadas en la pantalla; `null` = todas las del ámbito de cuentas. */
  campanasSeleccionadas: ReadonlySet<string> | null
): { spendTotal: number; spendSinCampana: number } {
  let spendTotal = 0
  let spendSinCampana = 0
  for (const [cid, agg] of Object.entries(byCampaign)) {
    if (campanasSeleccionadas && !campanasSeleccionadas.has(cid)) continue
    spendTotal += agg.spend
    if (!idsConocidas.has(cid)) spendSinCampana += agg.spend
  }
  return { spendTotal, spendSinCampana }
}
