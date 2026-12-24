'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useEffect, useMemo, useState } from 'react'
import { resolverScopeColaborador, contactIdsDeScope } from '@/lib/collaborators/scope'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { CreditCard, Plus } from 'lucide-react'
import {
  BarraPagos,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  Tabla,
  sinDecimales,
  useFicha,
} from '@/components/cobros/tabla'
import { diasDeRetraso } from '@/lib/payments/cartera'
import { formatCurrency, formatDate, capitalizeName } from '@/lib/utils'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { isLeadership, type AppRole } from '@/lib/auth/permissions'
import type { Contact, PaymentPlan, Product } from '@/lib/types/database'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  getPeriodRange,
  PERIOD_LABELS,
  PERIOD_PRESETS_STANDARD,
  toDateInputValue,
  type PeriodPreset,
} from '@/lib/filters/period'
import { DateRangeCalendarPopover } from '@/components/ui/calendar-popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { patronContiene } from '@/lib/search/like'

type ReservationRow = {
  id: string
  contact_id: string
  product_id: string | null
  payment_plan_id: string | null
  gross_amount: number
  sale_date: string
  reservation_amount: number | null
  reservation_completed_at: string | null
  closer_id: string | null
  setter_id: string | null
  contacts: Pick<Contact, 'full_name' | 'email'> | null
  products: Pick<Product, 'id' | 'name'> | null
  payment_plans: Pick<PaymentPlan, 'method' | 'name'> | null
}

