// Revisión de un impago: qué ha pasado con esa persona. Se guarda en `payment_follow_ups` (historial con autor y
// hora) con un prefijo propio; la decisión vigente es la última. Solo registra: no cobra, no anula cuotas y no toca
// comisiones. «Ya ha pagado» no está aquí porque es un cobro (`payments/mark`), no una anotación.
import { addDaysYmd, businessToday } from '@/lib/dates/business'

export const REVISIONES = [
  { value: 'cobrar', label: 'Debe pagarla' },
  { value: 'mas_tarde', label: 'Pagará más tarde' },
  { value: 'otro_plan', label: 'Se acordó otro plan' },
  { value: 'no_cobrar', label: 'No cobrar' },
  { value: 'baja', label: 'Es baja' },
] as const
export type ClaveRevision = (typeof REVISIONES)[number]['value']

export const PREFIJO_REVISION = 'Revisión: '
export type Revision = { clave: ClaveRevision; label: string; nota: string; cuando: string; quien: string }

/** El texto que se guarda, o `null` si la opción no existe. */
export function textoRevision(clave: string, nota = ''): string | null {
  const l = REVISIONES.find((r) => r.value === clave)?.label
  if (!l) return null
  return [PREFIJO_REVISION + l, nota.trim()].filter(Boolean).join(' — ')
}

/** Una nota libre no puede hacerse pasar por una revisión: decide quién cobra, no quien escribe. */
export const pareceRevision = (nota: string) =>
  nota.trimStart().toLowerCase().startsWith(PREFIJO_REVISION.trim().toLowerCase())

/** La decisión vigente. `notas` va de la más nueva a la más antigua. */
export function revisionVigente(
  notas: readonly { note: string; created_at: string; quien: string }[]
): Revision | null {
  const n = notas.find((x) => x.note.startsWith(PREFIJO_REVISION))
  if (!n) return null
  const [l, ...resto] = n.note.slice(PREFIJO_REVISION.length).split(' — ')
  const r = REVISIONES.find((x) => x.label === l)
  return r ? { clave: r.value, label: r.label, nota: resto.join(' — '), cuando: n.created_at, quien: n.quien } : null
}

/** «No cobrar» y «Es baja» cierran el caso: no se reclama nada más de esa venta. */
export const cierraElCaso = (r: Pick<Revision, 'clave'> | null | undefined) =>
  r?.clave === 'no_cobrar' || r?.clave === 'baja'

/** Sin calendario no hay fecha que avise: a los 7 días de decidir se vuelve a preguntar. */
export const DIAS_SIN_CALENDARIO = 7

/** ¿La decisión cubre esta cuota? Una que vence después de decidir, o sin fecha pasados 7 días, vuelve a revisión. */
export function cubierta(r: Revision | null | undefined, vence: string | null, hoy: string): boolean {
  if (!r) return false
  if (cierraElCaso(r)) return true
  const dia = businessToday(new Date(r.cuando))
  return vence ? dia >= vence.slice(0, 10) : addDaysYmd(dia, DIAS_SIN_CALENDARIO) > hoy
}

/** Ventas cuya última revisión cierra el caso: no se reclaman por ningún canal. `notas`: de más nueva a más antigua. */
export function ventasCerradas(notas: readonly { sale_id: string; note: string; created_at: string }[]): Set<string> {
  const porVenta = new Map<string, { note: string; created_at: string; quien: string }[]>()
  for (const n of notas) porVenta.set(n.sale_id, [...(porVenta.get(n.sale_id) ?? []), { ...n, quien: '' }])
  return new Set([...porVenta].filter(([, ns]) => cierraElCaso(revisionVigente(ns))).map(([id]) => id))
}
