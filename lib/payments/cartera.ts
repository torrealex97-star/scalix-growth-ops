// CARTERA: qué ha pagado y qué debe cada venta. Una sola cuenta para Cobros, Morosidad y el registro de ventas.
// El reparto del dinero entre cuotas es el de docs/MONEY.md D14 (lib/sales/cuotas-cubiertas.ts).

import {
  estadoRealDeCuotas,
  TOLERANCIA_CUOTA_EUR,
  type CobroDeVenta,
  type CuotaDeCalendario,
  type EstadoReal,
} from '@/lib/sales/cuotas-cubiertas'
import { addDaysYmd } from '@/lib/dates/business'
import { cierraElCaso, cubierta, DIAS_SIN_CALENDARIO, type Revision } from '@/lib/payments/revision-cobro'

export type Etapa = 'impago' | 'al_dia' | 'falta' | 'reserva' | 'completado'

export const ETAPAS: { key: Etapa; label: string }[] = [
  { key: 'impago', label: 'Impago' },
  { key: 'al_dia', label: 'Al día' },
  { key: 'falta', label: 'Falta sin cuota' },
  { key: 'reserva', label: 'Reserva' },
  { key: 'completado', label: 'Completado' },
]

/** Un tramo de la barra de pagos. `sin_cuota`: dinero que falta y que ninguna cuota reclama. */
export type Tramo = 'pagado' | 'vencido' | 'pendiente' | 'sin_cuota'

export type CuotaCartera = {
  id: string
  numero: number
  vence: string | null
  importe: number
  /** Lo que queda por entrar de esta cuota. */
  falta: number
  estado: EstadoReal
}

export type Situacion = {
  cobrado: number
  vencido: number
  porVencer: number
  sinCuota: number
  etapa: Etapa
  cuotas: CuotaCartera[]
  /** Entrada (si la hay) y cuotas, en orden de pago. Vacío si la venta no tiene calendario. */
  tramos: Tramo[]
  /** Lo siguiente por cobrar: la cuota vencida más antigua o la próxima. */
  proxima: string | null
}

const num = (v: unknown) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}
const euros = (n: number) => Math.round(n * 100) / 100
const suma = (a: readonly number[]) => euros(a.reduce((t, n) => t + n, 0))

export function situacionDeVenta(v: {
  precio: number | string | null
  cobros: readonly CobroDeVenta[]
  cuotas: readonly CuotaDeCalendario[]
  reservaAbierta: boolean
  hoy: string
}): Situacion {
  const real = estadoRealDeCuotas(v)
  const cuotas: CuotaCartera[] = v.cuotas
    .filter((q) => real.has(q.id))
    .sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'))
    .map((q) => ({
      id: q.id,
      numero: num(q.installment_number),
      vence: q.due_date,
      importe: num(q.expected_gross_amount),
      ...real.get(q.id)!,
    }))
  const cobrado = suma(
    v.cobros.filter((c) => (c.status ?? 'collected') === 'collected').map((c) => num(c.gross_amount))
  )
  const vencido = suma(cuotas.filter((q) => q.estado === 'vencida').map((q) => q.falta))
  const porVencer = suma(cuotas.filter((q) => q.estado === 'pendiente').map((q) => q.falta))
  const resto = euros(Math.max(num(v.precio) - cobrado - vencido - porVencer, 0))
  const sinCuota = resto > TOLERANCIA_CUOTA_EUR ? resto : 0

  const etapa: Etapa = v.reservaAbierta
    ? 'reserva'
    : vencido > 0
      ? 'impago'
      : porVencer > 0
        ? 'al_dia'
        : sinCuota > 0
          ? 'falta'
          : 'completado'

  const entrada = num(v.precio) - suma(cuotas.map((q) => q.importe))
  const tramos: Tramo[] = cuotas.length
    ? [
        ...(entrada > TOLERANCIA_CUOTA_EUR ? [sinCuota > 0 ? ('sin_cuota' as const) : ('pagado' as const)] : []),
        ...cuotas.map((q): Tramo =>
          q.estado === 'vencida' ? 'vencido' : q.estado === 'pendiente' ? 'pendiente' : 'pagado'
        ),
      ]
    : []

  return {
    cobrado,
    vencido,
    porVencer,
    sinCuota,
    etapa,
    cuotas,
    tramos,
    proxima: cuotas.find((q) => q.estado === 'vencida' || q.estado === 'pendiente')?.vence ?? null,
  }
}

