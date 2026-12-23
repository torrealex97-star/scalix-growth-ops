'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileText,
  Loader2,
  MessageSquare,
  Phone,
  ShoppingBag,
  Upload,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { useTenant, useTenantId } from '@/lib/tenant-context'
import { formatCurrency } from '@/lib/utils'
import { openSignedStorageFile } from '@/lib/storage/signed-url'
import {
  PRESETS_MESES,
  enRangoMeses,
  mesDePagoPrevisto,
  rangoDeMeses,
  resumenPagosPorMes,
  type FilaLibro,
  type PresetMeses,
} from '@/lib/commissions/facturas-meses'
import { etiquetaEstadoFactura } from '@/lib/commissions/factura-revision'

type SimpleMember = { id: string; full_name: string }

type InformeCaller = {
  periodo: string
  llamadas: number
  seguimientos: number
  ventas: number
  importeVentas: number
}

type CommissionInvoice = {
  id: string
  user_id: string
  period_month: string
  invoice_url: string | null
  amount: number | null
  status: string
  created_at: string
  caller_report?: Partial<InformeCaller> | null
  reviewed_at?: string | null
  review_note?: string | null
  paid_at?: string | null
}

const claseEstadoFactura = (status: string) =>
  status === 'pagada'
    ? 'text-emerald-400'
    : status === 'aprobada'
      ? 'text-brand-400'
      : status === 'rechazada'
        ? 'text-red-400'
        : 'text-amber-400'

// Primer día del mes en formato YYYY-MM-DD.
function monthStart(year: number, monthIdx0: number): string {
  const m = String(monthIdx0 + 1).padStart(2, '0')
  return `${year}-${m}-01`
}

// Solo la inicial en mayúscula («Octubre de 2026»): el `capitalize` de CSS pondría también «De».
const mayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

function monthLabel(period: string): string {
  const d = new Date(period)
  return d.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
}

// Últimos 6 meses (incluido el actual) como opciones de periodo.
function recentMonths(): { value: string; label: string }[] {
  const now = new Date()
  const out: { value: string; label: string }[] = []
  for (let i = 0; i < 6; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const value = monthStart(d.getFullYear(), d.getMonth())
    out.push({ value, label: monthLabel(value) })
  }
  return out
}

