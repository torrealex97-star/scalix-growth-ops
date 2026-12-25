'use client'

import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { DollarSign, Download, Plus } from 'lucide-react'
import {
  Chips,
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  Tabla,
  useFicha,
  type Tono,
} from '@/components/cobros/tabla'
import { DeDondeVienen, VendidoEnPeriodo } from '@/components/sales/ResumenVentas'
import { Button } from '@/components/ui/button'
import { DateRangeCalendarPopover } from '@/components/ui/calendar-popover'
import { EmptyState } from '@/components/ui/empty-state'
import { SearchBox, normalizeText, phoneMatches } from '@/components/ui/search-box'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DEFAULT_PERIOD,
  PERIOD_LABELS,
  PERIOD_PRESETS_MESES,
  downloadCSV,
  getPeriodRange,
  inPeriod,
  periodFileTag,
  toDateInputValue,
  type PeriodPreset,
} from '@/lib/filters/period'
import { nombreMetodo } from '@/lib/sales/importes-venta'
import { serieVentas } from '@/lib/sales/serie-ventas'
import { createClient } from '@/lib/supabase/client'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { useTenant, useTenantId } from '@/lib/tenant-context'
import { formatCurrency, formatDate } from '@/lib/utils'

type Cobro = {
  id: string
  sale_id: string
  collected_at: string | null
  gross_amount: number
  commissionable_amount: number | null
  payment_method: string | null
  is_eligible_for_commission: boolean
  status: string
  sales: {
    contact_id: string | null
    contacts: { full_name: string | null; email: string | null; phone: string | null } | null
    payment_plans: { name: string | null } | null
  } | null
}

const COLUMNAS =
  'id, sale_id, collected_at, gross_amount, commissionable_amount, payment_method, is_eligible_for_commission, status, sales(contact_id, contacts(full_name, email, phone), payment_plans(name))'

const ESTADOS: Record<string, { texto: string; plural: string; tono: Tono }> = {
  collected: { texto: 'Cobrado', plural: 'Cobrados', tono: 'verde' },
  disputed: { texto: 'Disputado', plural: 'Disputados', tono: 'rojo' },
  reversed: { texto: 'Revertido', plural: 'Revertidos', tono: 'gris' },
}

const diaDe = (c: Cobro) => (c.collected_at ? toDateInputValue(new Date(c.collected_at)) : null)

