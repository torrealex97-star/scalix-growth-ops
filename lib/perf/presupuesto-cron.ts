// Presupuesto de tiempo de un cron multi-tenant, canónico para todas las rutas cron/*.
//
// Lecciones de producción codificadas (AGENTS.md / FREE_TIER_OPERATIONS §Cadencia):
//   · El presupuesto es GLOBAL por invocación: cold start, config, candados y margen de
//     respuesta ya se comen parte del `maxDuration` de Vercel; el corte por presupuesto NO
//     es un fallo y la pasada siguiente continúa con upsert idempotente.
//   · El reparto anterior (reminders/monthly/analyze-calls/reels) calculaba
//     `Date.now() + presupuesto/n` EN CADA iteración: el deadline de la subcuenta i-ésima
//     se extendía por el reloj del momento y el peor caso global era `n × presupuesto`, no
//     el presupuesto global (con dos tenants es mudo; a escala, noisy-neighbor + 504).
//     Aquí el reparto queda ANCLADO al `stopAt` del run: la cuota de cada subcuenta es
//     `min(stopAt, franja + cuota)` y la suma de peores casos nunca supera el presupuesto.
//
// Módulo PURO y determinista: el reloj va inyectado; sin BD, sin red, sin LLM.

export type CuotaSubcuenta = {
  /** Deadline absoluto (ms epoch) para esta subcuenta. Corte declarado, no error. */
  deadlineMs: number
  /** Cuota nominal asignada (ms). Lo que no se consume queda disponible para el run completo. */
  cuotaMs: number
}

export type PresupuestoCron = {
  /** Instante en el que TODO el trabajo debe parar (ms epoch). */
  stopAt: number
  /** Cuotas en el mismo orden en que se recorren las subcuentas (fair-share igual). */
  cuotas: CuotaSubcuenta[]
}

/**
 * Reparte `presupuestoMs` desde `nowMs` entre `nItems` trabajos con fair-share igual,
 * ANCLADO a un único deadline global.
 *   · nItems ≤ 0 ⇒ presupuesto global intacto, sin cuotas (no hay a quien repartir).
 *   · La cuota es igual para todos; una subcuenta rápida no infla la de la siguiente.
 */
export function crearPresupuestoCron(presupuestoMs: number, nowMs: number, nItems: number): PresupuestoCron {
  if (!Number.isFinite(presupuestoMs) || presupuestoMs <= 0)
    throw new Error('presupuestoMs debe ser un número de milisegundos positivo')
  if (!Number.isFinite(nowMs) || nowMs < 0) throw new Error('nowMs debe ser un epoch válido')
  const n = Math.trunc(nItems)
  if (!Number.isFinite(n) || n < 0) throw new Error('nItems debe ser un entero >= 0')
  const stopAt = nowMs + presupuestoMs
  const cuotas: CuotaSubcuenta[] = []
  if (n === 0) return { stopAt, cuotas }
  const cuotaMs = presupuestoMs / n
  for (let i = 0; i < n; i++) {
    const franja = nowMs + i * cuotaMs
    const deadlineMs = Math.min(stopAt, franja + cuotaMs)
    cuotas.push({ deadlineMs, cuotaMs })
  }
  return { stopAt, cuotas }
}

/** true si el margen de la cuota ya se agotó: el corte se DECLARA, nunca se lanza como error. */
export function cuotaAgotada(deadlineMs: number, nowMs: number): boolean {
  return nowMs >= deadlineMs
}

/**
 * Cuántas subcuentas caben hoy con un tiempo útil para cada una (al menos una). Repartir entre todas a partes iguales
 * dejaba a cada una menos del mínimo al crecer el número de subcuentas, y entonces no se hacía ninguna.
 */
export function cuantasCaben(presupuestoMs: number, minimoMs: number, nItems: number): number {
  return Math.min(nItems, Math.max(1, Math.floor(presupuestoMs / minimoMs)))
}

/** Primero las que llevan más tiempo sin hacerse (las que nunca, delante). El resto entra en la siguiente pasada. */
export function porAntiguedad<T extends { id: string }>(items: T[], ultima: Map<string, string>): T[] {
  return [...items].sort(
    (a, b) => (ultima.get(a.id) ?? '').localeCompare(ultima.get(b.id) ?? '') || a.id.localeCompare(b.id)
  )
}

export type TurnoCron<T> = {
  /** Las que se atienden en esta pasada, cada una con su cuota anclada al presupuesto global. */
  atender: { item: T; cuota: CuotaSubcuenta }[]
  /** Las que quedan para la siguiente pasada: entran delante en el turno de mañana. */
  omitidas: T[]
}

/** Motivo único que se devuelve a una subcuenta que no entra en el turno de esta pasada. */
export const MOTIVO_SIN_TIEMPO = 'Sin tiempo en esta pasada: va primera en la siguiente'

/** Marca en la respuesta del cron las subcuentas que no entran en el turno (o no están configuradas). */
export function marcarOmitidas<T extends { slug: string }>(
  destino: Record<string, unknown>,
  subcuentas: T[],
  motivo: string = MOTIVO_SIN_TIEMPO
): void {
  for (const tn of subcuentas) destino[tn.slug] = { omitida: true, motivo }
}

/**
 * Reparte UNA pasada de cron entre los elementos elegibles (solo los que usan la integración):
 * caben tantos como quepan con un mínimo útil y se turnan para que ninguno se quede fuera siempre.
 * Primero los que llevan más tiempo sin hacerse; si no hay historial (o empatan, como los que
 * nunca corrieron), el desempate rota cada día para que la siguiente pasada atienda a otros.
 * Repartir entre TODAS las subcuentas dejaba a cada una por debajo del mínimo y ninguna se
 * hacía (caso real: Instagram, 19 al 26-dic-2026). Módulo puro: el reloj va inyectado.
 */
export function repartirTurno<T extends { id: string }>(
  items: T[],
  presupuestoMs: number,
  minimoMs: number,
  ultima: Map<string, string>,
  nowMs: number
): TurnoCron<T> {
  const caben = cuantasCaben(presupuestoMs, minimoMs, items.length)
  const porId = [...items].sort((a, b) => a.id.localeCompare(b.id))
  const inicio = porId.length
    ? (((Math.floor(nowMs / 86_400_000) * caben) % porId.length) + porId.length) % porId.length
    : 0
  const posicion = new Map<string, number>()
  porId.forEach((it, i) => posicion.set(it.id, (i - inicio + porId.length) % porId.length))
  const orden = [...items].sort(
    (a, b) =>
      (ultima.get(a.id) ?? '').localeCompare(ultima.get(b.id) ?? '') ||
      (posicion.get(a.id) ?? 0) - (posicion.get(b.id) ?? 0) ||
      a.id.localeCompare(b.id)
  )
  const { cuotas } = crearPresupuestoCron(presupuestoMs, nowMs, caben)
  return {
    atender: orden.slice(0, caben).map((item, i) => ({ item, cuota: cuotas[i] })),
    omitidas: orden.slice(caben),
  }
}
