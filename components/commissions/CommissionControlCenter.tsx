'use client'

import { toast } from 'sonner'
import { Estado, FilaFicha, FilaVacia, MenuFila, Persona, TONO, Tabla, sinDecimales } from '@/components/cobros/tabla'
import { cn, formatCurrency } from '@/lib/utils'
import {
  buildTeamCommissionSummary,
  completarConPersonasSinComisiones,
  commissionSettlementSummary,
  nextMonthKey,
  type CommissionDashboardRow,
  type PersonaComisionable,
} from '@/lib/commissions/dashboard'
import { previsionQueSePagaEn } from '@/lib/commissions/mensual'
import type { FilaFutura } from '@/lib/commissions/future-response'
import type { ParticipantType } from '@/lib/types/database'

type FutureCommission = Pick<FilaFutura, 'dueDate' | 'amount'> & Partial<Pick<FilaFutura, 'exento' | 'estado'>>

/** Enlace personal de una persona, ya resuelto por la pantalla; `motivo` dice qué falta cuando no hay `url`. */
export type EnlacePanel = { url: string | null; nombre: string | null; motivo: 'sin_codigo' | 'sin_destino' | null }

const copiarEnlace = async (enlace: EnlacePanel) => {
  if (!enlace.url) return
  try {
    await navigator.clipboard.writeText(enlace.url)
    toast.success('Enlace personal copiado', { description: enlace.nombre ?? undefined })
  } catch {
    toast.error('No se pudo copiar el enlace')
  }
}

const ROLE_LABEL: Record<ParticipantType, string> = {
  setter: 'Setter',
  closer: 'Closer',
  affiliate: 'Colaborador clásico',
  collaborator: 'Colaborador',
  cold_caller: 'Cold Caller',
}

