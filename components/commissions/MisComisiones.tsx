'use client'

// COMISIONES DE UNA SETTER: cuánto cobra, cuándo y de qué cliente. Los datos los carga la página, que ya los pide
// filtrados por su usuario; aquí no hay equipo, tipos ni enlaces (viven en Recursos de venta).

import { useMemo, useState, type ReactNode } from 'react'
import { Download } from 'lucide-react'
import { Chips, Estado, FilaFicha, FilaVacia, Persona, Tabla, sinDecimales, type Tono } from '@/components/cobros/tabla'
import { LoQueSePaga } from '@/components/commissions/CommissionControlCenter'
import { CommissionMonthlyStatement } from '@/components/commissions/CommissionMonthlyStatement'
import { Button } from '@/components/ui/button'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import type { CommissionDashboardRow } from '@/lib/commissions/dashboard'
import {
  ESTADOS_DETALLE,
  detallePersonal,
  type EstadoDetalle,
  type FilaDetalle,
} from '@/lib/commissions/detalle-personal'
import type { FilaFutura } from '@/lib/commissions/future-response'
import { impagosVencidos } from '@/lib/commissions/mensual'
import { etiquetaMesLarga } from '@/lib/commissions/meses'
import { downloadCSV } from '@/lib/filters/period'
import { useMostrarMas } from '@/lib/hooks/useMostrarMas'
import { formatCurrency, formatDate, formatPercent } from '@/lib/utils'

const TONO_DE: Record<EstadoDetalle, Tono> = {
  por_aprobar: 'gris',
  por_pagar: 'marca',
  pagada: 'verde',
  futura: 'gris',
  impago: 'ambar',
  descuento: 'rojo',
}
const TIPO = { nuevo: 'Venta nueva', recurrente: 'Recurrencia', ajuste: 'Ajuste' } as const
const ORDEN = Object.keys(ESTADOS_DETALLE) as EstadoDetalle[]
const COLUMNAS = ['Cliente', 'Pago del cliente', 'Tu comisión', 'La cobras en', 'Estado']