/** Días desde el vencimiento hasta hoy: positivo = retraso, 0 = vence hoy, negativo = falta. */
export function diasDeRetraso(vence: string, hoy: string): number {
  return Math.round((Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${vence.slice(0, 10)}T00:00:00Z`)) / 86_400_000)
}

/** Qué toca hacer con una cuota según los días de retraso (SOP de gestión de cobros). */
export const PASOS_RECLAMACION = [
  { key: 'recordatorio', label: 'Recordatorio', cuando: '7 días antes', desde: -7, hasta: -1 },
  { key: 'aviso', label: 'Aviso', cuando: 'Vence hoy', desde: 0, hasta: 0 },
  { key: 'amistoso', label: 'Amistoso', cuando: 'Días 1–3', desde: 1, hasta: 3 },
  { key: 'formal', label: 'Formal', cuando: 'Días 4–6', desde: 4, hasta: 6 },
  { key: 'suspension', label: 'Avisar suspensión', cuando: 'Días 7–9', desde: 7, hasta: 9 },
  { key: 'accesos', label: 'Retirar accesos', cuando: 'Día 10', desde: 10, hasta: 10 },
  { key: 'expediente', label: 'Expediente', cuando: 'Días 11–30', desde: 11, hasta: 30 },
  { key: 'legal', label: 'Legal', cuando: 'Más de 30', desde: 31, hasta: Infinity },
] as const
export type PasoReclamacion = (typeof PASOS_RECLAMACION)[number]

export const pasoReclamacion = (dias: number): PasoReclamacion | null =>
  PASOS_RECLAMACION.find((p) => dias >= p.desde && dias <= p.hasta) ?? null

/** Fila que devuelve `finanzas/control-pagos`: una venta viva con su situación de cobro. */
export type VentaCartera = Situacion & {
  id: string
  contactId: string | null
  contacto: string
  email: string | null
  telefono: string | null
  producto: string
  plan: string | null
  financiera: string | null
  pagosDelPlan: number | null
  closer: string | null
  fecha: string | null
  precio: number
  /** Es de quien mira (su setter/closer, o de su cartera) o quien mira lleva los cobros de todos. */
  propia: boolean
  /** Cuotas marcadas a mano como morosas. */
  morosas: string[]
  /** Cuotas del alumno con la financiera: solo control, no es caja nuestra. */
  vigiladas: { id: string; numero: number; vence: string | null; importe: number; vencida: boolean }[]
  /** Cobrado por mes natural del negocio (AAAA-MM). */
  cobradoPorMes: Record<string, number>
  ultimoIntento: { nota: string; cuando: string; quien: string } | null
  /** Qué se decidió al revisar su impago. */
  revision: Revision | null
}

const ORDEN: Etapa[] = ['impago', 'al_dia', 'falta', 'reserva', 'completado']
export const pesoEtapa = (e: Etapa) => ORDEN.indexOf(e)

/** Primero lo que hay que reclamar (más antiguo antes) y al final lo que ya está completo. */
export function ordenDeCobro(a: { etapa: Etapa; proxima: string | null }, b: { etapa: Etapa; proxima: string | null }) {
  return pesoEtapa(a.etapa) - pesoEtapa(b.etapa) || (a.proxima ?? '9999').localeCompare(b.proxima ?? '9999')
}

export type FilaPersona = VentaCartera & { ventas: number }

/** Junta las ventas de una misma persona. Una venta sin contacto va sola: no se sabe de quién es. */
export function porPersona(ventas: readonly VentaCartera[]): FilaPersona[] {
  const grupos = new Map<string, VentaCartera[]>()
  for (const v of ventas) {
    const k = v.contactId ?? `venta:${v.id}`
    grupos.set(k, [...(grupos.get(k) ?? []), v])
  }
  return [...grupos.values()].map((g) => {
    const orden = [...g].sort(ordenDeCobro)
    if (g.length === 1) return { ...g[0], ventas: 1 }
    // Una reserva abierta no es venta (D8): si hay ventas de verdad, no suma en el precio.
    const reales = orden.filter((v) => v.etapa !== 'reserva')
    const base = reales.length ? reales : orden
    return {
      ...orden[0],
      producto: [...new Set(orden.map((v) => v.producto))].join(' + '),
      precio: suma(base.map((v) => v.precio)),
      cobrado: suma(base.map((v) => v.cobrado)),
      vencido: suma(base.map((v) => v.vencido)),
      porVencer: suma(base.map((v) => v.porVencer)),
      sinCuota: suma(base.map((v) => v.sinCuota)),
      cuotas: base.flatMap((v) => v.cuotas),
      tramos: base.every((v) => v.tramos.length) ? base.flatMap((v) => v.tramos) : [],
      ventas: g.length,
    }
  })
}

/** Reparto de lo vendido. Las reservas abiertas no son venta (D8) y quedan fuera. */
export function resumenCartera(ventas: readonly VentaCartera[]) {
  const reales = ventas.filter((v) => v.etapa !== 'reserva')
  return {
    ventas: reales.length,
    vendido: suma(reales.map((v) => v.precio)),
    cobrado: suma(reales.map((v) => v.cobrado)),
    vencido: suma(reales.map((v) => v.vencido)),
    porVencer: suma(reales.map((v) => v.porVencer)),
    sinCuota: suma(reales.map((v) => v.sinCuota)),
  }
}

/** Entradas por mes: 3 meses atrás, el actual y 2 por delante. */
export function entradasPorMes(ventas: readonly VentaCartera[], hoy: string) {
  const [a, m] = hoy.split('-').map(Number)
  return [-3, -2, -1, 0, 1, 2].map((d) => {
    const f = new Date(Date.UTC(a, m - 1 + d, 1))
    const ym = f.toISOString().slice(0, 7)
    const cuotas = ventas.flatMap((v) => v.cuotas).filter((q) => q.vence?.startsWith(ym))
    return {
      ym,
      mes: f.toLocaleDateString('es-ES', { month: 'short', timeZone: 'UTC' }),
      cobrado: suma(ventas.map((v) => v.cobradoPorMes[ym] ?? 0)),
      vencido: suma(cuotas.filter((q) => q.estado === 'vencida').map((q) => q.falta)),
      previsto: suma(cuotas.filter((q) => q.estado === 'pendiente').map((q) => q.falta)),
    }
  })
}

/** Una cuota en la lista de Morosidad, con su venta y lo que toca hacer. */
export type CuotaMorosidad = CuotaCartera & {
  venta: VentaCartera
  /** Días de retraso; `null` si la cuota no tiene fecha. */
  dias: number | null
  paso: PasoReclamacion | null
  morosa: boolean
  /** La lleva la financiera: se enseña, pero ni se reclama ni suma. */
  vigilada: boolean
  /** No es una cuota: es dinero que falta en una venta sin calendario. */
  sinCalendario: boolean
  /** Falta decir qué ha pasado con ella. */
  porRevisar: boolean
}

export type ListaMorosidad = 'revisar' | 'hoy' | 'vencidas' | 'mes' | 'proximas' | 'sin_enlazar' | 'todas'

/** Sin calendario no es impago si la paga la financiera o si la venta es de esta semana: su cobro puede estar de camino. */
const faltaDecidir = (v: VentaCartera, hoy: string) =>
  !v.vigiladas.length && (!v.fecha || addDaysYmd(v.fecha.slice(0, 10), DIAS_SIN_CALENDARIO) <= hoy)

/** Todas las cuotas, las más atrasadas primero. */
export function cuotasDeMorosidad(ventas: readonly VentaCartera[], hoy: string): CuotaMorosidad[] {
  return ventas
    .flatMap((venta) =>
      [
        ...venta.cuotas.map((q) => ({ ...q, vigilada: false, sinCalendario: false })),
        ...venta.vigiladas.map((q) => ({
          ...q,
          falta: q.importe,
          estado: q.vencida ? ('vencida' as const) : ('pendiente' as const),
          vigilada: true,
          sinCalendario: false,
        })),
        // Sin esta fila, quien dejó de pagar una venta sin calendario no aparecía en ninguna lista.
        ...(venta.etapa === 'falta' && !venta.cuotas.length
          ? [
              {
                id: `venta:${venta.id}`,
                numero: 0,
                vence: null,
                importe: venta.sinCuota,
                falta: venta.sinCuota,
                estado: 'pendiente' as const,
                vigilada: false,
                sinCalendario: true,
              },
            ]
          : []),
      ].map((q): CuotaMorosidad => {
        const dias = q.vence ? diasDeRetraso(q.vence, hoy) : null
        const debe = q.estado === 'vencida' || q.estado === 'pendiente'
        return {
          ...q,
          venta,
          dias,
          porRevisar:
            !q.vigilada &&
            (q.estado === 'vencida' || (q.sinCalendario && faltaDecidir(venta, hoy))) &&
            !cubierta(venta.revision, q.vence, hoy),
          paso: debe && !q.vigilada && dias != null && !cierraElCaso(venta.revision) ? pasoReclamacion(dias) : null,
          morosa: venta.morosas.includes(q.id),
        }
      })
    )
    .sort((a, b) => (b.dias ?? -Infinity) - (a.dias ?? -Infinity))
}

/** Lo vencido se cuenta siempre entero: una cuota de hace meses se sigue debiendo aunque se mire este mes. */
export function enLista(q: CuotaMorosidad, lista: ListaMorosidad, hoy: string): boolean {
  switch (lista) {
    case 'revisar':
      return q.porRevisar
    case 'hoy':
      return q.paso != null
    case 'vencidas':
      return q.estado === 'vencida'
    case 'mes':
      return q.estado === 'pendiente' && !!q.vence?.startsWith(hoy.slice(0, 7))
    case 'proximas':
      return q.estado === 'pendiente' && !!q.vence && q.vence.slice(0, 7) > hoy.slice(0, 7)
    case 'sin_enlazar':
      return q.estado === 'sin_enlazar'
    default:
      return true
  }
}
