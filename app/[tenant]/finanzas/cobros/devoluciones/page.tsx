'use client'

import { useEffect, useMemo, useState } from 'react'
import { Download, Loader2, Plus, RotateCcw } from 'lucide-react'
import { toast } from 'sonner'
import {
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  Tabla,
  sinDecimales,
  useFicha,
  type Tono,
} from '@/components/cobros/tabla'
import { MonthRangeInputs } from '@/components/os/MonthRangeInputs'
import { BuscarVenta, VentaElegida, type VentaElegible } from '@/components/sales/BuscarVenta'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchBox, normalizeText, phoneMatches } from '@/components/ui/search-box'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { businessToday } from '@/lib/dates/business'
import {
  DEFAULT_PERIOD,
  PERIOD_LABELS,
  PERIOD_PRESETS_MESES,
  downloadCSV,
  getPeriodRange,
  inPeriod,
  periodFileTag,
  type PeriodPreset,
} from '@/lib/filters/period'
import { importesVenta } from '@/lib/sales/importes-venta'
import { createClient } from '@/lib/supabase/client'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { formatCurrency, formatDate } from '@/lib/utils'

type Devolucion = {
  id: string
  sale_id: string
  refund_date: string | null
  gross_refund_amount: number
  commissionable_refund_amount: number
  reason: string | null
  status: string
  sales: {
    contact_id: string | null
    contacts: { full_name: string | null; email: string | null; phone: string | null } | null
    payment_plans: { name: string | null } | null
  } | null
}

const COLUMNAS =
  'id, sale_id, refund_date, gross_refund_amount, commissionable_refund_amount, reason, status, sales(contact_id, contacts(full_name, email, phone), payment_plans(name))'

const ESTADOS: Record<string, { texto: string; tono: Tono }> = {
  processed: { texto: 'Devuelta', tono: 'gris' },
  pending: { texto: 'Pendiente', tono: 'ambar' },
  rejected: { texto: 'Rechazada', tono: 'gris' },
}