export function MisComisiones({
  filas,
  futuras,
  errorFuturas,
  cargando,
  fallo,
  onRecargar,
  hrefVenta,
  onReintentar,
  factura,
}: {
  filas: CommissionDashboardRow[]
  futuras: FilaFutura[]
  errorFuturas: string | null
  cargando: boolean
  /** No se pudieron leer sus comisiones: se dice, nunca se pinta 0 €. */
  fallo: boolean
  onRecargar: () => void
  hrefVenta: (saleId: string) => string
  onReintentar: () => void
  /** Adjuntar y consultar sus facturas. */
  factura: ReactNode
}) {
  const [q, setQ] = useState('')
  const [mes, setMes] = useState('todos')
  const [estado, setEstado] = useState<EstadoDetalle | 'todas'>('todas')

  const todas = useMemo(() => detallePersonal(filas, futuras), [filas, futuras])
  const meses = useMemo(
    () => [...new Set(todas.flatMap((f) => (f.mes ? [f.mes] : [])))].sort((a, b) => b.localeCompare(a)),
    [todas]
  )
  const delFiltro = useMemo(() => {
    const nq = normalizeText(q.trim())
    return todas.filter((f) => (mes === 'todos' || f.mes === mes) && (!nq || normalizeText(f.cliente).includes(nq)))
  }, [todas, q, mes])
  const visibles = useMemo(
    () => (estado === 'todas' ? delFiltro : delFiltro.filter((f) => f.estado === estado)),
    [delFiltro, estado]
  )
  const { visibles: pagina, restantes, mostrarMas } = useMostrarMas(visibles, visibles)

  const suma = (lista: readonly FilaDetalle[], de: (f: FilaDetalle) => number) => lista.reduce((t, f) => t + de(f), 0)
  const generadas = delFiltro.filter((f) => f.estado !== 'futura' && f.estado !== 'impago')
  const vendido = useMemo(() => {
    const ventas = new Map(filas.map((f) => [f.sale_id, Number(f.sales?.gross_amount || 0)]))
    return [...new Set(generadas.map((f) => f.saleId))].reduce((t, id) => t + (ventas.get(id as string) ?? 0), 0)
  }, [filas, generadas])
  const comision = suma(generadas, (f) => f.importe)
  const pagada = suma(
    generadas.filter((f) => f.estado === 'pagada'),
    (f) => f.importe
  )
  const totales = [
    { nombre: 'Vendido', valor: vendido },
    {
      nombre: 'Cobrado al cliente',
      valor: suma(
        generadas.filter((f) => f.estado !== 'descuento'),
        (f) => f.base
      ),
    },
    { nombre: 'Tu comisión', valor: comision },
    { nombre: 'Pagada', valor: pagada },
    { nombre: 'Pendiente', valor: comision - pagada },
  ]

  const exportar = () =>
    downloadCSV(
      `mis_comisiones_${mes}.csv`,
      ['Cliente', 'Tipo', 'Pago del cliente', 'Importe del pago', '%', 'Comisión', 'La cobras en', 'Estado'],
      visibles.map((f) => [
        f.cliente,
        TIPO[f.tipo],
        f.fecha ? formatDate(f.fecha) : '',
        f.base,
        f.percent,
        f.importe,
        f.mes ?? '',
        ESTADOS_DETALLE[f.estado],
      ])
    )

  const cabecera = (
    <div>
      <h1 className="text-2xl font-bold text-foreground">Comisiones</h1>
      <p className="mt-1 text-sm text-muted-foreground">Cuánto cobras, cuándo y de qué cliente.</p>
    </div>
  )
  if (fallo)
    return (
      <div className="space-y-6">
        {cabecera}
        <div role="alert" className="dashboard-card flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
          <span>No se pudieron leer tus comisiones. No significa que no tengas.</span>
          <Button variant="outline" size="sm" onClick={onRecargar}>
            Reintentar
          </Button>
        </div>
        {factura}
      </div>
    )

  return (
    <div className="space-y-6">
      {cabecera}

      {cargando ? (
        <Skeleton className="h-64" />
      ) : (
        <LoQueSePaga filas={filas} future={futuras} futureError={errorFuturas} personal conPagado />
      )}

      <CommissionMonthlyStatement
        rows={filas}
        basis={filas}
        future={futuras}
        futureError={errorFuturas}
        loading={cargando}
        personas={[]}
        selectedMemberId="all"
        esEquipo={false}
        personal
        impagos={impagosVencidos(futuras)}
        onSelectMember={() => {}}
        onFilterMonth={(m) => {
          setMes(m)
          setEstado('todas')
          setQ('')
          document.getElementById('detalle-comisiones')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
        }}
        onRetryFuture={onReintentar}
      />

      {factura}

      <section id="detalle-comisiones" className="scroll-mt-4 space-y-4" aria-labelledby="detalle-titulo">
        <h2 id="detalle-titulo" className="text-lg font-semibold text-foreground">
          Cliente a cliente
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          <SearchBox value={q} onChange={setQ} placeholder="Cliente…" className="w-full sm:w-64" />
          <Select value={mes} onValueChange={setMes}>
            <SelectTrigger className="w-full sm:w-56" aria-label="Mes en que la cobras">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todos los meses</SelectItem>
              {[...new Set([...(mes === 'todos' ? [] : [mes]), ...meses])].map((m) => (
                <SelectItem key={m} value={m}>
                  {etiquetaMesLarga(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="outline" onClick={exportar} disabled={!visibles.length} className="sm:ml-auto">
            <Download />
            Exportar CSV
          </Button>
        </div>

        <dl className="dashboard-card grid grid-cols-2 gap-x-4 gap-y-5 p-5 sm:grid-cols-5">
          {totales.map((t) => (
            <div key={t.nombre}>
              <dt className="text-sm text-muted-foreground">{t.nombre}</dt>
              <dd className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">{sinDecimales(t.valor)}</dd>
            </div>
          ))}
        </dl>

        <Chips
          valor={estado}
          onCambio={setEstado}
          etiqueta="Estado"
          opciones={[
            { key: 'todas' as EstadoDetalle | 'todas', label: 'Todas', n: delFiltro.length },
            ...ORDEN.map((e) => ({
              key: e as EstadoDetalle | 'todas',
              label: ESTADOS_DETALLE[e],
              n: delFiltro.filter((f) => f.estado === e).length,
            })).filter((o) => o.n > 0 || o.key === estado),
          ]}
        />
        {errorFuturas && (
          <p role="alert" className="text-sm text-amber-400">
            No se pudieron leer las comisiones futuras: aquí solo sale lo ya generado.{' '}
            <button type="button" onClick={onReintentar} className="font-medium underline">
              Reintentar
            </button>
          </p>
        )}
        {cargando ? (
          <Skeleton className="h-48" />
        ) : (
          <Tabla columnas={COLUMNAS}>
            {!pagina.length && (
              <FilaVacia columnas={COLUMNAS.length}>
                {todas.length ? 'No hay comisiones con estos filtros.' : 'Todavía no tienes comisiones.'}
              </FilaVacia>
            )}
            {pagina.map((f) => {
              const href = f.saleId ? hrefVenta(f.saleId) : null
              return (
                <FilaFicha key={f.id} href={href}>
                  <td className="max-w-64 p-3">
                    <Persona href={href} nombre={f.cliente} detalle={TIPO[f.tipo]} />
                  </td>
                  <td className="p-3 tabular-nums">
                    {formatCurrency(f.base)}
                    <p className="text-xs text-muted-foreground">
                      {f.estado === 'futura' || f.estado === 'impago' ? 'Vence el ' : ''}
                      {f.fecha ? formatDate(f.fecha) : 'Sin fecha'}
                    </p>
                  </td>
                  <td className="p-3 font-semibold tabular-nums">
                    {formatCurrency(f.importe)}
                    <p className="text-xs font-normal text-muted-foreground">
                      {formatPercent(f.percent, Number.isInteger(f.percent) ? 0 : 1)}
                    </p>
                  </td>
                  <td className="p-3">{f.mes ? etiquetaMesLarga(f.mes) : 'Cuando pague'}</td>
                  <td className="p-3">
                    <Estado tono={TONO_DE[f.estado]}>
                      {f.enRevision ? 'Pago en revisión' : ESTADOS_DETALLE[f.estado]}
                    </Estado>
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
        )}
        {restantes > 0 && (
          <Button variant="outline" size="sm" onClick={mostrarMas}>
            Mostrar más ({restantes})
          </Button>
        )}
      </section>
    </div>
  )
}
