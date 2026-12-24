'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Loader2, RefreshCw, Download, Plus } from 'lucide-react'
import { toast } from 'sonner'
import {
  Chips,
  Estado,
  FilaFicha,
  FilaVacia,
  Persona,
  TONO,
  Tabla,
  sinDecimales,
  useFicha,
  type Tono,
} from '@/components/cobros/tabla'
import { Aviso } from '@/components/marketing/graficas'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { downloadCSV } from '@/lib/filters/period'
import { useTenant } from '@/lib/tenant-context'
import { formatCurrency, formatDate, cn } from '@/lib/utils'

type Platform = 'stripe' | 'sequra' | 'transferencia' | 'bizum' | 'paypal' | 'otro'
type Status = 'conciliado' | 'descuadre' | 'pendiente'

type Row = {
  id: string
  platform: Platform
  date: string | null
  amount: number
  customer: string | null
  email: string | null
  saleId: string | null
  contactId?: string | null
  collectionId: string | null
  internalAmount: number | null
  status: Status
  detail: string
}

const PLATFORM_LABELS: Record<Platform, string> = {
  stripe: 'Stripe',
  sequra: 'seQura',
  transferencia: 'Transferencia',
  bizum: 'Bizum',
  paypal: 'PayPal',
  otro: 'Otro',
}

const STATUS_LABELS: Record<Status, string> = {
  conciliado: 'Cuadra',
  descuadre: 'No cuadra',
  pendiente: 'Sin comprobar',
}

const STATUS_TONO: Record<Status, Tono> = { conciliado: 'marca', descuadre: 'rojo', pendiente: 'ambar' }
const ORDEN: Record<Status, number> = { descuadre: 0, pendiente: 1, conciliado: 2 }

const MANUAL_PLATFORMS: { value: Platform; label: string }[] = [
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'bizum', label: 'Bizum' },
  { value: 'paypal', label: 'PayPal' },
  { value: 'otro', label: 'Otro' },
]

