'use client'

import { useMemo, useState } from 'react'
import { Download, Wallet } from 'lucide-react'
import { GraficasCargando, QueEntraCadaMes, QueHaEntrado } from '@/components/cobros/GraficasCobros'
import { DialogoIntento } from '@/components/cobros/RegistrarIntento'
import {
  BarraPagos,
  Chips,
  EstadoCobro,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  Tabla,
  sinDecimales,
  useFicha,
} from '@/components/cobros/tabla'
import { useCartera } from '@/components/cobros/useCartera'
import { Button } from '@/components/ui/button'
import { DateRangeCalendarPopover } from '@/components/ui/calendar-popover'
import { SearchBox, normalizeText, phoneMatches } from '@/components/ui/search-box'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  downloadCSV,
  getPeriodRange,
  inPeriod,
  PERIOD_LABELS,
  PERIOD_PRESETS_STANDARD,
  periodFileTag,
  type PeriodPreset,
} from '@/lib/filters/period'
import { useMostrarMas } from '@/lib/hooks/useMostrarMas'
import {
  diasDeRetraso,
  ETAPAS,
  ordenDeCobro,
  porPersona,
  type Etapa,
  type FilaPersona,
  type VentaCartera,
} from '@/lib/payments/cartera'
import { PERMISSIONS, type AppRole } from '@/lib/auth/permissions'
import { useSesion, useTenant } from '@/lib/tenant-context'
import { cn, formatDate } from '@/lib/utils'

const COLUMNAS = ['Persona', 'Cuotas', 'Pagado', 'Próxima', 'Estado', '']

function Proxima({ fila, hoy }: { fila: VentaCartera; hoy: string }) {
  if (!fila.proxima) return <span className="text-muted-foreground">—</span>
  const d = diasDeRetraso(fila.proxima, hoy)
  return (
    <div title={formatDate(fila.proxima)}>
      {d > 0 ? (
        <span className="font-medium text-red-400">hace {d === 1 ? '1 día' : `${d} días`}</span>
      ) : d === 0 ? (
        <span className="font-semibold">hoy</span>
      ) : (
        <span>en {d === -1 ? '1 día' : `${-d} días`}</span>
      )}
    </div>
  )
}