export default function ReservasPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const router = useRouter()
  const ficha = useFicha()
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const [refundRow, setRefundRow] = useState<ReservationRow | null>(null)
  const [refundPreview, setRefundPreview] = useState<{
    status: string
    amountCents: number
    paymentReference?: string
    outsideWindow?: boolean
  } | null>(null)
  const [refundError, setRefundError] = useState<string | null>(null)
  const [refunding, setRefunding] = useState(false)
  const [allowOutsideWindow, setAllowOutsideWindow] = useState(false)
  const canRefund = !!sesion && (sesion.isSuperAdmin || ['admin', 'director'].includes(sesion.rol ?? ''))

  async function refundReservation(row: ReservationRow, confirm = false) {
    setRefunding(true)
    setRefundError(null)
    try {
      const response = await fetch(`/api/${tenant}/evergreen/sales/reservation-refund`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          saleId: row.id,
          confirm,
          allowOutsideWindow,
          amountCents: confirm ? refundPreview?.amountCents : undefined,
        }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'No se pudo comprobar el reembolso.')
      setRefundPreview(data)
      if (data.status === 'succeeded') {
        toast.success('Reserva reembolsada en Stripe y registrada en la app')
        setRefundRow(null)
        setReload((n) => n + 1)
      }
    } catch (error) {
      setRefundError(error instanceof Error ? error.message : 'No se pudo confirmar el reembolso.')
    } finally {
      setRefunding(false)
    }
  }
  const [q, setQ] = useState('')
  const [reservations, setReservations] = useState<ReservationRow[]>([])
  const [completed, setCompleted] = useState<ReservationRow[]>([])
  const [referencePriceByProduct, setReferencePriceByProduct] = useState<Record<string, number>>({})

  // Filtro de periodo (§4 del pipeline): mismo estándar que el resto de pantallas de ventas.
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('all')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')

  // Alta manual de reserva: prefill del flujo de nueva venta con el plan de reserva del producto.
  const [newOpen, setNewOpen] = useState(false)
  const [products, setProducts] = useState<Pick<Product, 'id' | 'name'>[]>([])
  const [newProductId, setNewProductId] = useState('')
  const [newContactId, setNewContactId] = useState('')
  const [newContactSearch, setNewContactSearch] = useState('')
  const [contactResults, setContactResults] = useState<Pick<Contact, 'id' | 'full_name' | 'email'>[]>([])

  // Editar / eliminar (registros manuales: siempre recuperables si uno se equivoca).
  const [editRow, setEditRow] = useState<ReservationRow | null>(null)
  const [editAmount, setEditAmount] = useState('')
  const [editDate, setEditDate] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)
  const [deleteRow, setDeleteRow] = useState<ReservationRow | null>(null)
  const [deleting, setDeleting] = useState(false)

  const periodRange = useMemo(
    () => getPeriodRange(periodPreset, customFrom, customTo),
    [periodPreset, customFrom, customTo]
  )

  const inPeriod = (date: string | null | undefined) => {
    if (periodPreset === 'all') return true
    if (!date) return false
    const d = new Date(date)
    if (periodRange.from && d < periodRange.from) return false
    if (periodRange.to && d > periodRange.to) return false
    return true
  }

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true)
      setLoadError(null)
      const supabase = createClient()

      if (!sesion) {
        setLoading(false)
        return
      }
      const myId = sesion.userId
      const roleKey = sesion.rol as AppRole | null
      const canViewAll = roleKey ? isLeadership(roleKey) : false

      const cols =
        'id, contact_id, product_id, payment_plan_id, gross_amount, sale_date, reservation_amount, reservation_completed_at, closer_id, setter_id, contacts(full_name,email), products(id,name), payment_plans(method,name)'

      // COLABORADORA: ve SOLO las reservas de los contactos atribuidos a ella (no es closer ni setter de nadie, así que
      // el filtro por closer/setter la dejaba sin nada). Fail-closed: sin contactos, ninguna reserva.
      const scopeColab = await resolverScopeColaborador(supabase, myId, tenantId)
      const contactIds = await contactIdsDeScope(supabase, tenantId, scopeColab)

      const abiertas = (lote?: string[]) => {
        let q = supabase
          .from('sales')
          .select(cols.replace('payment_plans(', 'payment_plans!inner('))
          .eq('tenant_id', tenantId)
          .eq('payment_plans.method', 'reserva')
          .in('status', ['active', 'partial_refund'])
          .is('reservation_completed_at', null)
          .order('sale_date', { ascending: false })
        if (lote) q = q.in('contact_id', lote)
        else if (!canViewAll && myId) q = q.or(`closer_id.eq.${myId},setter_id.eq.${myId}`)
        return q
      }
      const completadas = (lote?: string[]) => {
        let q = supabase
          .from('sales')
          .select(cols)
          .eq('tenant_id', tenantId)
          .not('reservation_completed_at', 'is', null)
          .order('reservation_completed_at', { ascending: false })
        if (lote) q = q.in('contact_id', lote)
        else if (!canViewAll && myId) q = q.or(`closer_id.eq.${myId},setter_id.eq.${myId}`)
        return q
      }
      // `.in()` con muchos UUID revienta el límite de URL: por lotes y fusionado.
      const porLotes = async (
        consulta: (lote?: string[]) => PromiseLike<{ data: unknown[] | null; error: unknown }>,
        ordenarPor: string
      ) => {
        if (!contactIds) return consulta()
        const filas: unknown[] = []
        for (let i = 0; i < contactIds.length; i += 60) {
          const { data, error } = await consulta(contactIds.slice(i, i + 60))
          if (error) return { data: null, error }
          filas.push(...(data ?? []))
        }
        // Cada lote viene ordenado por separado: se recompone el orden global (más reciente primero).
        const clave = (f: unknown) => String((f as Record<string, unknown>)[ordenarPor] ?? '')
        filas.sort((x, y) => clave(y).localeCompare(clave(x)))
        return { data: filas, error: null }
      }

      const [openRes, completedRes, productsRes] = await Promise.all([
        porLotes(abiertas, 'sale_date'),
        porLotes(completadas, 'reservation_completed_at'),
        supabase.from('products').select('id, name').eq('tenant_id', tenantId).eq('is_active', true).order('name'),
      ])

      if (openRes.error || completedRes.error || productsRes.error)
        throw new Error('No se pudieron cargar las reservas.')
      let reservationRows = (openRes.data ?? []) as unknown as ReservationRow[]
      // Legacy conversions created a separate, explicitly linked sale. A deposit alone is not a conversion.
      if (reservationRows.length) {
        const { data: converted, error } = await supabase
          .from('sales')
          .select('converted_from_reservation_id,payment_plans!inner(method),collections!inner(status,gross_amount)')
          .eq('tenant_id', tenantId)
          .in(
            'converted_from_reservation_id',
            reservationRows.map((r) => r.id)
          )
          .in('status', ['active', 'partial_refund'])
          .neq('payment_plans.method', 'reserva')
          .eq('collections.status', 'collected')
          .gt('collections.gross_amount', 0)
        if (error) throw new Error('No se pudo comprobar qué reservas ya iniciaron su plan de pago.')
        const started = new Set((converted ?? []).map((r) => r.converted_from_reservation_id))
        reservationRows = reservationRows.filter((r) => !started.has(r.id))
      }
      setReservations(reservationRows)
      setCompleted((completedRes.data ?? []) as unknown as ReservationRow[])
      setProducts((productsRes.data ?? []) as Pick<Product, 'id' | 'name'>[])

      // Cargar planes de los productos implicados para calcular el precio de referencia
      const productIds = Array.from(
        new Set(reservationRows.map((r) => r.product_id).filter((id): id is string => !!id))
      )

      if (productIds.length > 0) {
        const { data: plansData, error: plansError } = await supabase
          .from('payment_plans')
          .select('*')
          .eq('tenant_id', tenantId)
          .in('product_id', productIds)

        if (plansError) throw new Error('No se pudieron cargar los planes de las reservas.')
        const plans = (plansData ?? []) as PaymentPlan[]
        const refByProduct: Record<string, number> = {}

        for (const productId of productIds) {
          const productPlans = plans.filter((p) => p.product_id === productId)
          const nonReserva = productPlans.filter((p) => p.method !== 'reserva')

          let refPlan = nonReserva.find((p) => p.method === 'stripe' || p.number_of_payments === 1)
          if (!refPlan && nonReserva.length > 0) {
            refPlan = nonReserva.reduce((min, p) => (p.gross_price < min.gross_price ? p : min), nonReserva[0])
          }

          if (refPlan) {
            refByProduct[productId] = refPlan.gross_price
          }
        }

        setReferencePriceByProduct(refByProduct)
      }

      setLoading(false)
    }

    fetchData().catch((error) => {
      setLoadError(error instanceof Error ? error.message : 'Error al cargar reservas')
      setReservations([])
      setLoading(false)
    })
  }, [sesion, tenantId, reload])

  // Búsqueda de contactos para el alta manual (mismo patrón que nueva venta).
  useEffect(() => {
    if (!newOpen) return
    const query = newContactSearch.trim()
    if (query.length < 2) {
      setContactResults([])
      return
    }
    const timer = setTimeout(async () => {
      const patron = patronContiene(query)
      if (!patron) {
        setContactResults([])
        return
      }
      const supabase = createClient()
      const { data } = await supabase
        .from('contacts')
        .select('id, full_name, email')
        .or(`full_name.ilike.${patron},email.ilike.${patron}`)
        .eq('tenant_id', tenantId)
        .limit(8)
      setContactResults((data ?? []) as Pick<Contact, 'id' | 'full_name' | 'email'>[])
    }, 300)
    return () => clearTimeout(timer)
  }, [newContactSearch, newOpen, tenantId])

  const nq = normalizeText(q.trim())
  const matchesQ = (row: ReservationRow) =>
    !nq ||
    normalizeText(row.contacts?.full_name || '').includes(nq) ||
    normalizeText(row.contacts?.email || '').includes(nq) ||
    normalizeText(row.products?.name || '').includes(nq)
  const openReservations = reservations.filter((r) => matchesQ(r) && inPeriod(r.sale_date))
  const completedReservations = completed.filter(
    (r) => matchesQ(r) && inPeriod(r.reservation_completed_at ?? r.sale_date)
  )

  const getReferencePrice = (row: ReservationRow) =>
    row.product_id ? (referencePriceByProduct[row.product_id] ?? null) : null

  const getPending = (row: ReservationRow) => {
    const ref = getReferencePrice(row)
    if (ref == null) return null
    return Math.max(ref - row.gross_amount, 0)
  }

  const kpis = useMemo(() => {
    const totalReservado = openReservations.reduce((sum, r) => sum + r.gross_amount, 0)
    const totalPendiente = openReservations.reduce((sum, r) => {
      const pending = getPending(r)
      return sum + (pending ?? 0)
    }, 0)
    return {
      count: openReservations.length,
      totalReservado,
      totalPendiente,
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openReservations, referencePriceByProduct])

  const handleCompletarPago = (row: ReservationRow) => {
    const params = new URLSearchParams()
    params.set('contact', row.contact_id)
    params.set('reserva', String(row.reservation_amount ?? row.gross_amount))
    if (row.product_id) params.set('product', row.product_id)
    params.set('reservationId', row.id)
    router.push(`/${tenant}/ventas/registro/nueva?${params.toString()}`)
  }

  // Alta manual: redirige al flujo de nueva venta con el plan de reserva preseleccionado
  // (?plan=reserva) — reutiliza el flujo validado (cobro de la reserva + contrato opcional).
  const handleGoNewReservation = () => {
    const params = new URLSearchParams()
    if (newContactId) params.set('contact', newContactId)
    if (newProductId) params.set('product', newProductId)
    params.set('plan', 'reserva')
    setNewOpen(false)
    router.push(`/${tenant}/ventas/registro/nueva?${params.toString()}`)
  }

  const openEdit = (row: ReservationRow) => {
    setEditRow(row)
    setEditAmount(String(row.reservation_amount ?? row.gross_amount))
    setEditDate(row.sale_date ? row.sale_date.slice(0, 10) : '')
  }

  // Edita importe/fecha de la reserva vía sales/update (server-side; el cliente no puede UPDATE).
  const submitEdit = async () => {
    if (!editRow) return
    const amount = parseFloat(editAmount)
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error('Importe inválido')
      return
    }
    setSavingEdit(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/sales/update`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          saleId: editRow.id,
          gross_amount: amount,
          ...(editDate ? { sale_date: editDate } : {}),
        }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d?.error || 'No se pudo guardar el cambio')
      toast.success('Reserva actualizada')
      setEditRow(null)
      window.location.reload()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar el cambio')
    } finally {
      setSavingEdit(false)
    }
  }

  // Elimina la reserva completa vía sales/delete (borra también sus cobros/comisiones colgando).
  const submitDelete = async () => {
    if (!deleteRow) return
    setDeleting(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/sales/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ saleId: deleteRow.id, reason: 'Reserva eliminada manualmente' }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(d?.error || 'No se pudo eliminar la reserva')
      toast.success('Reserva eliminada')
      setDeleteRow(null)
      setReservations((prev) => prev.filter((r) => r.id !== deleteRow.id))
      setCompleted((prev) => prev.filter((r) => r.id !== deleteRow.id))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo eliminar la reserva')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="w-10 h-10 shrink-0 rounded-lg bg-brand-600/20 flex items-center justify-center">
          <CreditCard className="w-5 h-5 text-brand-400" />
        </div>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-foreground">Reservas</h1>
          <p className="text-sm text-muted-foreground">Reservas pendientes de iniciar el plan de pago</p>
        </div>
        <div className="flex w-full flex-wrap items-center gap-2.5 md:w-auto">
          <SearchBox value={q} onChange={setQ} placeholder="Cliente o producto…" className="w-full sm:w-52" />
          <Select value={periodPreset} onValueChange={(v) => setPeriodPreset(v as PeriodPreset)}>
            <SelectTrigger className="w-full sm:w-44" aria-label="Periodo">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PERIOD_PRESETS_STANDARD.map((p) => (
                <SelectItem key={p} value={p}>
                  {PERIOD_LABELS[p]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {periodPreset === 'custom' && (
            <DateRangeCalendarPopover
              from={customFrom}
              to={customTo}
              onFromChange={setCustomFrom}
              onToChange={setCustomTo}
              className="w-full sm:w-72"
            />
          )}
          <Button
            className="w-full sm:w-auto"
            onClick={() => {
              setNewContactId('')
              setNewContactSearch('')
              setNewProductId('')
              setNewOpen(true)
            }}
          >
            <Plus className="mr-2 h-4 w-4" aria-hidden />
            Nueva reserva
          </Button>
        </div>
      </div>

      {loadError && (
        <div role="alert" className="dashboard-card p-4">
          <p>{loadError}</p>
          <Button variant="outline" onClick={() => setReload((n) => n + 1)}>
            Reintentar
          </Button>
        </div>
      )}
      {loading && (
        <div className="space-y-4">
          <Skeleton className="h-28 rounded-xl" />
          <Skeleton className="h-56" />
        </div>
      )}

      {!loading && !loadError && (
        <>
          <section className="dashboard-card grid items-center gap-x-9 gap-y-4 p-5 md:grid-cols-[auto_1fr]">
            <div>
              <h2 className="text-sm text-muted-foreground">Señas cobradas</h2>
              <p className="text-3xl font-bold tracking-tight tabular-nums">{sinDecimales(kpis.totalReservado)}</p>
              <p className="text-xs text-muted-foreground">
                {kpis.count === 1 ? '1 reserva abierta' : `${kpis.count} reservas abiertas`} · no cuentan como venta ni
                comisionan
              </p>
            </div>
            <div>
              <div className="flex h-4 gap-[3px]" aria-hidden>
                {kpis.totalReservado > 0 && (
                  <span
                    className="min-w-2 rounded-[5px]"
                    style={{ flexGrow: kpis.totalReservado, flexBasis: 0, background: 'hsl(var(--serie-4))' }}
                  />
                )}
                <span
                  className="rounded-[5px] bg-foreground/10"
                  style={{ flexGrow: Math.max(kpis.totalPendiente, 1), flexBasis: 0 }}
                />
              </div>
              <p className="mt-2 flex justify-between gap-3 text-xs text-muted-foreground">
                <span>Seña</span>
                <span className="tabular-nums">{sinDecimales(kpis.totalPendiente)} más si completan</span>
              </p>
            </div>
          </section>

          <Tabla columnas={['Cliente', 'Producto', 'Pagado', 'Abierta', '', '']}>
            {!openReservations.length ? (
              <FilaVacia columnas={6}>No hay reservas abiertas con estos filtros.</FilaVacia>
            ) : (
              openReservations.map((row) => {
                const referencia = getReferencePrice(row)
                const href = ficha(row.contact_id)
                const dias = diasDeRetraso(row.sale_date, toDateInputValue())
                const nombre = capitalizeName(row.contacts?.full_name || 'Sin nombre')
                return (
                  <FilaFicha key={row.id} href={href}>
                    <td className="max-w-60 p-3">
                      <Persona href={href} nombre={nombre} detalle={row.contacts?.email} />
                    </td>
                    <td className="max-w-60 truncate p-3">{row.products?.name || 'Producto desconocido'}</td>
                    <td className="w-60 p-3">
                      <BarraPagos
                        tramos={[]}
                        cobrado={row.gross_amount}
                        precio={referencia ?? row.gross_amount}
                        reserva
                      />
                      <p className="mt-1.5 text-xs tabular-nums">
                        <span className="font-semibold">{sinDecimales(row.gross_amount)}</span>{' '}
                        <span className="text-muted-foreground">
                          {referencia != null ? `de ${sinDecimales(referencia)}` : '· sin precio de referencia'}
                        </span>
                      </p>
                    </td>
                    <td className="whitespace-nowrap p-3" title={formatDate(row.sale_date)}>
                      {dias <= 0 ? 'Hoy' : dias === 1 ? '1 día' : `${dias} días`}
                    </td>
                    <td className="p-3 text-right">
                      <Button size="sm" className="whitespace-nowrap" onClick={() => handleCompletarPago(row)}>
                        Completar pago
                      </Button>
                    </td>
                    <td className="w-12 p-3 text-right">
                      <MenuFila
                        etiqueta={`Más opciones de la reserva de ${nombre}`}
                        acciones={[
                          href ? { texto: 'Abrir ficha', href } : null,
                          { texto: 'Editar reserva', onClick: () => openEdit(row) },
                          canRefund && {
                            texto: 'Reembolsar',
                            onClick: () => {
                              setRefundRow(row)
                              setRefundPreview(null)
                              setAllowOutsideWindow(false)
                              void refundReservation(row)
                            },
                          },
                          { texto: 'Eliminar reserva', peligro: true, onClick: () => setDeleteRow(row) },
                        ]}
                      />
                    </td>
                  </FilaFicha>
                )
              })
            )}
          </Tabla>

          {completedReservations.length > 0 && (
            <details className="group">
              <summary className="cursor-pointer text-sm text-muted-foreground hover:text-foreground">
                Reservas ya completadas ({completedReservations.length})
              </summary>
              <div className="mt-3">
                <Tabla columnas={['Cliente', 'Producto', 'Importe', 'Completada']} minimo="min-w-[640px]">
                  {completedReservations.map((row) => {
                    const href = ficha(row.contact_id)
                    return (
                      <FilaFicha key={row.id} href={href}>
                        <td className="max-w-60 p-3">
                          <Persona href={href} nombre={capitalizeName(row.contacts?.full_name || 'Sin nombre')} />
                        </td>
                        <td className="p-3">{row.products?.name || 'Producto desconocido'}</td>
                        <td className="p-3 tabular-nums">{sinDecimales(row.gross_amount)}</td>
                        <td className="p-3 text-muted-foreground">
                          {formatDate(row.reservation_completed_at ?? row.sale_date)}
                        </td>
                      </FilaFicha>
                    )
                  })}
                </Tabla>
              </div>
            </details>
          )}
        </>
      )}

      <Dialog
        open={!!refundRow}
        onOpenChange={(open) => {
          if (!open && !refunding) {
            setRefundRow(null)
            setRefundPreview(null)
            setRefundError(null)
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reembolsar reserva en Stripe</DialogTitle>
            <DialogDescription>
              Devuelve el dinero al método de pago original y registra la devolución en la app.
            </DialogDescription>
          </DialogHeader>
          {refunding && <p role="status">Comprobando Stripe…</p>}
          {refundPreview && (
            <div className="space-y-2">
              <p className="text-2xl font-semibold">{formatCurrency(refundPreview.amountCents / 100)}</p>
              <p className="text-sm text-muted-foreground">Cobro: {refundPreview.paymentReference}</p>
              <p>
                {refundPreview.status === 'ready'
                  ? 'Al confirmar se solicitará la devolución real del dinero. Esta acción no se puede deshacer.'
                  : refundPreview.status === 'failed'
                    ? 'Stripe no completó la devolución. Requiere revisión financiera.'
                    : 'Solicitud enviada. Comprueba el estado para confirmar si Stripe ya la completó.'}
              </p>
            </div>
          )}
          {refundPreview?.outsideWindow && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                checked={allowOutsideWindow}
                onChange={(e) => setAllowOutsideWindow(e.target.checked)}
              />
              Autorizo esta devolución fuera del plazo habitual.
            </label>
          )}
          {refundError && (
            <p role="alert" className="text-red-400">
              {refundError}
            </p>
          )}
          <DialogFooter>
            <Button variant="outline" disabled={refunding} onClick={() => setRefundRow(null)}>
              Cerrar
            </Button>
            {refundPreview && refundPreview.status !== 'failed' && (
              <Button
                disabled={refunding || (!!refundPreview.outsideWindow && !allowOutsideWindow)}
                onClick={() => {
                  if (refundRow) void refundReservation(refundRow, true)
                }}
              >
                {refundPreview.status === 'ready' ? 'Confirmar reembolso en Stripe' : 'Comprobar estado'}
              </Button>
            )}
            {!refundPreview && refundError && (
              <Button
                disabled={refunding}
                onClick={() => {
                  if (refundRow) void refundReservation(refundRow)
                }}
              >
                Reintentar comprobación
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* Diálogo de alta manual */}
      <Dialog
        open={newOpen}
        onOpenChange={(open) => {
          if (!open) setNewOpen(false)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nueva reserva</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Producto</Label>
              <Select value={newProductId} onValueChange={setNewProductId}>
                <SelectTrigger className="bg-muted border-border h-9">
                  <SelectValue placeholder="Selecciona producto" />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  {products.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-2xs text-muted-foreground">
                Se preseleccionará el plan de reserva del producto; el importe y el contacto se ajustan en el siguiente
                paso.
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Contacto (opcional)</Label>
              <SearchBox
                value={newContactSearch}
                onChange={setNewContactSearch}
                placeholder="Buscar por nombre o email..."
              />
              {contactResults.length > 0 && (
                <div className="rounded-lg border border-border divide-y divide-border max-h-44 overflow-y-auto">
                  {contactResults.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setNewContactId(c.id)
                        setNewContactSearch(c.full_name || c.email || '')
                        setContactResults([])
                      }}
                      className={`w-full text-left px-3 py-2 text-sm hover:bg-muted ${newContactId === c.id ? 'bg-brand-600/10' : ''}`}
                    >
                      <span className="text-foreground">{c.full_name || 'Sin nombre'}</span>
                      {c.email && <span className="text-muted-foreground"> · {c.email}</span>}
                    </button>
                  ))}
                </div>
              )}
              {newContactId && (
                <p className="text-2xs text-emerald-400">Contacto seleccionado ✓ (puedes cambiarlo arriba)</p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewOpen(false)}>
              Cancelar
            </Button>
            <Button onClick={handleGoNewReservation} disabled={!newProductId}>
              Continuar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo de edición */}
      <Dialog
        open={!!editRow}
        onOpenChange={(open) => {
          if (!open) setEditRow(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar reserva — {capitalizeName(editRow?.contacts?.full_name ?? '')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Importe de la reserva (€)</Label>
              <Input
                type="number"
                min="0"
                step="0.01"
                value={editAmount}
                onChange={(e) => setEditAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Fecha</Label>
              <Input type="date" value={editDate} onChange={(e) => setEditDate(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditRow(null)}>
              Cancelar
            </Button>
            <Button onClick={submitEdit} disabled={savingEdit}>
              {savingEdit ? 'Guardando…' : 'Guardar cambios'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Diálogo de confirmación de borrado */}
      <Dialog
        open={!!deleteRow}
        onOpenChange={(open) => {
          if (!open) setDeleteRow(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Eliminar esta reserva?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Se eliminará la reserva de{' '}
            <span className="text-foreground">{capitalizeName(deleteRow?.contacts?.full_name ?? '')}</span> (
            {deleteRow ? formatCurrency(deleteRow.gross_amount) : ''}) junto con sus cobros y comisiones asociados. Esta
            acción no se puede deshacer.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleteRow(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={submitDelete} disabled={deleting}>
              {deleting ? 'Eliminando…' : 'Eliminar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
