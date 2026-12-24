'use client'

import { useMemo, useState } from 'react'
import { KPICard } from '@/components/os/DashboardKPICard'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { desglosarResultado, medirConCompra } from '@/lib/metrics/resultado-agendas'
import type { CitaTasa } from '@/lib/metrics/tasas-ventas'
import { OBJETIVO_ASISTENCIA, type TipoNegocio } from '@/lib/metrics/tipo-negocio'
import { formatNumber, formatPercent } from '@/lib/utils'

export type Dimension = 'fuente' | 'campana' | 'setter' | 'closer' | 'colaboradora'
export type FiltrosAgendas = Record<Dimension, string>
/** Solo para agrupar: para filtrar por fechas ya está el periodo. */
type Agrupacion = Dimension | 'mes' | 'dia' | 'hora'
export type CitaDesglosada = CitaTasa & Record<Agrupacion, string> & { compro: boolean }

export const TODAS = '__todas__'
export const SIN_FILTROS: FiltrosAgendas = {
  fuente: TODAS,
  campana: TODAS,
  setter: TODAS,
  closer: TODAS,
  colaboradora: TODAS,
}

const NOMBRE: Record<Dimension, { uno: string; todos: string }> = {
  fuente: { uno: 'Fuente', todos: 'Todas' },
  campana: { uno: 'Campaña', todos: 'Todas' },
  setter: { uno: 'Setter', todos: 'Todos' },
  closer: { uno: 'Closer', todos: 'Todos' },
  colaboradora: { uno: 'Colaboradora', todos: 'Todas' },
}

const AGRUPAR: Record<Agrupacion, string> = {
  ...(Object.fromEntries(Object.entries(NOMBRE).map(([k, v]) => [k, v.uno])) as Record<Dimension, string>),
  mes: 'Mes',
  dia: 'Día',
  hora: 'Hora',
}
const FECHAS = ['mes', 'dia', 'hora'] as const

export const cumpleFiltros = (cita: CitaDesglosada, filtros: FiltrosAgendas) =>
  (Object.keys(filtros) as Dimension[]).every((d) => filtros[d] === TODAS || filtros[d] === cita[d])

export function FiltrosDeAgendas({
  dimensiones,
  opciones,
  filtros,
  onChange,
}: {
  dimensiones: Dimension[]
  opciones: Record<Dimension, string[]>
  filtros: FiltrosAgendas
  onChange: (f: FiltrosAgendas) => void
}) {
  return (
    <>
      {dimensiones.map((d) => (
        <div key={d} className="min-w-0 space-y-1.5">
          <Label htmlFor={`filtro-${d}`} className="block text-xs text-muted-foreground">
            {NOMBRE[d].uno}
          </Label>
          <Select value={filtros[d]} onValueChange={(v) => onChange({ ...filtros, [d]: v })}>
            <SelectTrigger id={`filtro-${d}`} className="h-9 w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODAS}>{NOMBRE[d].todos}</SelectItem>
              {opciones[d].map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ))}
    </>
  )
}

function Fila({ nombre, r, total }: { nombre: string; r: ReturnType<typeof medirConCompra>; total?: boolean }) {
  const celda = (n: number, tasa?: number | null) => (
    <td className="px-4 py-2.5 text-right">
      {formatNumber(n)}
      {tasa !== undefined && (
        <span className="ml-2 inline-block w-14 text-muted-foreground">{formatPercent(tasa, 1)}</span>
      )}
    </td>
  )
  return (
    <tr className={`border-b border-border last:border-0 ${total ? 'font-semibold' : ''}`}>
      <th scope="row" className={`px-4 py-2.5 text-left ${total ? 'font-semibold' : 'font-normal'}`}>
        {nombre}
      </th>
      {celda(r.agendas)}
      {celda(r.asistidas, r.pctAsistencia)}
      {celda(r.compras, r.pctCompra)}
      {celda(r.noPresentadas, r.pctNoShow)}
      {celda(r.canceladas, r.pctCancelacion)}
      {celda(r.sinMarcar)}
      {celda(r.porCelebrar)}
    </tr>
  )
}

export function DesgloseAgendas({
  citas,
  dimensiones,
  tipoNegocio,
}: {
  citas: CitaDesglosada[]
  dimensiones: Dimension[]
  tipoNegocio: TipoNegocio | null
}) {
  const [por, setPor] = useState<Agrupacion>('fuente')
  const total = useMemo(() => medirConCompra(citas), [citas])
  const filas = useMemo(() => desglosarResultado(citas, (c) => c[por]), [citas, por])

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KPICard
          title="Agendas"
          value={formatNumber(total.agendas)}
          description={`${formatNumber(total.porCelebrar)} aún por celebrar`}
        />
        <KPICard
          title="Asistencia"
          value={formatPercent(total.pctAsistencia, 1)}
          description={`${total.asistidas} de ${total.resueltas} con resultado${tipoNegocio ? ` · objetivo ${OBJETIVO_ASISTENCIA[tipoNegocio]} %` : ''}`}
        />
        <KPICard
          title="No-show"
          value={formatPercent(total.pctNoShow, 1)}
          description={`${total.noPresentadas} de ${total.resueltas} con resultado`}
        />
        <KPICard
          title="Cancelación"
          value={formatPercent(total.pctCancelacion, 1)}
          description={`${total.canceladas} de ${total.agendas} agendas`}
        />
      </div>

      <section className="rounded-lg border border-border" aria-labelledby="desglose-agendas">
        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
          <h2 id="desglose-agendas" className="font-semibold text-foreground">
            Desglose
          </h2>
          <div
            role="group"
            aria-label="Agrupar por"
            className="flex flex-wrap rounded-lg border border-border p-1 text-xs"
          >
            {[...dimensiones, ...FECHAS].map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={por === d}
                onClick={() => setPor(d)}
                className="rounded-md px-3 py-1.5 text-muted-foreground hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground"
              >
                {AGRUPAR[d]}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full whitespace-nowrap text-sm text-foreground tabular-nums">
            <thead>
              <tr className="border-b border-border text-xs text-muted-foreground">
                <th className="px-4 py-2 text-left font-medium">{AGRUPAR[por]}</th>
                {['Agendas', 'Asistieron', 'Compraron', 'No-show', 'Canceladas', 'Sin marcar', 'Por celebrar'].map(
                  (c) => (
                    <th key={c} className="px-4 py-2 text-right font-medium">
                      {c}
                    </th>
                  )
                )}
              </tr>
            </thead>
            <tbody>
              {filas.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">
                    No hay agendas con estos filtros.
                  </td>
                </tr>
              ) : (
                <>
                  {filas.map((f) => (
                    <Fila key={f.clave} nombre={f.clave} r={f} />
                  ))}
                  <Fila nombre="Total" r={total} total />
                </>
              )}
            </tbody>
          </table>
        </div>
        <p className="border-t border-border p-4 text-xs text-muted-foreground">
          Asistencia y no-show: sobre las citas con resultado. Compra: sobre las asistidas, sin reservas abiertas.
          Cancelación: sobre todas las agendas. Las reprogramadas cuentan una vez, en su nueva fecha.
        </p>
      </section>
    </div>
  )
}