const monthLabel = (key: string) => {
  const [year, month] = key.split('-').map(Number)
  return new Date(year, month - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
}

const MAX_BARRAS = 6

const PASOS = [
  {
    clave: 'toApprove',
    nombre: 'Falta aprobar',
    personal: 'Por aprobar',
    nota: 'ya cobrada, en revisión',
    color: TONO.ambar,
  },
  { clave: 'readyToPay', nombre: 'Lista para pagar', personal: 'Por pagar', nota: 'aprobada', color: TONO.marca },
  { clave: 'paid', nombre: 'Ya pagado', personal: 'Pagada', nota: 'liquidado', color: TONO.tenue },
] as const

/** La liquidación del mes en curso y lo previsto para el siguiente. */
export function LoQueSePaga({
  filas,
  future,
  futureError,
  personal,
  conPagado = false,
}: {
  /** Sin filtro de fechas: lo que se paga este mes se generó casi todo el anterior. */
  filas: CommissionDashboardRow[]
  future: FutureCommission[]
  futureError: string | null
  personal: boolean
  /** La cifra grande incluye lo ya pagado: es lo que cobra en el mes, no lo que falta. */
  conPagado?: boolean
}) {
  const settlement = commissionSettlementSummary(filas)
  // Una cuota se paga el mes SIGUIENTE a su vencimiento (motor: getLiquidationMonth): la previsión del mes que
  // viene son las que vencen ESTE mes y siguen sin cobrar. Impagos y exentas quedan fuera.
  const nextProjected = previsionQueSePagaEn(future as FilaFutura[], nextMonthKey())
  const currentObligation = settlement.toApprove + settlement.readyToPay
  const enPasos = PASOS.reduce((t, p) => t + Math.max(settlement[p.clave], 0), 0)
  return (
    <section className="dashboard-card min-w-0 p-5" aria-labelledby="settlement-heading">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="settlement-heading" className="text-sm font-semibold">
          {personal ? 'Lo que cobras este mes' : 'Qué hay que pagar este mes'}
        </h2>
        <span className="text-xs text-muted-foreground">{monthLabel(settlement.current)}</span>
      </div>
      <p className="mt-2 text-3xl font-bold tracking-tight tabular-nums">
        {sinDecimales(currentObligation + (conPagado ? settlement.paid : 0))}
      </p>
      <div className="mt-4 flex h-2.5 gap-1 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden>
        {enPasos > 0 &&
          PASOS.filter((p) => settlement[p.clave] > 0).map((p) => (
            <span
              key={p.clave}
              className="h-full"
              style={{ width: `${(settlement[p.clave] / enPasos) * 100}%`, background: p.color }}
            />
          ))}
      </div>
      <dl className="mt-4 space-y-2.5 text-sm">
        {PASOS.map((p) => (
          <div key={p.clave} className="flex items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: p.color }} aria-hidden />
            <dt className="min-w-0 truncate">
              {personal ? p.personal : p.nombre} <span className="text-muted-foreground">· {p.nota}</span>
            </dt>
            <dd className="ml-auto font-semibold tabular-nums">{formatCurrency(settlement[p.clave])}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 border-t border-border pt-3 text-sm">
        {futureError ? (
          <p className="text-amber-400" role="alert">
            No se ha podido calcular {monthLabel(settlement.next)}: no se han podido leer las cuotas por cobrar.
          </p>
        ) : (
          <p className="flex flex-wrap items-baseline justify-between gap-x-3">
            <span className="text-muted-foreground">Previsto para {monthLabel(settlement.next)}</span>
            <span className="font-semibold tabular-nums">
              {formatCurrency(settlement.nextCommitted + nextProjected)}
            </span>
            <span className="w-full text-xs text-muted-foreground">
              {formatCurrency(settlement.nextCommitted)} ya generados · {formatCurrency(nextProjected)} si los clientes
              pagan su cuota
            </span>
          </p>
        )}
      </div>
    </section>
  )
}

export function CommissionControlCenter({
  rows,
  filasSinFecha,
  personal = false,
  future,
  futureError = null,
  loading,
  restricted,
  tenant,
  personasSinFilas = [],
  enlaces = {},
}: {
  rows: CommissionDashboardRow[]
  /** Las mismas filas SIN el filtro de fechas: lo que se paga este mes se generó casi todo el anterior. */
  filasSinFecha: CommissionDashboardRow[]
  /** Quien mira ve solo lo suyo: es quien cobra, no quien paga. */
  personal?: boolean
  future: FutureCommission[]
  /** Error de carga de /commissions/future: la previsión de cobro sujeta no se muestra
   *  a 0 (parecería que no hay nada por cobrar); se anuncia el fallo con reintentar. */
  futureError?: string | null
  loading: boolean
  restricted: boolean
  tenant: string
  /** Equipo comisionable (ya filtrado por persona/tipo/búsqueda): se muestra a 0 si aún no tiene comisiones. */
  personasSinFilas?: PersonaComisionable[]
  /** Enlace personal por id de usuario (solo administración). */
  enlaces?: Record<string, EnlacePanel>
}) {
  const settlement = commissionSettlementSummary(filasSinFecha)
  const team = completarConPersonasSinComisiones(buildTeamCommissionSummary(rows), restricted ? [] : personasSinFilas)
  // «A quién» reparte la cifra de «Qué hay que pagar este mes»: mismas filas, mismo mes de pago.
  const conPendiente = buildTeamCommissionSummary(
    filasSinFecha.filter((r) => String(r.liquidation_month || r.created_at).slice(0, 7) === settlement.current)
  )
    .filter((row) => row.outstanding > 0)
    .sort((a, b) => b.outstanding - a.outstanding)
  const maxPendiente = Math.max(...conPendiente.map((row) => row.outstanding), 0)

  return (
    <div className="space-y-6" aria-busy={loading}>
      <div className={cn('grid gap-4', !restricted && !personal && 'lg:grid-cols-2')}>
        <LoQueSePaga filas={filasSinFecha} future={future} futureError={futureError} personal={personal} />

        {!restricted && !personal && (
          <section className="dashboard-card min-w-0 p-5" aria-labelledby="quien-heading">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="quien-heading" className="text-sm font-semibold">
                A quién
              </h2>
              <span className="text-xs text-muted-foreground">{monthLabel(settlement.current)}</span>
            </div>
            {conPendiente.length ? (
              <ul className="mt-4 space-y-3.5">
                {conPendiente.slice(0, MAX_BARRAS).map((p) => (
                  <li key={`${p.userId}-${p.participantType}`}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate">
                        {p.name} <span className="text-muted-foreground">· {ROLE_LABEL[p.participantType]}</span>
                      </span>
                      <span className="font-semibold tabular-nums">{formatCurrency(p.outstanding)}</span>
                    </div>
                    <div className="h-2 rounded-full bg-foreground/[0.07]" aria-hidden>
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-brand-500/55 to-brand-500"
                        style={{ width: `${(p.outstanding / maxPendiente) * 100}%` }}
                      />
                    </div>
                  </li>
                ))}
                {conPendiente.length > MAX_BARRAS && (
                  <li className="text-xs text-muted-foreground">y {conPendiente.length - MAX_BARRAS} más</li>
                )}
              </ul>
            ) : (
              <p className="py-14 text-center text-sm text-muted-foreground">Nada pendiente de pagar este mes.</p>
            )}
          </section>
        )}
      </div>

      <section aria-labelledby="team-heading" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="team-heading" className="text-sm font-semibold">
            {personal ? 'De dónde sale' : 'Por persona'}
          </h2>
          <p className="text-xs text-muted-foreground">
            {personal
              ? 'Con los filtros de arriba.'
              : 'Una misma venta puede contar para su setter y para su closer: no sumes la columna.'}
          </p>
        </div>
        <Tabla columnas={['Persona', 'Facturado', 'Cobrado', 'Comisión', 'Pendiente', 'Pagada', '']}>
          {!team.length && <FilaVacia columnas={7}>Nadie con estos filtros.</FilaVacia>}
          {team.map((person) => {
            const href = restricted ? null : `/${tenant}/comisiones?member=${person.userId}`
            const enlace = !restricted && enlaces[person.userId] ? enlaces[person.userId] : null
            return (
              <FilaFicha key={`${person.userId}-${person.participantType}`} href={href}>
                <td className="max-w-64 p-3">
                  <Persona href={href} nombre={person.name} detalle={ROLE_LABEL[person.participantType]} />
                </td>
                <td className="p-3 tabular-nums text-muted-foreground">{formatCurrency(person.booked)}</td>
                <td className="p-3 tabular-nums">{formatCurrency(person.collected)}</td>
                <td className="p-3 tabular-nums">{formatCurrency(person.generated)}</td>
                <td className="p-3 font-semibold tabular-nums">{formatCurrency(person.outstanding)}</td>
                <td className="p-3 tabular-nums text-muted-foreground">{formatCurrency(person.paid)}</td>
                <td className="p-3">
                  <div className="flex items-center justify-end gap-2">
                    {enlace && !enlace.url && (
                      <span
                        title={
                          enlace.motivo === 'sin_codigo'
                            ? 'Sin código de atribución: sus ventas no se le asignan solas'
                            : 'Sin destino de enlace para este rol'
                        }
                      >
                        <Estado tono="ambar">Sin enlace</Estado>
                      </span>
                    )}
                    <MenuFila
                      etiqueta={`Acciones de ${person.name}`}
                      acciones={[
                        !!href && { texto: 'Ver sus comisiones', href },
                        !!enlace?.url && { texto: 'Copiar enlace', onClick: () => void copiarEnlace(enlace) },
                        enlace?.motivo === 'sin_codigo' && {
                          texto: 'Generar su código',
                          href: `/${tenant}/settings/users`,
                        },
                        enlace?.motivo === 'sin_destino' && {
                          texto: 'Configurar el enlace',
                          href: `/${tenant}/recursos/enlaces`,
                        },
                      ]}
                    />
                  </div>
                </td>
              </FilaFicha>
            )
          })}
        </Tabla>
      </section>
    </div>
  )
}