export default function PaymentsPipelinePage() {
  const tenant = useTenant()
  const sesion = useSesion()
  const puedeAnotar = !!sesion && (sesion.isSuperAdmin || PERMISSIONS.canManagePayments(sesion.rol as AppRole))
  const ficha = useFicha()
  const { ventas, hoy, fuera, cargando, error, cargar, anotar } = useCartera()

  const [vista, setVista] = useState<'persona' | 'venta'>('persona')
  // «Siempre» por defecto: una venta de hace meses sigue debiendo dinero, y el mes en curso la escondía.
  const [periodo, setPeriodo] = useState<PeriodPreset>('all')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [q, setQ] = useState('')
  const [intentoDe, setIntentoDe] = useState<VentaCartera | null>(null)
  const [etapa, setEtapa] = useState<Etapa | 'todos'>('todos')

  const delPeriodo = useMemo(() => {
    const rango = getPeriodRange(periodo, desde, hasta)
    return ventas.filter((v) => inPeriod(v.fecha, rango))
  }, [ventas, periodo, desde, hasta])

  // Cada venta es de su equipo: quien no lleva los cobros de todos ve aquí y en el resumen solo las suyas.
  const propias = useMemo(() => delPeriodo.filter((v) => v.propia), [delPeriodo])

  const filas = useMemo<FilaPersona[]>(() => {
    const base = vista === 'persona' ? porPersona(delPeriodo) : propias.map((v) => ({ ...v, ventas: 1 }))
    const nq = normalizeText(q.trim())
    return base
      .filter(
        (v) =>
          !nq ||
          normalizeText(v.contacto).includes(nq) ||
          normalizeText(v.email ?? '').includes(nq) ||
          normalizeText(v.producto).includes(nq) ||
          phoneMatches(v.telefono, q)
      )
      .sort(ordenDeCobro)
  }, [vista, delPeriodo, propias, q])

  const visiblesEtapa = etapa === 'todos' ? filas : filas.filter((f) => f.etapa === etapa)
  const { visibles, restantes, mostrarMas } = useMostrarMas(visiblesEtapa, `${vista}${etapa}${q}${periodo}`)

  const exportar = () =>
    downloadCSV(
      `pipeline_pagos_${periodFileTag(periodo, desde, hasta)}.csv`,
      [
        'Contacto',
        'Producto',
        'Closer',
        'Facturado',
        'Cobrado',
        'Vencido',
        'Por vencer',
        'Sin cuota',
        'Estado',
        'Próximo vencimiento',
      ],
      visiblesEtapa.map((f) => [
        f.contacto,
        f.producto,
        f.closer ?? '',
        f.precio,
        f.cobrado,
        f.vencido,
        f.porVencer,
        f.sinCuota,
        ETAPAS.find((e) => e.key === f.etapa)?.label ?? '',
        f.proxima ? formatDate(f.proxima) : '',
      ])
    )

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-600/20">
            <Wallet className="h-5 w-5 text-brand-400" aria-hidden />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Pipeline de pagos</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Estado de cobro de cada venta, de reserva a pago completado
            </p>
          </div>
        </div>
        <Button variant="outline" onClick={exportar} disabled={cargando || !visiblesEtapa.length}>
          <Download className="mr-2 h-4 w-4" aria-hidden />
          Exportar CSV
        </Button>
      </div>

      {error ? (
        <div role="alert" className="dashboard-card flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
          {error}
          <Button size="sm" variant="outline" onClick={() => void cargar()}>
            Reintentar
          </Button>
        </div>
      ) : (
        <>
          {cargando ? (
            <GraficasCargando />
          ) : (
            <div className="grid gap-4 lg:grid-cols-[1fr_1.25fr]">
              <QueHaEntrado ventas={propias} />
              <QueEntraCadaMes ventas={propias} hoy={hoy} />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <SearchBox value={q} onChange={setQ} placeholder="Nombre, email o teléfono…" className="w-full sm:w-64" />
            <Select value={periodo} onValueChange={(v) => setPeriodo(v as PeriodPreset)}>
              <SelectTrigger className="w-full sm:w-52" aria-label="Cuándo se vendió">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIOD_PRESETS_STANDARD.map((p) => (
                  <SelectItem key={p} value={p}>
                    Vendido: {p === 'all' ? 'siempre' : PERIOD_LABELS[p].toLowerCase()}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {periodo === 'custom' && (
              <DateRangeCalendarPopover
                from={desde}
                to={hasta}
                onFromChange={setDesde}
                onToChange={setHasta}
                className="w-full sm:w-72"
              />
            )}
            {fuera > 0 && (
              <span className="text-xs text-muted-foreground">
                {fuera === 1 ? '1 venta cancelada o devuelta' : `${fuera} ventas canceladas o devueltas`}, fuera de aquí
              </span>
            )}
          </div>

          <div role="tablist" aria-label="Agrupar" className="flex gap-1 border-b border-border">
            {(['persona', 'venta'] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="tab"
                aria-selected={vista === v}
                onClick={() => setVista(v)}
                className={cn(
                  '-mb-px border-b-2 px-3 py-2 text-sm transition-colors',
                  vista === v
                    ? 'border-brand-500 font-medium text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                )}
              >
                {v === 'persona' ? 'Por persona' : 'Por venta'}
              </button>
            ))}
          </div>

          <Chips
            etiqueta="Estado de cobro"
            valor={etapa}
            onCambio={setEtapa}
            opciones={[
              { key: 'todos', label: 'Todos', n: filas.length },
              ...ETAPAS.map((e) => ({ ...e, n: filas.filter((f) => f.etapa === e.key).length })),
            ]}
          />

          <Tabla columnas={vista === 'venta' ? ['Venta', ...COLUMNAS.slice(1)] : COLUMNAS}>
            {cargando ? (
              [0, 1, 2, 3, 4].map((i) => (
                <tr key={i} className="border-b border-border/50 last:border-0">
                  <td colSpan={COLUMNAS.length} className="p-3">
                    <Skeleton className="h-9" />
                  </td>
                </tr>
              ))
            ) : !visibles.length ? (
              <FilaVacia columnas={COLUMNAS.length}>
                {ventas.length ? 'Nadie con estos filtros.' : 'Todavía no hay ventas con pagos.'}
              </FilaVacia>
            ) : (
              visibles.map((f) => {
                const href = ficha(f.contactId)
                const vencidas = f.cuotas.filter((c) => c.estado === 'vencida').length
                return (
                  <FilaFicha key={f.id} href={href}>
                    <td className="max-w-64 p-3">
                      <Persona
                        href={href}
                        nombre={f.contacto}
                        detalle={
                          vista === 'venta'
                            ? [f.producto, f.fecha && formatDate(f.fecha), f.closer && `C · ${f.closer}`]
                                .filter(Boolean)
                                .join(' · ')
                            : f.producto
                        }
                      />
                    </td>
                    <td className="w-60 p-3">
                      <BarraPagos
                        tramos={f.tramos}
                        cobrado={f.cobrado}
                        precio={f.precio}
                        reserva={f.etapa === 'reserva'}
                      />
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {f.etapa === 'reserva'
                          ? `Seña de ${sinDecimales(f.cobrado)}`
                          : f.tramos.length
                            ? `${f.tramos.filter((t) => t === 'pagado').length} de ${f.tramos.length} pagos`
                            : f.pagosDelPlan && f.pagosDelPlan > 1
                              ? 'Sin calendario de cuotas'
                              : 'Pago único'}
                      </p>
                    </td>
                    <td className="whitespace-nowrap p-3 tabular-nums">
                      <p className="font-semibold">{sinDecimales(f.cobrado)}</p>
                      <p className="text-xs text-muted-foreground">de {sinDecimales(f.precio)}</p>
                    </td>
                    <td className="whitespace-nowrap p-3">
                      <Proxima fila={f} hoy={hoy} />
                    </td>
                    <td className="p-3">
                      <EstadoCobro etapa={f.etapa} vencidas={vencidas} sinCuota={f.sinCuota} />
                    </td>
                    <td className="w-12 p-3 text-right">
                      <MenuFila
                        etiqueta={`Más opciones de ${f.contacto}`}
                        acciones={[
                          href ? { texto: 'Abrir ficha', href } : null,
                          puedeAnotar ? { texto: 'Registrar intento', onClick: () => setIntentoDe(f) } : null,
                          href ? { texto: 'Ver la venta', href: `/${tenant}/ventas/registro/${f.id}` } : null,
                        ]}
                      />
                    </td>
                  </FilaFicha>
                )
              })
            )}
          </Tabla>
          {restantes > 0 && (
            <Button variant="outline" size="sm" onClick={mostrarMas}>
              Mostrar más ({restantes})
            </Button>
          )}
          <DialogoIntento venta={intentoDe} onCerrar={() => setIntentoDe(null)} onGuardado={anotar} />
        </>
      )}
    </div>
  )
}