export default function ConciliacionPage() {
  const tenant = useTenant()
  const ficha = useFicha()
  const [rows, setRows] = useState<Row[]>([])
  const [fallo, setFallo] = useState<string | null>(null)
  const [avisoStripe, setAvisoStripe] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [reloading, setReloading] = useState(false)
  const [platformFilter, setPlatformFilter] = useState<Platform | 'todas'>('todas')
  const [statusFilter, setStatusFilter] = useState<Status | 'todos'>('todos')
  const [formOpen, setFormOpen] = useState(false)
  const [formPlatform, setFormPlatform] = useState<Platform>('transferencia')
  const [formReference, setFormReference] = useState('')
  const [formAmount, setFormAmount] = useState('')
  const [formDate, setFormDate] = useState('')
  const [formNotes, setFormNotes] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const load = useCallback(
    async (isReload = false) => {
      if (isReload) setReloading(true)
      else setLoading(true)
      try {
        const res = await fetch(`/api/${tenant}/evergreen/finanzas/conciliacion`)
        const data = await res.json().catch(() => ({}))
        if (!res.ok) {
          // Un fallo NO es «0 descuadres»: se dice y no se pinta nada a cero.
          setFallo(data.error || 'El servidor no ha respondido bien')
          return
        }
        setFallo(null)
        const todas: Row[] = data.rows || []
        // Si Stripe no contesta llega como una fila sin importe: es un aviso, no un cobro que revisar.
        setAvisoStripe(todas.find((r) => r.id === 'stripe_error')?.detail ?? null)
        setRows(todas.filter((r) => r.id !== 'stripe_error').sort((a, b) => ORDEN[a.status] - ORDEN[b.status]))
      } catch {
        setFallo('No hay conexión con el servidor')
      } finally {
        setLoading(false)
        setReloading(false)
      }
    },
    [tenant]
  )
  useEffect(() => {
    load()
  }, [load])

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (platformFilter !== 'todas' && r.platform !== platformFilter) return false
      if (statusFilter !== 'todos' && r.status !== statusFilter) return false
      return true
    })
  }, [rows, platformFilter, statusFilter])

  const summary = useMemo(() => {
    const de = (st: Status) => rows.filter((r) => r.status === st)
    const suma = (l: Row[]) => l.reduce((t, r) => t + Math.abs(r.amount), 0)
    return (['descuadre', 'pendiente', 'conciliado'] as const).map((key) => ({
      key,
      n: de(key).length,
      importe: suma(de(key)),
    }))
  }, [rows])
  const porRevisar = summary[0]

  const exportCsv = () => {
    const header = ['Plataforma', 'Fecha', 'Importe', 'Cliente', 'Email', 'Importe interno', 'Estado', 'Detalle']
    const body = filteredRows.map((r) => [
      PLATFORM_LABELS[r.platform],
      r.date ? formatDate(r.date) : '',
      r.amount.toFixed(2),
      r.customer || '',
      r.email || '',
      r.internalAmount == null ? '' : r.internalAmount.toFixed(2),
      STATUS_LABELS[r.status],
      r.detail,
    ])
    downloadCSV(`conciliacion_${new Date().toISOString().slice(0, 10)}.csv`, header, body, ';')
  }

  const submitManualRecord = async () => {
    if (!formAmount || !formDate) {
      toast.error('Importe y fecha son obligatorios')
      return
    }
    setSubmitting(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/finanzas/conciliacion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: formPlatform,
          reference: formReference || null,
          amount: Number(formAmount),
          transacted_at: formDate,
          notes: formNotes || null,
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error('No se pudo guardar el registro', { description: data.error })
        return
      }
      toast.success('Registro de plataforma añadido')
      setFormOpen(false)
      setFormReference('')
      setFormAmount('')
      setFormDate('')
      setFormNotes('')
      await load(true)
    } catch {
      toast.error('No se ha guardado: no hay conexión')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Conciliación</h1>
          <p className="text-muted-foreground text-sm mt-1">
            ¿Lo que dicen Stripe, seQura y tu banco coincide con lo que hay en la app?
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={() => setFormOpen(true)}>
            <Plus /> Apuntar transferencia
          </Button>
          <Button variant="outline" onClick={() => load(true)} disabled={reloading}>
            <RefreshCw className={cn(reloading && 'animate-spin')} />{' '}
            {reloading ? 'Comprobando…' : 'Volver a comprobar'}
          </Button>
        </div>
      </div>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Apuntar una transferencia</DialogTitle>
            <DialogDescription>
              Lo que ves en el extracto de tu banco, Bizum o PayPal. Sirve para compararlo con los cobros; no crea uno.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="con-importe">Importe</Label>
              <Input
                id="con-importe"
                type="number"
                step="0.01"
                inputMode="decimal"
                value={formAmount}
                onChange={(e) => setFormAmount(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="con-fecha">Fecha</Label>
              <Input id="con-fecha" type="date" value={formDate} onChange={(e) => setFormDate(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Por dónde llegó</Label>
              <Select value={formPlatform} onValueChange={(v) => setFormPlatform(v as Platform)}>
                <SelectTrigger aria-label="Por dónde llegó">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MANUAL_PLATFORMS.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="con-ref">Referencia (opcional)</Label>
              <Input id="con-ref" value={formReference} onChange={(e) => setFormReference(e.target.value)} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="con-notas">Notas (opcional)</Label>
              <Input id="con-notas" value={formNotes} onChange={(e) => setFormNotes(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={submitManualRecord} disabled={submitting || !formAmount || !formDate}>
              {submitting && <Loader2 className="animate-spin" />} Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {loading ? (
        <div className="space-y-4" aria-busy>
          <Skeleton className="h-40" />
          <Skeleton className="h-64" />
        </div>
      ) : fallo ? (
        <div className="rounded-lg border border-border p-8 text-center text-sm" role="alert">
          <p>No se ha podido comprobar.</p>
          <p className="mt-1 text-xs text-muted-foreground">{fallo}</p>
          <button type="button" onClick={() => load(true)} className="mt-3 text-brand-400 hover:underline">
            Reintentar
          </button>
        </div>
      ) : (
        <>
          {avisoStripe && (
            <Aviso titulo="Falta comprobar Stripe">{avisoStripe}. Lo de abajo no incluye sus pagos.</Aviso>
          )}
          {rows.length > 0 && (
            <section className="dashboard-card p-5" aria-label="Resumen">
              <h2 className="text-sm font-semibold">Movimientos que no cuadran</h2>
              <p className="mt-2 flex flex-wrap items-baseline gap-x-3">
                <span className="text-3xl font-bold tracking-tight tabular-nums">
                  {sinDecimales(porRevisar.importe)}
                </span>
                <span className="text-sm text-muted-foreground">
                  {porRevisar.n === 0
                    ? `de ${rows.length}: todo lo comprobado coincide`
                    : `de ${rows.length} · pagos por ${sinDecimales(porRevisar.importe)}`}
                </span>
              </p>
              <div className="mt-4 flex h-2.5 gap-1 overflow-hidden rounded-full" aria-hidden>
                {summary
                  .filter((x) => x.n > 0)
                  .map((x) => (
                    <span
                      key={x.key}
                      className="min-w-1.5"
                      style={{ flexGrow: x.n, flexBasis: 0, background: TONO[STATUS_TONO[x.key]] }}
                    />
                  ))}
              </div>
            </section>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Chips
              etiqueta="Estado"
              valor={statusFilter}
              onCambio={setStatusFilter}
              opciones={[
                { key: 'todos', label: 'Todos', n: rows.length },
                ...summary.map((x) => ({ key: x.key, label: STATUS_LABELS[x.key], n: x.n })),
              ]}
            />
            <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
              <Select value={platformFilter} onValueChange={(v) => setPlatformFilter(v as Platform | 'todas')}>
                <SelectTrigger className="w-52" aria-label="Plataforma">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todas las plataformas</SelectItem>
                  {(Object.keys(PLATFORM_LABELS) as Platform[]).map((p) => (
                    <SelectItem key={p} value={p}>
                      {PLATFORM_LABELS[p]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" onClick={exportCsv}>
                <Download /> Exportar CSV
              </Button>
            </div>
          </div>

          <Tabla columnas={['Persona', 'Plataforma', 'Fecha', 'En la plataforma', 'En la app', 'Estado']}>
            {!filteredRows.length && (
              <FilaVacia columnas={6}>
                {rows.length ? 'Nada con estos filtros.' : 'Todavía no hay cobros que comparar.'}
              </FilaVacia>
            )}
            {filteredRows.map((r) => {
              const href = ficha(r.contactId)
              return (
                <FilaFicha key={r.id} href={href}>
                  <td className="max-w-72 p-3">
                    <Persona
                      href={href}
                      nombre={r.customer || r.email || 'Sin identificar'}
                      detalle={r.customer ? r.email : null}
                    />
                  </td>
                  <td className="p-3 whitespace-nowrap">{PLATFORM_LABELS[r.platform]}</td>
                  <td className="p-3 whitespace-nowrap text-muted-foreground">{r.date ? formatDate(r.date) : '—'}</td>
                  <td className="p-3 font-medium whitespace-nowrap tabular-nums">{formatCurrency(r.amount)}</td>
                  <td className="p-3 whitespace-nowrap tabular-nums text-muted-foreground">
                    {r.internalAmount == null ? 'No está' : formatCurrency(r.internalAmount)}
                  </td>
                  <td className="p-3">
                    <Estado tono={STATUS_TONO[r.status]}>{STATUS_LABELS[r.status]}</Estado>
                    <p className="mt-1 max-w-72 text-xs text-muted-foreground">{r.detail}</p>
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
        </>
      )}
    </div>
  )
}
