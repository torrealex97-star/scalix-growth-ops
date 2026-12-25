// Revisión de un impago: qué ha pasado con esa persona. Se guarda en `payment_follow_ups` (historial con autor y
// hora) con un prefijo propio; la decisión vigente es la última. Solo registra: no cobra, no anula cuotas y no toca
// comisiones. «Ya ha pagado» no está aquí porque es un cobro (`payments/mark`), no una anotación.

export const REVISIONES = [
  { value: 'cobrar', label: 'Debe pagarla' },
  { value: 'mas_tarde', label: 'Pagará más tarde' },
  { value: 'otro_plan', label: 'Se acordó otro plan' },
  { value: 'no_cobrar', label: 'No cobrar' },
  { value: 'baja', label: 'Es baja' },
] as const
export type ClaveRevision = (typeof REVISIONES)[number]['value']

const PREFIJO = 'Revisión: '
export type Revision = { clave: ClaveRevision; label: string; nota: string; cuando: string; quien: string }

/** El texto que se guarda, o `null` si la opción no existe. */
export function textoRevision(clave: string, nota = ''): string | null {
  const l = REVISIONES.find((r) => r.value === clave)?.label
  if (!l) return null
  return [PREFIJO + l, nota.trim()].filter(Boolean).join(' — ')
}

/** Una nota libre no puede hacerse pasar por una revisión: decide quién cobra, no quien escribe. */
export const pareceRevision = (nota: string) => nota.trimStart().toLowerCase().startsWith(PREFIJO.trim().toLowerCase())

/** La decisión vigente. `notas` va de la más nueva a la más antigua. */
export function revisionVigente(
  notas: readonly { note: string; created_at: string; quien: string }[]
): Revision | null {
  const n = notas.find((x) => x.note.startsWith(PREFIJO))
  if (!n) return null
  const [l, ...resto] = n.note.slice(PREFIJO.length).split(' — ')
  const r = REVISIONES.find((x) => x.label === l)
  return r ? { clave: r.value, label: r.label, nota: resto.join(' — '), cuando: n.created_at, quien: n.quien } : null
}

/** «No cobrar» y «Es baja» cierran el caso: no se reclama nada más de esa venta. */
export const cierraElCaso = (r: Pick<Revision, 'clave'> | null | undefined) =>
  r?.clave === 'no_cobrar' || r?.clave === 'baja'

/** ¿La decisión cubre esta cuota? Una que vence después de decidir vuelve a revisión. */
export function cubierta(r: Revision | null | undefined, vence: string | null): boolean {
  if (!r) return false
  return cierraElCaso(r) || !vence || r.cuando.slice(0, 10) >= vence.slice(0, 10)
}