function RegistrarDevolucion({ onHecho }: { onHecho: () => void }) {
  const tenant = useTenant()
  const [venta, setVenta] = useState<VentaElegible | null>(null)
  const [refundAmount, setRefundAmount] = useState('')
  const [motivo, setMotivo] = useState('')
  const [fecha, setFecha] = useState(businessToday())
  const [enviando, setEnviando] = useState(false)

  const devolvible = venta ? importesVenta(venta).devolvible : 0
  const importe = parseFloat(refundAmount)
  // Las mismas dos reglas que aplica el servidor, dichas antes de enviar y no después.
  const plazo = venta?.refund_deadline_at?.slice(0, 10) ?? null
  const fueraDePlazo = !!venta && (!plazo || fecha > plazo)
  const importeMal = !!refundAmount && !(importe > 0 && importe <= devolvible + 0.01)
  const listo = !!venta && importe > 0 && !importeMal && !!motivo.trim() && !fueraDePlazo

  const enviar = async () => {
    if (!venta || !listo) return
    setEnviando(true)
    // Por la ruta canónica (POST /refunds/create) en vez de escribir desde el navegador.
    //
    // POR QUÉ. Esta pantalla era una SEGUNDA implementación de "registrar una devolución", y se
    // saltaba reglas que la ruta sí aplica: la VENTANA DE 15 DÍAS (aquí se podía devolver una venta
    // fuera de plazo sin que nadie lo impidiera), el recálculo del tramo del rep (al bajar el cash
    // collected puede bajar de nivel y su % debe bajar con él), el tope de "no más de lo cobrado", y
    // el importe comisionable proporcional calculado sobre los cobros REALES en vez de estimado en
    // cliente. También marca la venta como devuelta comprobando que la escritura surtió efecto.
    const res = await fetch(`/api/${tenant}/evergreen/refunds/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        saleId: venta.id,
        grossRefundAmount: importe,
        reason: motivo.trim(),
        refundDate: fecha,
      }),
    }).catch(() => {
      // Red caída: el botón no puede quedarse deshabilitado para siempre.
      setEnviando(false)
      toast.error('Error de red al registrar la devolución. Revisa tu conexión e inténtalo de nuevo.')
      return null
    })
    if (!res) return
    const payload = (await res.json().catch(() => ({}))) as {
      error?: string
      outOfWindow?: boolean
      negativeCommissions?: number
    }
    if (!res.ok) {
      toast.error(payload.outOfWindow ? 'Fuera del plazo de devolución' : 'Error al registrar la devolucion', {
        description: payload.error,
      })
      setEnviando(false)
      return
    }

    toast.success(
      payload.negativeCommissions
        ? `Devolución registrada. Se han restado ${payload.negativeCommissions} comisiones.`
        : 'Devolución registrada'
    )
    setEnviando(false)
    onHecho()
  }

  return (
    <div className="mt-2 space-y-4">
      <div className="space-y-2">
        <Label>Venta</Label>
        {venta ? (
          <VentaElegida
            venta={venta}
            detalle={`se le pueden devolver ${sinDecimales(devolvible)}`}
            onCambiar={() => {
              setVenta(null)
              setRefundAmount('')
            }}
          />
        ) : (
          <BuscarVenta
            soloConCobros
            onElegir={(v) => {
              setVenta(v)
              setRefundAmount(String(importesVenta(v).devolvible))
            }}
          />
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="dev-fecha">Fecha</Label>
          <Input
            id="dev-fecha"
            type="date"
            max={businessToday()}
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="dev-importe">Importe a devolver</Label>
          <Input
            id="dev-importe"
            type="number"
            min="0"
            step="0.01"
            value={refundAmount}
            onChange={(e) => setRefundAmount(e.target.value)}
            aria-invalid={importeMal}
            placeholder="0,00"
          />
        </div>
      </div>
      {venta && importeMal && (
        <p className="text-sm text-red-400">Tiene que ser más de cero y como mucho {formatCurrency(devolvible)}.</p>
      )}
      {fueraDePlazo && (
        <p className="text-sm text-amber-400">
          {plazo
            ? `El plazo de devolución terminó el ${formatDate(plazo)}.`
            : 'Esta venta no tiene plazo de devolución.'}{' '}
          Con esta fecha no se puede registrar.
        </p>
      )}

      <div className="space-y-2">
        <Label htmlFor="dev-motivo">Motivo</Label>
        <Textarea
          id="dev-motivo"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          className="min-h-20"
          placeholder="Qué ha dicho para pedirla"
        />
      </div>

      <p className="text-xs text-muted-foreground">
        Resta las comisiones de esta venta en proporción. El dinero no se mueve desde aquí: devuélvelo también en la
        pasarela de pago.
      </p>
      <div className="flex justify-end">
        <Button variant="destructive" onClick={enviar} disabled={enviando || !listo}>
          {enviando && <Loader2 className="animate-spin" />}
          {enviando ? 'Registrando…' : 'Registrar devolución'}
        </Button>
      </div>
    </div>
  )
}

export default function RefundsPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const ficha = useFicha()
  // La ruta solo deja a administración y dirección: a los demás no se les ofrece un botón que va a fallar.
  const puedeRegistrar = !!sesion && (sesion.isSuperAdmin || ['admin', 'director'].includes(sesion.rol ?? ''))
  // `null`: aún sin leer o ilegible. Un fallo de lectura no es «no hay devoluciones».
  const [devoluciones, setDevoluciones] = useState<Devolucion[] | null>(null)
  const [error, setError] = useState(false)
  const [lectura, setLectura] = useState(0)
  const [abierto, setAbierto] = useState(false)

  const [q, setQ] = useState('')
  const [periodo, setPeriodo] = useState<PeriodPreset>(DEFAULT_PERIOD)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')

  useEffect(() => {
    let vigente = true
    setError(false)
    fetchAllRows<Devolucion>(
      () =>
        createClient()
          .from('refunds')
          .select(COLUMNAS)
          .eq('tenant_id', tenantId)
          .order('refund_date', { ascending: false })
          .order('id') as never
    ).then((r) => {
      if (!vigente) return
      if (r.error || r.truncated) setError(true)
      else setDevoluciones(r.rows)
    })
    return () => {
      vigente = false
    }
  }, [tenantId, lectura])

  const filas = useMemo(() => {
    const rango = getPeriodRange(periodo, desde, hasta)
    const nq = normalizeText(q.trim())
    return (devoluciones ?? []).filter((r) => {
      const c = r.sales?.contacts
      if (
        nq &&
        ![c?.full_name, c?.email].some((t) => normalizeText(t || '').includes(nq)) &&
        !phoneMatches(c?.phone, q)
      )
        return false
      return inPeriod(r.refund_date, rango)
    })
  }, [devoluciones, q, periodo, desde, hasta])
  const total = filas
    .filter((r) => r.status === 'processed')
    .reduce((t, r) => t + Number(r.gross_refund_amount || 0), 0)

  const exportar = () =>
    downloadCSV(
      `devoluciones_${periodFileTag(periodo, desde, hasta)}.csv`,
      ['Fecha', 'Cliente', 'Plan', 'Importe devuelto', 'Importe comisionable', 'Motivo', 'Estado'],
      filas.map((r) => [
        r.refund_date ? formatDate(r.refund_date) : '',
        r.sales?.contacts?.full_name ?? '',
        r.sales?.payment_plans?.name ?? '',
        r.gross_refund_amount,
        r.commissionable_refund_amount,
        r.reason ?? '',
        ESTADOS[r.status]?.texto ?? r.status,
      ])
    )

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Devoluciones</h1>
          <p className="mt-1 text-sm text-muted-foreground">¿A quién se le ha devuelto, cuánto y por qué?</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportar} disabled={!filas.length}>
            <Download />
            Exportar CSV
          </Button>
          {puedeRegistrar && (
            <Button onClick={() => setAbierto(true)}>
              <Plus />
              Registrar devolución
            </Button>
          )}
        </div>
      </div>

      {error ? (
        <EmptyState
          icon={RotateCcw}
          title="No se han podido cargar las devoluciones"
          description="No significa que no haya: no se han podido leer."
          action={
            <Button variant="outline" onClick={() => setLectura((n) => n + 1)}>
              Reintentar
            </Button>
          }
        />
      ) : !devoluciones ? (
        <Skeleton className="h-72" />
      ) : !devoluciones.length ? (
        <EmptyState
          icon={RotateCcw}
          title="Ninguna devolución"
          description="Cuando se registre una, aquí verás a quién, cuánto y el motivo."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <SearchBox value={q} onChange={setQ} placeholder="Nombre, email o teléfono…" className="w-full sm:w-72" />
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
              <MonthRangeInputs from={desde} to={hasta} onFromChange={setDesde} onToChange={setHasta} />
            )}
            <p className="text-sm text-muted-foreground sm:ml-auto">
              <b className="font-semibold text-foreground tabular-nums">{sinDecimales(total)}</b> devueltos ·{' '}
              {filas.length} de {devoluciones.length}
            </p>
          </div>

          <Tabla columnas={['Fecha', 'Persona', 'Devuelto', 'Motivo', 'Estado', '']} minimo="min-w-[760px]">
            {!filas.length && <FilaVacia columnas={6}>Ninguna devolución con estos filtros.</FilaVacia>}
            {filas.map((r) => {
              const deVenta = `/${tenant}/ventas/registro/${r.sale_id}`
              const href = ficha(r.sales?.contact_id) ?? deVenta
              const nombre = r.sales?.contacts?.full_name || 'Sin nombre'
              const e = ESTADOS[r.status]
              return (
                <FilaFicha key={r.id} href={href}>
                  <td className="whitespace-nowrap p-3 text-muted-foreground">
                    {r.refund_date ? formatDate(r.refund_date) : '—'}
                  </td>
                  <td className="max-w-64 p-3">
                    <Persona href={href} nombre={nombre} detalle={r.sales?.payment_plans?.name} />
                  </td>
                  <td className="p-3 font-semibold tabular-nums">{formatCurrency(r.gross_refund_amount)}</td>
                  <td className="max-w-xs truncate p-3 text-muted-foreground" title={r.reason ?? undefined}>
                    {r.reason || '—'}
                  </td>
                  <td className="p-3">
                    <Estado tono={e?.tono ?? 'gris'}>{e?.texto ?? r.status}</Estado>
                  </td>
                  <td className="p-3 text-right">
                    <MenuFila
                      etiqueta={`Acciones de ${nombre}`}
                      acciones={[{ texto: 'Ver la venta', href: deVenta }]}
                    />
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
        </>
      )}

      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Registrar devolución</DialogTitle>
            <DialogDescription>Busca a la persona y comprueba la venta antes de seguir.</DialogDescription>
          </DialogHeader>
          <RegistrarDevolucion
            onHecho={() => {
              setAbierto(false)
              setLectura((n) => n + 1)
            }}
          />
        </DialogContent>
      </Dialog>
    </div>
  )
}
