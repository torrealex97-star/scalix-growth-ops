import { useMemo } from 'react'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import type { PeriodPreset } from '@/lib/filters/period'
import {
  DesgloseAgendas,
  FiltrosDeAgendas,
  SIN_FILTROS,
  TODAS,
  type CitaDesglosada,
  type Dimension,
  type FiltrosAgendas,
} from '@/components/appointments/DesgloseAgendas'
import { CitasSinMarcar } from '@/components/metrics/CitasSinMarcar'
import { PerfilesAgendas } from '@/components/insights/PerfilesAgendas'
import { COLOR_TASA, estadoAsistencia } from '@/lib/metrics/tasas-ventas'
import { OBJETIVO_ASISTENCIA, type TipoNegocio } from '@/lib/metrics/tipo-negocio'
import { formatCurrency, formatPercent } from '@/lib/utils'

// Extraído de crm/agendas/page.tsx (Fase 6/9): vista "métricas" (setters/closers) de Agendas —
// puramente presentacional, el padre sigue calculando setterMetrics/closerMetrics vía useMemo y
// posee el estado del filtro de periodo. Sin cambio de comportamiento respecto al bloque original.

type SetterMetricRow = {
  id: string
  name: string
  agendas: number
  programadas: number
  shows: number
  noShows: number
  seguimientos: number
  showRate: number | null
}

type CloserMetricRow = {
  id: string
  name: string
  asignadas: number
  programadas: number
  showsAtendidos: number
  seguimientos: number
  cierres: number
  closeRate: number | null
  closeRateAgendas: number | null
  closeRateOfertas: number | null
  motivoOfertas: string | null
  ingresos: number
}

// Flecha + delta de puntos porcentuales vs el periodo anterior (verde si sube, rojo si baja).
function RateDelta({
  current,
  previous,
  hasPrevPeriod,
}: {
  current: number | null
  previous: number | null
  hasPrevPeriod: boolean
}) {
  if (!hasPrevPeriod || current === null || previous === null) return null
  const delta = current - previous
  if (Math.abs(delta) < 0.05) return <span className="text-2xs text-muted-foreground ml-1.5">· = vs. anterior</span>
  const up = delta > 0
  return (
    <span className={`text-2xs ml-1.5 ${up ? 'text-emerald-400' : 'text-red-400'}`}>
      {up ? '▲' : '▼'} {formatPercent(Math.abs(delta), 1).replace('%', ' pp')} vs. anterior
    </span>
  )
}

interface AgendasMetricsViewProps {
  metricsPeriodPreset: PeriodPreset
  onMetricsPeriodPresetChange: (preset: PeriodPreset) => void
  metricsCustomFrom: string
  metricsCustomTo: string
  onMetricsCustomFromChange: (v: string) => void
  onMetricsCustomToChange: (v: string) => void
  setterMetrics: SetterMetricRow[]
  prevSetterMetrics: SetterMetricRow[]
  closerMetrics: CloserMetricRow[]
  prevCloserMetrics: CloserMetricRow[]
  hasPrevPeriod: boolean
  tipoNegocio: TipoNegocio | null
  sinMarcar: number
  /** Del periodo y con los filtros puestos. */
  citas: (CitaDesglosada & { id: string })[]
  /** Del periodo, sin filtros: de aquí salen las opciones. */
  citasSinFiltrar: CitaDesglosada[]
  dimensiones: Dimension[]
  filtros: FiltrosAgendas
  onFiltrosChange: (f: FiltrosAgendas) => void
}