export function CommissionInvoicePanel({
  currentUserId,
  currentUserRole,
  members,
  focusUserId,
  sugerencias,
  mes,
  onSubida,
  libro,
  nombres,
}: {
  /** Libro de comisiones (solo admin): da el resumen de pagado / por pagar por mes de pago. */
  libro?: FilaLibro[]
  /** Nombre por id de persona: respaldo para quien no aparece en `members` (p. ej. inactiva), en vez de «—». */
  nombres?: Record<string, string>
  currentUserId: string
  currentUserRole: string
  members: SimpleMember[]
  focusUserId?: string
  /** Importe sugerido por mes (clave YYYY-MM): lo ya generado de comisión ese mes, para no teclearlo. */
  sugerencias?: Record<string, number>
  /**
   * Mes (YYYY-MM) elegido en el selector ÚNICO de la pantalla. Si se pasa, el panel NO tiene selector propio: factura
   * ese mes. Sin él (p. ej. admin), mantiene su selector de «Mes facturado».
   */
  mes?: string
  /** Aviso al subir una factura con éxito (el padre refresca su registro). */
  onSubida?: () => void
}) {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const isAdmin = ['admin', 'director'].includes(currentUserRole)
  const esCaller = currentUserRole === 'cold_caller'
  const months = useMemo(() => recentMonths(), [])
  // Por defecto, el mes anterior (el que se cierra el día 15).
  const defaultMonth = months[1]?.value ?? months[0]?.value ?? ''

  const [invoices, setInvoices] = useState<CommissionInvoice[]>([])
  // null = aún no comprobado; false = la tabla no existe todavía (migración v35 pendiente).
  const [available, setAvailable] = useState<boolean | null>(null)
  const [periodoPropio, setPeriod] = useState<string>(defaultMonth)
  const period = mes ? `${mes}-01` : periodoPropio
  const [amount, setAmount] = useState<string>('')
  const hoyYm = new Date().toISOString().slice(0, 7)
  const [presetMeses, setPresetMeses] = useState<PresetMeses>('anio')
  const [desdeYm, setDesdeYm] = useState(hoyYm)
  const [hastaYm, setHastaYm] = useState(hoyYm)
  const [uploading, setUploading] = useState(false)
  const [reporteCaller, setReporteCaller] = useState<InformeCaller | null>(null)
  const [reporteError, setReporteError] = useState<string | null>(null)
  const [reporteCargando, setReporteCargando] = useState(false)
  const [reporteIntento, setReporteIntento] = useState(0)
  const [revisando, setRevisando] = useState<string | null>(null)
  const [rechazo, setRechazo] = useState<{ id: string; motivo: string; enviando: boolean } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const memberName = (id: string) =>
    members.find((m) => m.id === id)?.full_name ?? nombres?.[id] ?? 'Persona sin nombre'

  const fetchInvoices = async () => {
    const supabase = createClient()
    // RLS: el comercial solo recibe las suyas; admin/director las de todos.
    const { data, error } = await supabase
      .from('commission_invoices')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('period_month', { ascending: false })
    if (error) {
      // Tabla inexistente (migración v35 pendiente) → ocultamos el panel.
      setAvailable(false)
      return
    }
    setAvailable(true)
    setInvoices((data as CommissionInvoice[]) ?? [])
  }

  useEffect(() => {
    fetchInvoices()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId])

  // CC-5: informe real del mes que la cold caller va a facturar. Si falla, se muestra el error
  // con reintento; nunca se pintan ceros como si no hubiera actividad.
  useEffect(() => {
    if (!esCaller) {
      setReporteCaller(null)
      setReporteError(null)
      setReporteCargando(false)
      return
    }
    let vivo = true
    setReporteCaller(null)
    setReporteError(null)
    setReporteCargando(true)
    fetch(`/api/${tenant}/evergreen/commissions/invoices/reporte?period=${encodeURIComponent(period.slice(0, 7))}`)
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as { informe?: InformeCaller; error?: string }
        if (!res.ok || !data.informe) throw new Error(data.error || 'No se pudo cargar el informe de tu actividad')
        return data.informe
      })
      .then((informe) => {
        if (vivo) setReporteCaller(informe)
      })
      .catch((e) => {
        if (vivo) setReporteError(e instanceof Error ? e.message : 'No se pudo cargar el informe de tu actividad')
      })
      .finally(() => {
        if (vivo) setReporteCargando(false)
      })
    return () => {
      vivo = false
    }
  }, [esCaller, tenant, period, reporteIntento])

  const myInvoiceForPeriod = invoices.find(
    (inv) => inv.user_id === currentUserId && inv.period_month.slice(0, 7) === period.slice(0, 7)
  )
  const focusedMember = focusUserId ? (members.find((member) => member.id === focusUserId) ?? null) : null
  const rango = rangoDeMeses(presetMeses, hoyYm, desdeYm, hastaYm)
  const visibleTeamInvoices = invoices.filter(
    (invoice) =>
      (!focusUserId || invoice.user_id === focusUserId) && enRangoMeses(invoice.period_month.slice(0, 7), rango)
  )
  const totalFacturas = (estados: string[]) =>
    visibleTeamInvoices.filter((i) => estados.includes(i.status)).reduce((t, i) => t + Number(i.amount || 0), 0)
  const resumenPagos = resumenPagosPorMes(libro ?? []).filter((f) => enRangoMeses(f.mes, rango))
  const showOwnUploader = !isAdmin || !focusUserId || focusUserId === currentUserId
  const misFacturas = invoices.filter((inv) => inv.user_id === currentUserId)
  const sugerido = sugerencias?.[period.slice(0, 7)]

  const openInvoice = (path: string) =>
    openSignedStorageFile('facturas', path, (message) =>
      toast.error('No se pudo abrir la factura', { description: message })
    )

  const handleUpload = async (file: File) => {
    if (!file) return
    // El importe es OPCIONAL: si lo dejas vacío lo lee la IA de la factura (igual que en Gastos); si lo escribes,
    // se contrasta con lo que dice la factura.
    const texto = amount.trim()
    const importe = texto ? parseFloat(texto.replace(',', '.')) : undefined
    if (importe !== undefined && (!Number.isFinite(importe) || importe <= 0)) {
      toast.error('El importe no es válido', { description: 'Debe ser mayor que 0, o déjalo vacío.' })
      if (fileRef.current) fileRef.current.value = ''
      return
    }
    setUploading(true)
    const supabase = createClient()
    try {
      const ext = file.name.split('.').pop() || 'pdf'
      const stamp = `${Date.now()}`
      // Prefijo tenant_id/: es lo que permite que una política de Storage compruebe pertenencia a
      // la subcuenta a partir de la propia ruta del objeto.
      const path = `${tenantId}/comisiones/${currentUserId}/${period.slice(0, 7)}-${stamp}.${ext}`
      const { error: upErr } = await supabase.storage.from('facturas').upload(path, file, { upsert: true })
      if (upErr) {
        toast.error('No se pudo subir la factura', { description: upErr.message })
        return
      }
      // El registro (factura + gasto en finanzas) lo hace el servidor: el colaborador no puede escribir en
      // Gastos, y así la factura queda en un solo paso tanto aquí como en la sección de gastos.
      const res = await fetch(`/api/${tenant}/evergreen/commissions/invoices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ period, ...(importe !== undefined ? { amount: importe } : {}), path }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        error?: string
        importe?: number
        analizadaConIa?: boolean
        avisoIa?: string | null
        validacion?: { ok: boolean; checks: { ok: boolean; texto: string }[] }
      }
      if (!res.ok) {
        toast.error('No se pudo registrar la factura', { description: data.error })
        return
      }
      const fallos = (data.validacion?.checks ?? []).filter((c) => !c.ok).map((c) => c.texto)
      if (fallos.length > 0) {
        toast.warning('Factura enviada, pero tiene revisiones pendientes', {
          description: fallos.slice(0, 4).join(' · '),
        })
      } else {
        toast.success('Factura enviada', {
          description: `${
            data.analizadaConIa
              ? `Leída con IA${data.importe != null ? ` (${formatCurrency(data.importe)})` : ''}. Finanzas ya la tiene en Gastos.`
              : `Finanzas ya la tiene en Gastos${data.avisoIa ? ` (sin lectura automática: ${data.avisoIa})` : ''}.`
          }${esCaller ? ' Tu informe de llamadas, seguimientos y ventas queda guardado con la factura para dirección.' : ''}`,
        })
      }
      setAmount('')
      if (fileRef.current) fileRef.current.value = ''
      fetchInvoices()
      onSubida?.()
    } finally {
      setUploading(false)
    }
  }

  const revisarFactura = async (
    inv: CommissionInvoice,
    accion: 'aprobar' | 'rechazar' | 'pagar',
    nota?: string
  ): Promise<boolean> => {
    setRevisando(inv.id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/commissions/invoices`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: inv.id, action: accion, ...(nota ? { note: nota } : {}) }),
      })
      const data = (await res.json().catch(() => ({}))) as { error?: string; changed?: boolean }
      if (!res.ok) {
        toast.error('No se pudo actualizar la factura', { description: data.error })
        return false
      }
      const titulo =
        data.changed === false
          ? 'La factura ya estaba en ese estado'
          : accion === 'aprobar'
            ? 'Factura aprobada'
            : accion === 'rechazar'
              ? 'Factura rechazada'
              : 'Factura marcada como pagada'
      toast.success(titulo, {
        description:
          accion === 'pagar'
            ? 'El gasto vinculado en Gastos también queda pagado.'
            : accion === 'rechazar'
              ? 'La persona verá el motivo y podrá corregir y volver a enviarla.'
              : 'Podrás marcarla como pagada cuando se abone.',
      })
      await fetchInvoices()
      onSubida?.()
      return true
    } catch (e) {
      toast.error('No se pudo actualizar la factura', {
        description: e instanceof Error ? e.message : 'Error de conexión',
      })
      return false
    } finally {
      setRevisando(null)
    }
  }

  const confirmarRechazo = async () => {
    if (!rechazo) return
    const motivo = rechazo.motivo.trim()
    if (!motivo) {
      toast.error('Indica el motivo del rechazo')
      return
    }
    const inv = invoices.find((i) => i.id === rechazo.id)
    if (!inv) {
      setRechazo(null)
      return
    }
    setRechazo({ ...rechazo, enviando: true })
    const ok = await revisarFactura(inv, 'rechazar', motivo)
    if (ok) setRechazo(null)
    else setRechazo((prev) => (prev ? { ...prev, enviando: false } : null))
  }

  if (available === false) return null

  return (
    <div className="space-y-4">
      {/* Panel del comercial: subir la factura del mes */}
      {showOwnUploader && (
        <div className="rounded-xl border border-border bg-card/50 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-brand-400" />
            <h3 className="text-sm font-semibold text-foreground">Mi factura de comisiones</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Adjunta tu factura del mes cerrado. Se analiza con IA y llega directamente al departamento financiero
            (aparece en Gastos); el resto del equipo no la ve.
          </p>

          {esCaller && (
            <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-3" aria-live="polite">
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <p className="text-xs font-medium text-foreground">
                  Informe de tu actividad · {mayuscula(monthLabel(period))}
                </p>
                <span className="text-2xs text-muted-foreground">Se guarda con tu factura para dirección</span>
              </div>
              {reporteCargando ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Cargando informe">
                  {[0, 1, 2, 3].map((i) => (
                    <Skeleton key={i} className="h-[58px] rounded-md border border-border/70 bg-card/50" />
                  ))}
                </div>
              ) : reporteError ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-red-400">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  <span>{reporteError}</span>
                  <button
                    type="button"
                    onClick={() => setReporteIntento((n) => n + 1)}
                    className="text-brand-400 underline underline-offset-2 hover:text-brand-300"
                  >
                    Reintentar
                  </button>
                </div>
              ) : reporteCaller ? (
                <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-md border border-border/70 bg-card/60 px-2.5 py-2">
                    <dt className="flex items-center gap-1 text-2xs text-muted-foreground">
                      <Phone className="h-3 w-3 text-brand-400" aria-hidden /> Llamadas
                    </dt>
                    <dd className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">
                      {reporteCaller.llamadas}
                    </dd>
                  </div>
                  <div className="rounded-md border border-border/70 bg-card/60 px-2.5 py-2">
                    <dt className="flex items-center gap-1 text-2xs text-muted-foreground">
                      <MessageSquare className="h-3 w-3 text-brand-400" aria-hidden /> Seguimientos
                    </dt>
                    <dd className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">
                      {reporteCaller.seguimientos}
                    </dd>
                  </div>
                  <div className="rounded-md border border-border/70 bg-card/60 px-2.5 py-2">
                    <dt className="flex items-center gap-1 text-2xs text-muted-foreground">
                      <ShoppingBag className="h-3 w-3 text-brand-400" aria-hidden /> Ventas
                    </dt>
                    <dd className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">
                      {reporteCaller.ventas}
                    </dd>
                  </div>
                  <div className="rounded-md border border-border/70 bg-card/60 px-2.5 py-2">
                    <dt className="text-2xs text-muted-foreground">Comisión generada</dt>
                    <dd className="mt-0.5 text-lg font-semibold tabular-nums text-foreground">
                      {formatCurrency(reporteCaller.importeVentas)}
                    </dd>
                  </div>
                </dl>
              ) : null}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <Label className="text-muted-foreground text-xs">Mes facturado</Label>
              {mes ? (
                <div className="flex h-9 items-center rounded-md border border-border bg-muted px-3 text-sm text-foreground">
                  {mayuscula(monthLabel(period))}
                  <span className="ml-2 text-xs text-muted-foreground">(se cambia arriba)</span>
                </div>
              ) : (
                <Select value={period} onValueChange={setPeriod}>
                  <SelectTrigger className="bg-muted border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {months.map((m) => (
                      <SelectItem key={m.value} value={m.value}>
                        {m.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              {period.slice(0, 7) >= hoyYm && (
                <p className="text-xs text-amber-300">
                  {mayuscula(monthLabel(period))} aún no ha cerrado: finanzas la verá como gasto de{' '}
                  {monthLabel(`${mesDePagoPrevisto(period.slice(0, 7))}-01`)}. Si facturas un mes ya cerrado, cámbialo
                  antes de subirla.
                </p>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-muted-foreground text-xs">Importe de tu factura (€) — opcional</Label>
              <Input
                type="number"
                inputMode="decimal"
                min="0"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="bg-muted border-border"
              />
              {sugerido != null && sugerido > 0 && !amount.trim() && (
                <button
                  type="button"
                  onClick={() => setAmount(String(sugerido))}
                  className="text-xs text-brand-400 hover:text-brand-300"
                >
                  Usar {formatCurrency(sugerido)} (tus comisiones de ese mes)
                </button>
              )}
              {!amount.trim() && (
                <p className="text-xs text-muted-foreground">Si lo dejas vacío, lo lee la IA de la factura.</p>
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-muted-foreground text-xs">Archivo (PDF/imagen)</Label>
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf,image/*"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) handleUpload(f)
                }}
                className="hidden"
              />
              <Button
                type="button"
                variant="outline"
                disabled={uploading}
                onClick={() => fileRef.current?.click()}
                className="w-full"
              >
                {uploading ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Subiendo y analizando…
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4 mr-2" />
                    Adjuntar factura
                  </>
                )}
              </Button>
            </div>
          </div>

          {myInvoiceForPeriod && (
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-sm text-emerald-400">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Factura de {monthLabel(myInvoiceForPeriod.period_month)} enviada</span>
                <span
                  className={`inline-flex items-center rounded-full border border-border bg-card/60 px-2 py-0.5 text-2xs font-medium ${claseEstadoFactura(myInvoiceForPeriod.status)}`}
                >
                  {etiquetaEstadoFactura(myInvoiceForPeriod.status)}
                </span>
                {myInvoiceForPeriod.invoice_url && (
                  <button
                    type="button"
                    onClick={() => void openInvoice(myInvoiceForPeriod.invoice_url!)}
                    className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300"
                  >
                    Ver <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
              {myInvoiceForPeriod.status === 'rechazada' && myInvoiceForPeriod.review_note && (
                <p className="text-xs text-red-400">
                  Motivo del rechazo: {myInvoiceForPeriod.review_note}. Corrige y vuelve a adjuntar la factura.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Mis facturas, mes a mes (quien no administra no ve la tabla del equipo) */}
      {/* Con el selector único de mes, el registro de facturas vive en el historial del panel */}
      {!mes && showOwnUploader && !isAdmin && misFacturas.length > 0 && (
        <div className="rounded-xl border border-border bg-card/50 p-5 space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Mis facturas</h3>
          <ul className="divide-y divide-border">
            {misFacturas.map((inv) => (
              <li key={inv.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="text-foreground">{mayuscula(monthLabel(inv.period_month))}</span>
                <span className="flex items-center gap-4">
                  <span className="tabular-nums text-foreground">{formatCurrency(inv.amount)}</span>
                  <span className={claseEstadoFactura(inv.status)}>{etiquetaEstadoFactura(inv.status)}</span>
                  {inv.invoice_url && (
                    <button
                      type="button"
                      onClick={() => void openInvoice(inv.invoice_url!)}
                      className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300"
                    >
                      Ver <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Panel admin/director: facturas de todo el equipo, SIEMPRE por meses */}
      {isAdmin && (
        <div className="rounded-xl border border-border bg-card/50 p-5 space-y-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              {focusedMember ? `Facturas de ${focusedMember.full_name}` : 'Facturas de comisiones del equipo'}
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Lo que se genera un mes se paga el mes siguiente. Filtra por meses.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <Label className="text-muted-foreground text-xs">Periodo</Label>
              <Select value={presetMeses} onValueChange={(v) => setPresetMeses(v as PresetMeses)}>
                <SelectTrigger className="w-48 bg-muted border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PRESETS_MESES.map((p) => (
                    <SelectItem key={p.value} value={p.value}>
                      {p.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(
              [
                ['Desde', rango.desde, setDesdeYm],
                ['Hasta', rango.hasta, setHastaYm],
              ] as const
            ).map(([etiqueta, valor, set]) => (
              <div key={etiqueta} className="space-y-1">
                <Label className="text-muted-foreground text-xs">{etiqueta} (mes)</Label>
                <Input
                  type="month"
                  value={valor}
                  onChange={(e) => {
                    setDesdeYm(rango.desde)
                    setHastaYm(rango.hasta)
                    set(e.target.value)
                    setPresetMeses('rango')
                  }}
                  className="bg-muted border-border"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">Facturas pendientes de pago</p>
              <p className="text-lg font-bold text-amber-400 tabular-nums">
                {formatCurrency(totalFacturas(['recibida', 'aprobada']))}
              </p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">Facturas pagadas</p>
              <p className="text-lg font-bold text-emerald-400 tabular-nums">
                {formatCurrency(totalFacturas(['pagada']))}
              </p>
            </div>
            <div className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">Nº de facturas</p>
              <p className="text-lg font-bold text-foreground tabular-nums">{visibleTeamInvoices.length}</p>
            </div>
          </div>

          {resumenPagos.length > 0 && (
            <div className="overflow-x-auto">
              <p className="mb-1 text-xs text-muted-foreground">Comisiones de colaboradores por mes de pago</p>
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground border-b border-border">
                    <th className="py-2 pr-3 font-medium">Mes de pago</th>
                    <th className="py-2 pr-3 font-medium">Pagado</th>
                    <th className="py-2 font-medium">Por pagar</th>
                  </tr>
                </thead>
                <tbody>
                  {resumenPagos.map((f) => (
                    <tr key={f.mes} className="border-b border-border/60">
                      <td className="py-2 pr-3 text-foreground">{mayuscula(monthLabel(`${f.mes}-01`))}</td>
                      <td className="py-2 pr-3 text-emerald-400 tabular-nums">{formatCurrency(f.pagado)}</td>
                      <td className="py-2 text-amber-400 tabular-nums">{formatCurrency(f.porPagar)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {rechazo && (
            <div className="space-y-2 rounded-lg border border-red-400/30 bg-red-400/5 p-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Rechazar factura de {memberName(invoices.find((i) => i.id === rechazo.id)?.user_id ?? '')}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    El motivo queda visible para la persona, que podrá corregir y volver a enviarla.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setRechazo(null)}
                  aria-label="Cancelar rechazo"
                  className="rounded-md p-2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <Label htmlFor="motivo-rechazo" className="text-xs text-muted-foreground">
                Motivo del rechazo
              </Label>
              <Input
                id="motivo-rechazo"
                value={rechazo.motivo}
                onChange={(e) => setRechazo({ ...rechazo, motivo: e.target.value })}
                placeholder="Ej.: el importe no coincide con las ventas del mes"
                maxLength={2000}
                disabled={rechazo.enviando}
                autoFocus
                className="bg-muted border-border"
              />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="outline" onClick={() => setRechazo(null)} disabled={rechazo.enviando}>
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void confirmarRechazo()}
                  disabled={rechazo.enviando || !rechazo.motivo.trim()}
                  className="border-red-400/40 text-red-400 hover:bg-red-400/10 hover:text-red-300"
                >
                  {rechazo.enviando ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                  Confirmar rechazo
                </Button>
              </div>
            </div>
          )}

          {visibleTeamInvoices.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No hay facturas subidas en este rango de meses
              {focusedMember ? ` de ${focusedMember.full_name}` : ''}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground border-b border-border">
                    <th className="py-2 pr-3 font-medium">Miembro</th>
                    <th className="py-2 pr-3 font-medium">Mes generado</th>
                    <th className="py-2 pr-3 font-medium">Recibida</th>
                    <th className="py-2 pr-3 font-medium">Pago previsto</th>
                    <th className="py-2 pr-3 font-medium">Importe</th>
                    <th className="py-2 pr-3 font-medium">Estado</th>
                    <th className="py-2 pr-3 font-medium">Factura</th>
                    <th className="py-2 font-medium"></th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTeamInvoices.map((inv) => {
                    const recibida = inv.created_at.slice(0, 7)
                    return (
                      <tr key={inv.id} className="border-b border-border/60">
                        <td className="py-2 pr-3 align-top text-foreground">
                          <div>{memberName(inv.user_id)}</div>
                          {inv.caller_report && (
                            <p
                              className="mt-0.5 whitespace-nowrap text-2xs text-muted-foreground"
                              title="Informe de la cold caller al enviar la factura"
                            >
                              {inv.caller_report.llamadas ?? 0} llam. · {inv.caller_report.seguimientos ?? 0} seguim. ·{' '}
                              {inv.caller_report.ventas ?? 0} ventas
                            </p>
                          )}
                        </td>
                        <td className="py-2 pr-3 text-foreground">{mayuscula(monthLabel(inv.period_month))}</td>
                        <td className="py-2 pr-3 text-foreground">{mayuscula(monthLabel(`${recibida}-01`))}</td>
                        <td className="py-2 pr-3 text-foreground">
                          {mayuscula(monthLabel(`${mesDePagoPrevisto(inv.period_month.slice(0, 7))}-01`))}
                        </td>
                        <td className="py-2 pr-3 text-foreground">{formatCurrency(inv.amount)}</td>
                        <td className="py-2 pr-3 align-top">
                          <span className={claseEstadoFactura(inv.status)}>{etiquetaEstadoFactura(inv.status)}</span>
                          {inv.status === 'rechazada' && inv.review_note && (
                            <p className="mt-0.5 max-w-[14rem] break-words text-2xs text-red-400">{inv.review_note}</p>
                          )}
                        </td>
                        <td className="py-2 pr-3">
                          {inv.invoice_url ? (
                            <button
                              type="button"
                              onClick={() => void openInvoice(inv.invoice_url!)}
                              className="inline-flex items-center gap-1 text-brand-400 hover:text-brand-300"
                            >
                              Ver <ExternalLink className="w-3 h-3" />
                            </button>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-2 align-top text-right">
                          <div className="flex flex-wrap justify-end gap-2">
                            {inv.status === 'recibida' && (
                              <>
                                <Button
                                  size="sm"
                                  onClick={() => void revisarFactura(inv, 'aprobar')}
                                  disabled={revisando === inv.id}
                                >
                                  {revisando === inv.id ? (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Check className="mr-1.5 h-3.5 w-3.5" />
                                  )}
                                  Aprobar
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setRechazo({ id: inv.id, motivo: '', enviando: false })}
                                  disabled={revisando === inv.id}
                                >
                                  Rechazar
                                </Button>
                              </>
                            )}
                            {inv.status === 'aprobada' && (
                              <>
                                <Button
                                  size="sm"
                                  onClick={() => void revisarFactura(inv, 'pagar')}
                                  disabled={revisando === inv.id}
                                >
                                  {revisando === inv.id ? (
                                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <CreditCard className="mr-1.5 h-3.5 w-3.5" />
                                  )}
                                  Marcar pagada
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => setRechazo({ id: inv.id, motivo: '', enviando: false })}
                                  disabled={revisando === inv.id}
                                >
                                  Rechazar
                                </Button>
                              </>
                            )}
                            {inv.status === 'pagada' && <span className="text-xs text-muted-foreground">Pagada</span>}
                            {inv.status === 'rechazada' && (
                              <span className="text-xs text-muted-foreground">Esperando reenvío</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
