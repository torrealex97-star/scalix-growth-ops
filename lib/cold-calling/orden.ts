// Orden de la lista diaria de leads. Lo que toca ya va arriba: recordatorio vencido, luego sin
// llamar, luego el resto. Los empates se deshacen con criterios que no cambian entre renders para
// que la lista no baile al refrescar.

export type LeadOrdenable = {
  id: string
  nombre: string
  status: string
  recordatorioAt: string | null
  quality: number | null
  assignedAt: string
}

export function ordenarLeadsDeLista<T extends LeadOrdenable>(leads: T[], ahora: number): T[] {
  const categoria = (l: T): number => {
    if (l.recordatorioAt && Date.parse(l.recordatorioAt) <= ahora) return 0
    return l.status === 'pendiente' ? 1 : 2
  }
  return [...leads].sort(
    (a, b) =>
      categoria(a) - categoria(b) ||
      (b.quality ?? -1) - (a.quality ?? -1) ||
      b.assignedAt.localeCompare(a.assignedAt) ||
      a.nombre.localeCompare(b.nombre, 'es') ||
      a.id.localeCompare(b.id)
  )
}