export default function CollectionsPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const router = useRouter()
  const ficha = useFicha()
  // `null`: aún sin leer o ilegible. Un fallo de lectura no es «no hay cobros».
  const [cobros, setCobros] = useState<Cobro[] | null>(null)
  const [error, setError] = useState(false)
  const [intento, setIntento] = useState(0)

  const [q, setQ] = useState('')
  const [comision, setComision] = useState('all')
  const [estado, setEstado] = useState('all')
  const [periodo, setPeriodo] = useState<PeriodPreset>(DEFAULT_PERIOD)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')

  useEffect(() => {
    let vigente = true
    setError(false)
    fetchAllRows<Cobro>(
      () =>
        createClient()
          .from('collections')
          .select(COLUMNAS)
          .eq('tenant_id', tenantId)
          .order('collected_at', { ascending: false })
          .order('id') as never
    ).then((r) => {
      if (!vigente) return
      if (r.error || r.truncated) setError(true)
      else setCobros(r.rows)
    })
    return () => {
      vigente = false
    }
  }, [tenantId, intento])

  const rango = useMemo(() => getPeriodRange(periodo, desde, hasta), [periodo, desde, hasta])

  /** Todo menos el estado: los recuentos de los chips salen de aquí. */
  const enVista = useMemo(() => {
    const nq = normalizeText(q.trim())
    return (cobros ?? []).filter((c) => {
      const ct = c.sales?.contacts
      if (
        nq &&
        ![ct?.full_name, ct?.email, c.sales?.payment_plans?.name].some((t) => normalizeText(t || '').includes(nq)) &&
        !phoneMatches(ct?.phone, q)
      )
        return false
      if (comision !== 'all' && c.is_eligible_for_commission !== (comision === 'yes')) return false
      return inPeriod(c.collected_at, rango)
    })
  }, [cobros, q, comision, rango])

  const filas = useMemo(() => enVista.filter((c) => estado === 'all' || c.status === estado), [enVista, estado])

  const resumen = useMemo(() => {
    const dentro = enVista.filter((c) => c.status === 'collected')
    const hoy = toDateInputValue()
    const fin = rango.to ? toDateInputValue(rango.to) : hoy
    const porMetodo = new Map<string, { channel: string; count: number; revenue: number }>()
    for (const c of dentro) {
      const channel = nombreMetodo(c.payment_method)
      const m = porMetodo.get(channel) ?? { channel, count: 0, revenue: 0 }
      m.count += 1
      m.revenue += Number(c.gross_amount || 0)
      porMetodo.set(channel, m)
    }
    return {
      n: dentro.length,
      total: dentro.reduce((t, c) => t + Number(c.gross_amount || 0), 0),
      metodos: [...porMetodo.values()].sort((a, b) => b.revenue - a.revenue),
      serie: serieVentas(
        dentro.map((c) => ({ fecha: diaDe(c), importe: Number(c.gross_amount || 0) })),
        rango.from ? toDateInputValue(rango.from) : null,
        fin < hoy ? fin : hoy
      ),
    }
  }, [enVista, rango])

  const conFiltros = !!q || comision !== 'all' || estado !== 'all' || periodo !== 'all'
  const limpiar = () => {
    setQ('')
    setComision('all')
    setEstado('all')
    setPeriodo('all')
    setDesde('')
    setHasta('')
  }

  const exportar = () =>
    downloadCSV(
      `cobros_${periodFileTag(periodo, desde, hasta)}.csv`,
      ['Fecha', 'Cliente', 'Plan', 'Importe', 'Método', 'Comisiona ya', 'Estado'],
      filas.map((c) => [
        c.collected_at ? formatDate(c.collected_at) : '',
        c.sales?.contacts?.full_name ?? '',
        c.sales?.payment_plans?.name ?? '',
        c.gross_amount,
        nombreMetodo(c.payment_method),
        c.is_eligible_for_commission ? 'Sí' : 'No',
        ESTADOS[c.status]?.texto ?? c.status,
      ])
    )

  const nuevo = () => router.push(`/${tenant}/finanzas/cobros/cobros/new`)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Cobros</h1>
          <p className="mt-1 text-sm text-muted-foreground">¿Cuánto ha entrado, de quién y por dónde?</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={exportar} disabled={!filas.length}>
            <Download className="h-4 w-4" />
            Exportar CSV
          </Button>
          <Button onClick={nuevo}>
            <Plus className="h-4 w-4" />
            Registrar cobro
          </Button>
        </div>
      </div>

      {error ? (
        <EmptyState
          icon={DollarSign}
          title="No se han podido cargar los cobros"
          description="No significa que no haya: no se han podido leer."
          action={
            <Button variant="outline" onClick={() => setIntento((n) => n + 1)}>
              Reintentar
            </Button>
          }
        />
      ) : !cobros ? (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
            <Skeleton className="h-64" />
            <Skeleton className="h-64" />
          </div>
          <Skeleton className="h-80" />
        </div>
      ) : !cobros.length ? (
        <EmptyState
          icon={DollarSign}
          title="Todavía no hay cobros"
          description="Los de Stripe entran solos. Los demás se registran a mano."
          action={<Button onClick={nuevo}>Registrar el primero</Button>}
        />
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
            <VendidoEnPeriodo
              titulo="Cobrado"
              unidad={['cobro', 'cobros']}
              nota="antes de devoluciones"
              periodo={PERIOD_LABELS[periodo].toLowerCase()}
              vendido={resumen.total}
              ventas={resumen.n}
              serie={resumen.serie}
            />
            <DeDondeVienen
              titulo="Por dónde entra"
              nota="método de pago"
              ayuda="Método guardado en cada cobro. «Sin indicar» son cobros sin método registrado."
              unidad={['cobro', 'cobros']}
              canales={resumen.metodos}
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <SearchBox
              value={q}
              onChange={setQ}
              placeholder="Nombre, email, teléfono o plan…"
              className="w-full sm:w-72"
            />
            <Select value={periodo} onValueChange={(v) => setPeriodo(v as PeriodPreset)}>
              <SelectTrigger className="w-full sm:w-44" aria-label="Periodo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PERIOD_PRESETS_MESES.map((p) => (
                  <SelectItem key={p} value={p}>
                    {PERIOD_LABELS[p]}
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
            <Select value={comision} onValueChange={setComision}>
              <SelectTrigger className="w-full sm:w-44" aria-label="Comisión">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Con y sin comisión</SelectItem>
                <SelectItem value="yes">Ya comisionan</SelectItem>
                <SelectItem value="no">Aún no comisionan</SelectItem>
              </SelectContent>
            </Select>
            {conFiltros && (
              <button type="button" onClick={limpiar} className="text-sm text-muted-foreground hover:text-foreground">
                Quitar filtros
              </button>
            )}
          </div>

          <Chips
            etiqueta="Estado del cobro"
            valor={estado}
            onCambio={setEstado}
            opciones={[
              { key: 'all', label: 'Todos', n: enVista.length },
              ...Object.entries(ESTADOS).map(([key, e]) => ({
                key,
                label: e.plural,
                n: enVista.filter((c) => c.status === key).length,
              })),
            ]}
          />

          <Tabla columnas={['Fecha', 'Persona', 'Importe', 'Método', 'Comisión', 'Estado', '']}>
            {!filas.length && <FilaVacia columnas={7}>Ningún cobro con estos filtros.</FilaVacia>}
            {filas.map((c) => {
              const venta = `/${tenant}/ventas/registro/${c.sale_id}`
              const href = ficha(c.sales?.contact_id) ?? venta
              const nombre = c.sales?.contacts?.full_name || 'Sin nombre'
              const e = ESTADOS[c.status]
              return (
                <FilaFicha key={c.id} href={href}>
                  <td className="whitespace-nowrap p-3 text-muted-foreground">
                    {c.collected_at ? formatDate(c.collected_at) : '—'}
                  </td>
                  <td className="max-w-64 p-3">
                    <Persona href={href} nombre={nombre} detalle={c.sales?.payment_plans?.name} />
                  </td>
                  <td className="p-3 font-semibold tabular-nums">{formatCurrency(c.gross_amount)}</td>
                  <td className="p-3 text-muted-foreground">{nombreMetodo(c.payment_method)}</td>
                  <td className="p-3">
                    <p className={c.is_eligible_for_commission ? undefined : 'text-muted-foreground'}>
                      {c.is_eligible_for_commission ? 'Ya comisiona' : 'Aún no'}
                    </p>
                    {c.commissionable_amount != null && (
                      <p className="text-xs text-muted-foreground tabular-nums">
                        sobre {formatCurrency(c.commissionable_amount)}
                      </p>
                    )}
                  </td>
                  <td className="p-3">
                    <Estado tono={e?.tono ?? 'gris'}>{e?.texto ?? c.status}</Estado>
                  </td>
                  <td className="p-3 text-right">
                    <MenuFila
                      etiqueta={`Acciones de ${nombre}`}
                      acciones={[
                        { texto: 'Ver la venta', href: venta },
                        {
                          texto: 'Registrar otro cobro',
                          href: `/${tenant}/finanzas/cobros/cobros/new?saleId=${c.sale_id}`,
                        },
                      ]}
                    />
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
          <p className="text-xs text-muted-foreground">
            {filas.length} de {cobros.length} cobros
          </p>
        </>
      )}
    </div>
  )
}
