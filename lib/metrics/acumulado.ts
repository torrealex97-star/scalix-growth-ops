/** De importes por día o mes a total acumulado del periodo, para ver el avance y no los picos sueltos. */
export function acumular(
  facturado: { date: string; amount: number }[],
  cobrado: { date: string; cash: number }[]
): { fecha: string; facturado: number; cobrado: number }[] {
  let f = 0
  let c = 0
  return facturado.map((p, i) => {
    f += p.amount
    c += cobrado[i]?.cash ?? 0
    return { fecha: p.date, facturado: Math.round(f * 100) / 100, cobrado: Math.round(c * 100) / 100 }
  })
}