export function AgendasMetricsView({
  metricsPeriodPreset,
  onMetricsPeriodPresetChange,
  metricsCustomFrom,
  metricsCustomTo,
  onMetricsCustomFromChange,
  onMetricsCustomToChange,
  setterMetrics,
  prevSetterMetrics,
  closerMetrics,
  prevCloserMetrics,
  hasPrevPeriod,
  tipoNegocio,
  sinMarcar,
  citas,
  citasSinFiltrar,
  dimensiones,
  filtros,
  onFiltrosChange,
}: AgendasMetricsViewProps) {
  const opciones = useMemo(() => {
    // La opción elegida se conserva aunque el periodo nuevo no la tenga: si no, el filtro se vería vacío.
    const de = (d: Dimension) =>
      [...new Set([...citasSinFiltrar.map((c) => c[d]), ...(filtros[d] === TODAS ? [] : [filtros[d]])])].sort((a, b) =>
        a.localeCompare(b, 'es')
      )
    return {
      fuente: de('fuente'),
      campana: de('campana'),
      setter: de('setter'),
      closer: de('closer'),
      colaboradora: de('colaboradora'),
    }
  }, [citasSinFiltrar, filtros])
  const hayFiltros = dimensiones.some((d) => filtros[d] !== TODAS)

  return (
    <div className="space-y-8">
      <PeriodFilterBar
        preset={metricsPeriodPreset}
        onPresetChange={onMetricsPeriodPresetChange}
        customFrom={metricsCustomFrom}
        customTo={metricsCustomTo}
        onCustomFromChange={onMetricsCustomFromChange}
        onCustomToChange={onMetricsCustomToChange}
        hasActiveFilters={hayFiltros}
        onClear={() => onFiltrosChange(SIN_FILTROS)}
      >
        <FiltrosDeAgendas dimensiones={dimensiones} opciones={opciones} filtros={filtros} onChange={onFiltrosChange} />
      </PeriodFilterBar>
      <DesgloseAgendas citas={citas} dimensiones={dimensiones} tipoNegocio={tipoNegocio} />
      <PerfilesAgendas citas={citas} />
      {/* Setters */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-semibold text-foreground">Setters</h2>
          <CitasSinMarcar n={sinMarcar} />
        </div>
        <p className="text-xs text-muted-foreground">
          Asistencia: asistidas / (asistidas + no presentadas).{' '}
          {tipoNegocio
            ? `Objetivo: ${OBJETIVO_ASISTENCIA[tipoNegocio]} % o más (${tipoNegocio.toUpperCase()}).`
            : 'Sin objetivo: elige B2C o B2B en Ajustes.'}
        </p>
        <div className="rounded-lg border border-border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="text-muted-foreground">Setter</TableHead>
                <TableHead className="text-muted-foreground">Agendas</TableHead>
                <TableHead className="text-muted-foreground">Agendadas</TableHead>
                <TableHead className="text-muted-foreground">Asistencias</TableHead>
                <TableHead className="text-muted-foreground">No asistieron</TableHead>
                <TableHead className="text-muted-foreground">Seguimiento</TableHead>
                <TableHead className="text-muted-foreground">Tasa de asistencia</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {setterMetrics.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                    No hay setters activos
                  </TableCell>
                </TableRow>
              ) : (
                setterMetrics.map((m) => (
                  <TableRow key={m.id} className="border-border hover:bg-card/50">
                    <TableCell className="text-foreground text-sm font-medium">{m.name}</TableCell>
                    <TableCell className="text-foreground text-sm">{m.agendas}</TableCell>
                    <TableCell className="text-blue-400 text-sm">{m.programadas}</TableCell>
                    <TableCell className="text-foreground text-sm">{m.shows}</TableCell>
                    <TableCell className="text-foreground text-sm">{m.noShows}</TableCell>
                    <TableCell className="text-indigo-300 text-sm">{m.seguimientos}</TableCell>
                    <TableCell
                      className={`text-sm font-semibold ${COLOR_TASA[estadoAsistencia(m.showRate, tipoNegocio)]}`}
                    >
                      {formatPercent(m.showRate, 1)}
                      <RateDelta
                        current={m.showRate}
                        previous={prevSetterMetrics.find((p) => p.id === m.id)?.showRate ?? null}
                        hasPrevPeriod={hasPrevPeriod}
                      />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Closers */}
      <div className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">Closers</h2>
        <div className="rounded-lg border border-border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow className="border-border hover:bg-transparent">
                <TableHead className="text-muted-foreground">Closer</TableHead>
                <TableHead className="text-muted-foreground">Asignadas</TableHead>
                <TableHead className="text-muted-foreground">Agendadas</TableHead>
                <TableHead className="text-muted-foreground">Asistencias</TableHead>
                <TableHead className="text-muted-foreground">Seguimiento</TableHead>
                <TableHead className="text-muted-foreground">Cierres</TableHead>
                <TableHead className="text-muted-foreground">Cierre / asistidas</TableHead>
                <TableHead className="text-muted-foreground">Cierre / agendas</TableHead>
                <TableHead className="text-muted-foreground">Cierre / ofertas</TableHead>
                <TableHead className="text-muted-foreground">Facturación</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {closerMetrics.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={10} className="text-center py-8 text-muted-foreground">
                    No hay closers activos
                  </TableCell>
                </TableRow>
              ) : (
                closerMetrics.map((m) => (
                  <TableRow key={m.id} className="border-border hover:bg-card/50">
                    <TableCell className="text-foreground text-sm font-medium">{m.name}</TableCell>
                    <TableCell className="text-foreground text-sm">{m.asignadas}</TableCell>
                    <TableCell className="text-blue-400 text-sm">{m.programadas}</TableCell>
                    <TableCell className="text-foreground text-sm">{m.showsAtendidos}</TableCell>
                    <TableCell className="text-indigo-300 text-sm">{m.seguimientos}</TableCell>
                    <TableCell className="text-foreground text-sm">{m.cierres}</TableCell>
                    <TableCell className="text-foreground text-sm font-semibold">
                      {formatPercent(m.closeRate, 1)}
                      <RateDelta
                        current={m.closeRate}
                        previous={prevCloserMetrics.find((p) => p.id === m.id)?.closeRate ?? null}
                        hasPrevPeriod={hasPrevPeriod}
                      />
                    </TableCell>
                    <TableCell className="text-foreground text-sm">{formatPercent(m.closeRateAgendas, 1)}</TableCell>
                    <TableCell className="text-foreground text-sm">
                      {formatPercent(m.closeRateOfertas, 1)}
                      {m.motivoOfertas && m.showsAtendidos > 0 && (
                        <span className="block max-w-48 whitespace-normal text-2xs text-muted-foreground">
                          {m.motivoOfertas}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-foreground text-sm">{formatCurrency(m.ingresos)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>
    </div>
  )
}
