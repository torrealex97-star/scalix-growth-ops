'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createClient } from '@/lib/supabase/client'
import { leerTodas } from '@/lib/supabase/paginate'
import { activeUserNamesQuery } from '@/lib/users'
import { Download, Plus, Sparkles, X } from 'lucide-react'
import { toast } from 'sonner'
import { formatCurrency, formatDate, formatNumber, formatPercent } from '@/lib/utils'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import {
  downloadCSV,
  getPeriodRange,
  getPreviousPeriodRange,
  inPeriod,
  periodFileTag as makePeriodFileTag,
  type PeriodPreset,
  type PeriodRange,
} from '@/lib/filters/period'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { porRevisarFueraDelPeriodo, rangoQueContiene } from '@/lib/finance/gastos-por-revisar'
import {
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  TONO,
  Tabla,
  sinDecimales,
  type Tono,
} from '@/components/cobros/tabla'
import { nombreCategoria } from '@/components/finanzas/TablaFacturas'
import { Aviso, BarraFila, Plegado } from '@/components/marketing/graficas'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { nombreParaAlmacen } from '@/lib/storage/nombre-archivo'
import { TrendChart } from '@/components/os/TrendChart'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import { InvoicePreview } from '@/components/finance/InvoicePreview'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const CATEGORIES = [
  { value: 'publicidad', label: 'Publicidad' },
  { value: 'sueldos', label: 'Sueldos' },
  { value: 'comisiones', label: 'Comisiones' },
  { value: 'herramientas', label: 'Herramientas' },
  { value: 'eventos', label: 'Eventos' },
  { value: 'cogs', label: 'Costes directos' },
  { value: 'otros', label: 'Otros' },
] as const

const STATUS_OPTIONS = [
  { value: 'pagado', label: 'Pagado' },
  { value: 'en_revision', label: 'En revisión' },
  { value: 'pendiente', label: 'Sin pagar' },
] as const

const STATUS_LABELS: Record<Expense['status'], string> = {
  pagado: 'Pagado',
  en_revision: 'En revisión',
  pendiente: 'Sin pagar',
}

const STATUS_TONO: Record<Expense['status'], Tono> = { pagado: 'marca', en_revision: 'ambar', pendiente: 'rojo' }

const FREQUENCIES = [
  { value: 'mensual', label: 'Mensual' },
  { value: 'trimestral', label: 'Trimestral' },
  { value: 'anual', label: 'Anual' },
  { value: 'puntual', label: 'Puntual' },
] as const

const PAYMENT_METHODS = [
  { value: 'tarjeta', label: 'Tarjeta' },
  { value: 'transferencia', label: 'Transferencia' },
  { value: 'efectivo', label: 'Efectivo' },
  { value: 'domiciliacion', label: 'Domiciliación' },
] as const

type Expense = {
  id: string
  concept: string
  category: 'publicidad' | 'sueldos' | 'comisiones' | 'herramientas' | 'eventos' | 'cogs' | 'otros'
  subcategory: string | null
  amount: number
  expense_date: string
  recurring: boolean
  frequency: 'mensual' | 'trimestral' | 'anual' | 'puntual' | null
  payment_method: string | null
  status: 'pagado' | 'en_revision' | 'pendiente'
  counterparty: string | null
  invoice_number: string | null
  invoice_due_date: string | null
  counterparty_tax_id: string | null
  counterparty_address: string | null
  counterparty_bank_account: string | null
  counterparty_bank_name: string | null
  paid_at: string | null
  paid_from_account: string | null
  payment_reference: string | null
  person_id: string | null
  notes: string | null
  created_by: string | null
  created_at?: string | null
  invoice_url: string | null
  needs_review: boolean
  ai_extracted: Record<string, unknown> | null
  auto_source: string | null
}
type DbUser = { id: string; full_name: string }

type AiExtracted = {
  concept?: string
  amount?: number
  currency?: string
  original_amount?: number
  original_currency?: string
  fx_rate?: number
  vat?: number
  category?: Expense['category']
  counterparty?: string
  invoice_number?: string
  invoice_due_date?: string
  counterparty_tax_id?: string
  counterparty_address?: string
  counterparty_bank_account?: string
  counterparty_bank_name?: string
  expense_date?: string
  suggested_person?: string
  confidence?: number
}

// Nota legible para dejar constancia de una conversión de moneda automática.
function currencyConversionNote(extracted: AiExtracted): string | null {
  if (
    !extracted.original_currency ||
    typeof extracted.original_amount !== 'number' ||
    typeof extracted.amount !== 'number'
  )
    return null
  const original = formatNumber(extracted.original_amount, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  const rate =
    extracted.fx_rate == null
      ? '?'
      : formatNumber(extracted.fx_rate, { minimumFractionDigits: 4, maximumFractionDigits: 4 })
  return `Factura original en ${extracted.original_currency} ${original} · convertido a ${formatCurrency(extracted.amount)} (tasa ${rate})`
}

const emptyForm = {
  concept: '',
  category: 'publicidad' as Expense['category'],
  subcategory: '',
  amount: '',
  expense_date: new Date().toISOString().slice(0, 10),
  recurring: false,
  frequency: 'puntual' as NonNullable<Expense['frequency']>,
  payment_method: 'transferencia',
  status: 'pagado' as Expense['status'],
  counterparty: '',
  invoice_number: '',
  invoice_due_date: '',
  counterparty_tax_id: '',
  counterparty_address: '',
  counterparty_bank_account: '',
  counterparty_bank_name: '',
  paid_from_account: '',
  payment_reference: '',
  person_id: '',
  notes: '',
}

const emptyEditForm = {
  concept: '',
  category: 'publicidad' as Expense['category'],
  subcategory: '',
  amount: '',
  expense_date: '',
  status: 'pagado' as Expense['status'],
  counterparty: '',
  paid_from_account: '',
  payment_reference: '',
  notes: '',
}

// Extrae el path del objeto dentro del bucket 'facturas' a partir de una URL pública de Supabase Storage
// invoice_url guarda ahora la RUTA del objeto (el bucket es privado). Se mantiene la extracción
// desde URL para filas antiguas que guardaron el enlace público completo.
function extractStoragePath(pathOrUrl: string): string | null {
  if (!/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl || null
  const marker = '/object/public/facturas/'
  const idx = pathOrUrl.indexOf(marker)
  if (idx === -1) return null
  return decodeURIComponent(pathOrUrl.slice(idx + marker.length))
}

// De dónde viene un gasto, para que finanzas sepa si lo creó una persona o el sistema antes de pagarlo.
function origenGasto(e: Expense, users: DbUser[]): string {
  const nombre = (id: string | null) => (id ? users.find((u) => u.id === id)?.full_name : null) ?? null
  const persona = nombre(e.person_id)
  const quien = nombre(e.created_by)
  const src = e.auto_source ?? ''
  if (src.startsWith('commission_invoice:'))
    return `factura mensual de ${persona ?? 'un colaborador'} (el gasto se crea al subir su factura)`
  if (src.startsWith('salary:'))
    return `pago mensual de ${persona ?? 'un miembro'} (generado el día 1; se cierra al subir su factura de ese mes)`
  if (src.startsWith('recurring:')) return 'copia mensual de un gasto recurrente'
  if (src.startsWith('campaign:')) return 'sincronizado desde Meta / campañas'
  if (src) return `automático (${src.split(':')[0]})`
  if (e.ai_extracted) return `factura subida a mano${quien ? ` por ${quien}` : ''} y leída con IA`
  return `creado a mano${quien ? ` por ${quien}` : ''}`
}

export default function ExpensesPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const [items, setItems] = useState<Expense[]>([])
  const [users, setUsers] = useState<DbUser[]>([])
  const [loading, setLoading] = useState(true)
  const [fallo, setFallo] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)
  const [ne, setNe] = useState(emptyForm)
  const [analyzing, setAnalyzing] = useState(false)
  const [aiFile, setAiFile] = useState<File | null>(null)
  const [aiExtracted, setAiExtracted] = useState<AiExtracted | null>(null)
  const [aiValidacion, setAiValidacion] = useState<{ ok: boolean; checks: { ok: boolean; texto: string }[] } | null>(
    null
  )
  const [generating, setGenerating] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [canManage, setCanManage] = useState(false)
  const [editing, setEditing] = useState<Expense | null>(null)
  const [ee, setEe] = useState(emptyEditForm)
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('month')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [q, setQ] = useState('')
  const [expandedInvoiceId, setExpandedInvoiceId] = useState<string | null>(null)
  const [bulkProgress, setBulkProgress] = useState<
    { name: string; status: 'analizando' | 'guardada' | 'error'; error?: string }[] | null
  >(null)
  const [attachingId, setAttachingId] = useState<string | null>(null)
  const attachInputRef = useRef<HTMLInputElement>(null)
  const [attachTargetId, setAttachTargetId] = useState<string | null>(null)

  const load = async () => {
    setLoading(true)
    const supabase = createClient()
    const [eRes, uRes] = await Promise.all([
      leerTodas(() =>
        supabase
          .from('expenses')
          .select('*')
          .eq('tenant_id', tenantId)
          .order('expense_date', { ascending: false })
          .order('id')
      ),
      activeUserNamesQuery(supabase, tenantId),
    ])
    // Sin esto, un fallo de RLS al cargar gastos dejaba la pantalla vacía en silencio,
    // indistinguible de "no hay gastos este mes" (módulo de dinero, alto impacto si pasa
    // desapercibido).
    setFallo(eRes.error ? eRes.error.message : null)
    setItems((eRes.data as Expense[]) || [])
    setUsers((uRes.data as DbUser[]) || [])

    setCanManage(sesion?.rol === 'admin' || sesion?.rol === 'director')
    setLoading(false)
  }
  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesion])

  const periodRange = useMemo(
    () => getPeriodRange(periodPreset, customFrom, customTo),
    [periodPreset, customFrom, customTo]
  )

  const monthItems = useMemo(() => {
    return items.filter((e) => inPeriod(e.expense_date, periodRange))
  }, [items, periodRange])

  const periodFileTag = useMemo(() => {
    return makePeriodFileTag(periodPreset, customFrom, customTo)
  }, [periodPreset, customFrom, customTo])

  const handleExportCSV = () => {
    const headers = [
      'Fecha',
      'Concepto',
      'Categoria',
      'Subcategoria',
      'Importe',
      'Estado',
      'Recurrente',
      'Frecuencia',
      'Metodo de pago',
      'Contraparte',
      'Notas',
    ]
    const rows = monthItems.map((e) => [
      formatDate(e.expense_date),
      e.concept,
      nombreCategoria(e.category),
      e.subcategory ?? '',
      e.amount,
      STATUS_LABELS[e.status],
      e.recurring ? 'Si' : 'No',
      e.frequency ?? '',
      e.payment_method ?? '',
      e.counterparty ?? '',
      e.notes ?? '',
    ])
    downloadCSV(`gastos_${periodFileTag}.csv`, headers, rows)
  }

  const computeTotals = (list: Expense[]) => {
    const total = list.reduce((sum, e) => sum + Number(e.amount || 0), 0)
    const pagado = list.filter((e) => e.status === 'pagado').reduce((s, e) => s + Number(e.amount || 0), 0)
    const enRevision = list.filter((e) => e.status === 'en_revision').reduce((s, e) => s + Number(e.amount || 0), 0)
    const pendiente = list.filter((e) => e.status === 'pendiente').reduce((s, e) => s + Number(e.amount || 0), 0)
    const recurrenteMensual = list
      .filter((e) => e.recurring && e.frequency === 'mensual')
      .reduce((s, e) => s + Number(e.amount || 0), 0)
    return { total, pagado, enRevision, pendiente, recurrenteMensual }
  }

  const totals = useMemo(() => computeTotals(monthItems), [monthItems])

  // En qué se va el dinero: reparto del gasto del periodo entre categorías, de más a menos.
  const gastoPorCategoria = useMemo(() => {
    const porCat = new Map<string, number>()
    for (const e of monthItems) {
      const etiqueta = nombreCategoria(e.category)
      porCat.set(etiqueta, (porCat.get(etiqueta) ?? 0) + Number(e.amount || 0))
    }
    return [...porCat.entries()]
      .map(([label, value]) => ({ label, value }))
      .filter((c) => c.value > 0)
      .sort((a, b) => b.value - a.value)
  }, [monthItems])

  // Serie diaria del periodo. Los días SIN gasto se dejan a null y no a 0: la línea se parte en vez
  // de dibujar una caída que no ocurrió (un día sin facturas no es un día de gasto cero medido).
  const serieDiaria = useMemo(() => {
    const porDia = new Map<string, number>()
    for (const e of monthItems) {
      const dia = String(e.expense_date).slice(0, 10)
      porDia.set(dia, (porDia.get(dia) ?? 0) + Number(e.amount || 0))
    }
    return [...porDia.keys()].sort().map((date) => ({ date, value: porDia.get(date) ?? null }))
  }, [monthItems])

  // Rango del periodo anterior (misma duración, desplazado hacia atrás) para la comparativa MoM.
  const previousPeriodRange: PeriodRange = useMemo(() => getPreviousPeriodRange(periodRange), [periodRange])
  const hasPreviousPeriod = previousPeriodRange.from !== null && previousPeriodRange.to !== null

  const previousItems = useMemo(() => {
    if (!hasPreviousPeriod) return []
    return items.filter((e) => inPeriod(e.expense_date, previousPeriodRange))
  }, [items, previousPeriodRange, hasPreviousPeriod])

  const previousTotals = useMemo(() => computeTotals(previousItems), [previousItems])
  const gastoPeriodoAnterior = useMemo(
    () => (hasPreviousPeriod ? previousTotals.total : null),
    [hasPreviousPeriod, previousTotals.total]
  )

  const estados = [
    { key: 'pagado', importe: totals.pagado },
    { key: 'en_revision', importe: totals.enRevision },
    { key: 'pendiente', importe: totals.pendiente },
  ] as const
  // Comparar un mes a medias con uno entero diría siempre «gastas menos»: por eso se dice la cifra, no «ahorras».
  const cambio =
    hasPreviousPeriod && previousTotals.total > 0
      ? `${formatCurrency(previousTotals.total)} en el periodo anterior`
      : null

  // Filas visibles en la tabla según la búsqueda de texto (los totales se mantienen sobre el periodo).
  const visibleItems = useMemo(() => {
    const nq = normalizeText(q.trim())
    if (!nq) return monthItems
    return monthItems.filter(
      (e) =>
        normalizeText(e.concept || '').includes(nq) ||
        normalizeText(e.counterparty || '').includes(nq) ||
        normalizeText(e.subcategory || '').includes(nq) ||
        normalizeText(e.notes || '').includes(nq) ||
        normalizeText(nombreCategoria(e.category)).includes(nq)
    )
  }, [monthItems, q])

  // Pendientes de revisar con fecha FUERA del periodo (p. ej. la factura de un colaborador, que se fecha en su
  // mes de pago): NO se listan en la tabla del periodo; el aviso de arriba dice cuántos son y cómo verlos, y
  // nunca entran en los totales del periodo.
  const revisarFuera = useMemo(() => porRevisarFueraDelPeriodo(items, periodRange), [items, periodRange])

  // Un clic desde el aviso: pasar el periodo a «Personalizado» con el rango que CONTIENE esas facturas
  // (el extremo de sus propias fechas, no uno inventado). Sin ese clic siguen fuera de la tabla y de los
  // totales; con él, el periodo pasa a ser el suyo y ya no queda nada «fuera» que avisar.
  const rangoRevision = useMemo(() => rangoQueContiene(revisarFuera), [revisarFuera])
  const verLosDeFuera = () => {
    if (!rangoRevision) return
    setPeriodPreset('custom')
    setCustomFrom(rangoRevision.from)
    setCustomTo(rangoRevision.to)
    // Con una búsqueda activa las facturas estarían dentro del rango pero seguirían sin verse: el clic
    // promete verlas, así que se limpia la búsqueda en vez de dejar una tabla que parece vacía.
    setQ('')
  }

  const updateStatus = async (id: string, next: Expense['status']) => {
    const prev = items
    setItems((cur) =>
      cur.map((e) =>
        e.id === id
          ? {
              ...e,
              status: next,
              paid_at: next === 'pagado' ? (e.paid_at ?? new Date().toISOString().slice(0, 10)) : e.paid_at,
            }
          : e
      )
    )
    const supabase = createClient()
    // paid_at: trazabilidad de cuándo se pagó. Se fija al pasar a 'pagado' (si aún no tiene fecha
    // introducida) y se conserva al reabrir el gasto para no perder el histórico.
    const { error } = await supabase
      .from('expenses')
      .update(
        next === 'pagado'
          ? { status: next, paid_at: items.find((e) => e.id === id)?.paid_at ?? new Date().toISOString().slice(0, 10) }
          : { status: next }
      )
      .eq('id', id)
    if (error) {
      toast.error('No se pudo actualizar el estado', { description: error.message })
      setItems(prev)
    } else toast.success('Estado actualizado')
  }

  const resetNewModal = () => {
    setShowNew(false)
    setNe(emptyForm)
    setAiFile(null)
    setAiExtracted(null)
    setAiValidacion(null)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const readFileAsBase64 = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const result = reader.result as string
        // strip the "data:<mime>;base64," prefix
        const base64 = result.split(',')[1] || result
        resolve(base64)
      }
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(file)
    })

  const handleInvoiceFile = async (file: File) => {
    setAiFile(file)
    setAnalyzing(true)
    try {
      const fileBase64 = await readFileAsBase64(file)
      const res = await fetch(`/api/${tenant}/evergreen/ai/invoice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileBase64, mediaType: file.type }),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        toast.error('No se pudo analizar la factura', { description: data?.error || res.statusText })
        return
      }
      const extracted: AiExtracted = data.extracted || {}
      setAiExtracted(extracted)
      setAiValidacion(data.validacion ?? null)

      // buscar persona sugerida por nombre (case-insensitive)
      let matchedPersonId = ''
      if (extracted.suggested_person) {
        const match = users.find(
          (u) => u.full_name.trim().toLowerCase() === extracted.suggested_person!.trim().toLowerCase()
        )
        if (match) matchedPersonId = match.id
      }

      const conversionNote = currencyConversionNote(extracted)
      setNe((prev) => ({
        ...prev,
        concept: extracted.concept ?? prev.concept,
        amount: extracted.amount !== undefined ? String(extracted.amount) : prev.amount,
        category: (extracted.category as Expense['category']) ?? prev.category,
        counterparty: extracted.counterparty ?? prev.counterparty,
        subcategory: extracted.counterparty ?? prev.subcategory,
        expense_date: extracted.expense_date ?? prev.expense_date,
        invoice_number: extracted.invoice_number ?? prev.invoice_number,
        invoice_due_date: extracted.invoice_due_date ?? prev.invoice_due_date,
        counterparty_tax_id: extracted.counterparty_tax_id ?? prev.counterparty_tax_id,
        counterparty_address: extracted.counterparty_address ?? prev.counterparty_address,
        counterparty_bank_account: extracted.counterparty_bank_account ?? prev.counterparty_bank_account,
        counterparty_bank_name: extracted.counterparty_bank_name ?? prev.counterparty_bank_name,
        person_id: matchedPersonId || prev.person_id,
        notes: conversionNote ? [conversionNote, prev.notes].filter(Boolean).join(' · ') : prev.notes,
      }))
      if (conversionNote) toast.info(conversionNote)
      toast.success('Factura analizada — revisa los datos antes de crear')
    } catch (err) {
      toast.error('Error al analizar la factura', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setAnalyzing(false)
    }
  }

  // Analiza una factura con la IA y crea directamente el gasto (usado en la subida masiva,
  // donde no hay un formulario único que revisar antes de guardar cada una).
  const analyzeAndSaveInvoice = async (file: File): Promise<{ ok: true } | { ok: false; error: string }> => {
    try {
      const fileBase64 = await readFileAsBase64(file)
      const res = await fetch(`/api/${tenant}/evergreen/ai/invoice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileBase64, mediaType: file.type }),
      })
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        return { ok: false, error: data?.error || res.statusText || 'Error desconocido' }
      }
      const extracted: AiExtracted = data.extracted || {}

      const supabase = createClient()
      let invoiceUrl: string | null = null
      try {
        // Prefijo tenant_id/: permite que la política de Storage valide pertenencia por la ruta.
        const path = `${tenantId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${nombreParaAlmacen(file.name)}`
        const { error: uploadError } = await supabase.storage.from('facturas').upload(path, file)
        if (uploadError) {
          return { ok: false, error: `No se pudo subir el archivo: ${uploadError.message}` }
        }
        invoiceUrl = path
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'No se pudo subir el archivo' }
      }

      let matchedPersonId: string | null = null
      if (extracted.suggested_person) {
        const match = users.find(
          (u) => u.full_name.trim().toLowerCase() === extracted.suggested_person!.trim().toLowerCase()
        )
        if (match) matchedPersonId = match.id
      }

      const { error } = await supabase.from('expenses').insert({
        tenant_id: tenantId,
        concept: extracted.concept || file.name,
        category: (extracted.category as Expense['category']) || 'otros',
        subcategory: extracted.counterparty || null,
        amount: typeof extracted.amount === 'number' ? extracted.amount : 0,
        expense_date: extracted.expense_date || new Date().toISOString().slice(0, 10),
        recurring: false,
        frequency: null,
        payment_method: 'transferencia',
        status: 'pendiente',
        counterparty: extracted.counterparty || null,
        person_id: matchedPersonId,
        notes: currencyConversionNote(extracted),
        created_by: sesion?.userId ?? null,
        invoice_url: invoiceUrl,
        needs_review: true,
        ai_extracted: extracted,
      })
      if (error) return { ok: false, error: error.message }
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Error desconocido' }
    }
  }

  // Sube y analiza varias facturas seguidas. Cada una se guarda en cuanto se analiza; si una
  // falla no bloquea el resto.
  const handleBulkFiles = async (files: File[]) => {
    setBulkProgress(files.map((f) => ({ name: f.name, status: 'analizando' as const })))
    let okCount = 0
    for (let i = 0; i < files.length; i++) {
      const result = await analyzeAndSaveInvoice(files[i])
      setBulkProgress((prev) => {
        if (!prev) return prev
        const next = [...prev]
        next[i] = result.ok
          ? { name: files[i].name, status: 'guardada' }
          : { name: files[i].name, status: 'error', error: result.error }
        return next
      })
      if (result.ok) {
        okCount++
        load()
      }
    }
    if (okCount > 0)
      toast.success(`${okCount} factura${okCount === 1 ? '' : 's'} guardada${okCount === 1 ? '' : 's'} en Gastos`)
  }

  // Adjunta la factura real a un gasto YA creado (típicamente uno recurrente que el cron generó
  // el día 1 sin adjunto todavía): sube el archivo al mismo bucket y guarda invoice_url.
  const attachInvoiceToExpense = async (expenseId: string, file: File) => {
    setAttachingId(expenseId)
    try {
      const supabase = createClient()
      const path = `${tenantId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${nombreParaAlmacen(file.name)}`
      const { error: uploadError } = await supabase.storage.from('facturas').upload(path, file)
      if (uploadError) {
        toast.error('No se pudo subir la factura', { description: uploadError.message })
        return
      }
      const { error } = await supabase.from('expenses').update({ invoice_url: path }).eq('id', expenseId)
      if (error) {
        toast.error('No se pudo adjuntar la factura', { description: error.message })
        return
      }
      toast.success('Factura adjuntada')
      load()
    } finally {
      setAttachingId(null)
      setAttachTargetId(null)
    }
  }

  const onAttachInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file && attachTargetId) attachInvoiceToExpense(attachTargetId, file)
    if (attachInputRef.current) attachInputRef.current.value = ''
  }

  const onInvoiceInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : []
    if (files.length === 0) return
    if (files.length === 1) {
      setShowNew(true)
      handleInvoiceFile(files[0])
    } else {
      handleBulkFiles(files)
    }
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const [guardando, setGuardando] = useState(false)
  /** Un segundo clic mientras guarda creaba el gasto dos veces. */
  const guardar = async (fn: () => Promise<void>) => {
    if (guardando) return
    setGuardando(true)
    try {
      await fn()
    } catch {
      toast.error('No se ha guardado: no hay conexión')
    } finally {
      setGuardando(false)
    }
  }

  const crearGasto = async () => {
    if (!ne.concept.trim()) {
      toast.error('Pon un concepto')
      return
    }
    const amountNum = parseFloat(ne.amount)
    if (!ne.amount || isNaN(amountNum) || amountNum <= 0) {
      toast.error('Introduce un importe válido')
      return
    }
    if (!ne.expense_date) {
      toast.error('Selecciona una fecha')
      return
    }

    const supabase = createClient()
    let invoiceUrl: string | null = null
    if (aiFile) {
      try {
        const path = `${tenantId}/${Date.now()}-${nombreParaAlmacen(aiFile.name)}`
        const { error: uploadError } = await supabase.storage.from('facturas').upload(path, aiFile)
        if (uploadError) {
          // Se para aquí: crear el gasto igualmente lo dejaba sin su factura y sin que se notara.
          toast.error('No se pudo subir la factura, el gasto no se ha creado', { description: uploadError.message })
          return
        }
        invoiceUrl = path
      } catch (err) {
        toast.error('No se pudo subir la factura, el gasto no se ha creado', {
          description: err instanceof Error ? err.message : undefined,
        })
        return
      }
    }

    const { error } = await supabase.from('expenses').insert({
      tenant_id: tenantId,
      concept: ne.concept.trim(),
      category: ne.category,
      subcategory: ne.subcategory.trim() || null,
      amount: amountNum,
      expense_date: ne.expense_date,
      recurring: ne.recurring,
      frequency: ne.recurring ? ne.frequency : null,
      payment_method: ne.payment_method || null,
      status: ne.status,
      counterparty: ne.counterparty.trim() || null,
      invoice_number: ne.invoice_number.trim() || null,
      invoice_due_date: ne.invoice_due_date.trim() || null,
      counterparty_tax_id: ne.counterparty_tax_id.trim() || null,
      counterparty_address: ne.counterparty_address.trim() || null,
      counterparty_bank_account: ne.counterparty_bank_account.trim() || null,
      counterparty_bank_name: ne.counterparty_bank_name.trim() || null,
      paid_from_account: ne.paid_from_account.trim() || null,
      payment_reference: ne.payment_reference.trim() || null,
      paid_at: ne.status === 'pagado' ? ne.expense_date : null,
      person_id: ne.person_id || null,
      notes: ne.notes.trim() || null,
      created_by: sesion?.userId ?? null,
      invoice_url: invoiceUrl,
      needs_review: !!aiExtracted,
      ai_extracted: aiExtracted || null,
    })
    if (error) {
      toast.error('Error al crear el gasto', { description: error.message })
      return
    }
    toast.success('Gasto creado')
    resetNewModal()
    load()
  }

  const toggleReview = async (id: string) => {
    setItems((prev) => prev.map((e) => (e.id === id ? { ...e, needs_review: false } : e)))
    const supabase = createClient()
    const { error } = await supabase.from('expenses').update({ needs_review: false }).eq('id', id)
    if (error) {
      toast.error('No se pudo confirmar el gasto')
      load()
    }
  }

  const openEdit = (e: Expense) => {
    setEditing(e)
    setEe({
      concept: e.concept,
      category: e.category,
      subcategory: e.subcategory || '',
      amount: String(e.amount),
      expense_date: e.expense_date ? e.expense_date.slice(0, 10) : '',
      status: e.status,
      counterparty: e.counterparty || '',
      paid_from_account: e.paid_from_account || '',
      payment_reference: e.payment_reference || '',
      notes: e.notes || '',
    })
  }

  const closeEdit = () => {
    setEditing(null)
    setEe(emptyEditForm)
  }

  const guardarCambios = async () => {
    if (!editing) return
    if (!ee.concept.trim()) {
      toast.error('Pon un concepto')
      return
    }
    const amountNum = parseFloat(ee.amount)
    if (!ee.amount || isNaN(amountNum) || amountNum <= 0) {
      toast.error('Introduce un importe válido')
      return
    }
    if (!ee.expense_date) {
      toast.error('Selecciona una fecha')
      return
    }

    const supabase = createClient()
    const { error } = await supabase
      .from('expenses')
      .update({
        concept: ee.concept.trim(),
        category: ee.category,
        subcategory: ee.subcategory.trim() || null,
        amount: amountNum,
        expense_date: ee.expense_date,
        status: ee.status,
        counterparty: ee.counterparty.trim() || null,
        paid_from_account: ee.paid_from_account.trim() || null,
        payment_reference: ee.payment_reference.trim() || null,
        notes: ee.notes.trim() || null,
      })
      .eq('id', editing.id)
    if (error) {
      toast.error('Error al actualizar el gasto', { description: error.message })
      return
    }
    toast.success('Gasto actualizado')
    closeEdit()
    load()
  }

  const removeExpense = async (e: Expense) => {
    if (!confirm('¿Borrar este gasto? Esta acción no se puede deshacer.')) return
    const supabase = createClient()

    const prev = items
    setItems((cur) => cur.filter((it) => it.id !== e.id))
    // Primero el gasto y después su archivo: al revés, si el gasto no se podía borrar se quedaba sin factura.
    const { data, error } = await supabase.from('expenses').delete().eq('id', e.id).select('id')
    if (error || !data?.length) {
      toast.error('No se pudo borrar el gasto', { description: error?.message ?? 'No tienes permiso para borrarlo' })
      setItems(prev)
      return
    }
    toast.success('Gasto borrado')
    const path = e.invoice_url ? extractStoragePath(e.invoice_url) : null
    if (path) {
      const { error: storageError } = await supabase.storage.from('facturas').remove([path])
      if (storageError)
        toast.warning('El archivo de la factura no se pudo borrar', { description: storageError.message })
    }
  }

  const generateMonth = async () => {
    setGenerating(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/cron/monthly`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok || !data?.ok) {
        toast.error('No se pudieron generar los gastos del mes', { description: data?.error || res.statusText })
        return
      }
      toast.success(
        data.inserted
          ? `${data.inserted === 1 ? '1 gasto creado' : `${data.inserted} gastos creados`} de ${data.period}`
          : `Los gastos de ${data.period} ya estaban creados`
      )
      load()
    } catch (err) {
      toast.error('Error al generar los gastos del mes', {
        description: err instanceof Error ? err.message : undefined,
      })
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Gastos</h1>
          <p className="text-muted-foreground text-sm mt-1">Qué se ha gastado, qué falta por pagar y con qué factura</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,application/pdf"
            multiple
            className="hidden"
            onChange={onInvoiceInputChange}
          />
          <input
            ref={attachInputRef}
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            onChange={onAttachInputChange}
          />
          {canManage && (
            <>
              <Button
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
                disabled={analyzing || !!bulkProgress?.some((b) => b.status === 'analizando')}
              >
                <Sparkles /> {analyzing ? 'Leyendo factura…' : 'Subir facturas'}
              </Button>
              <Button onClick={() => setShowNew(true)}>
                <Plus /> Nuevo gasto
              </Button>
              <MenuFila
                etiqueta="Más acciones"
                acciones={[
                  {
                    texto: generating ? 'Creando…' : 'Crear los gastos fijos de este mes',
                    onClick: () => void generateMonth(),
                    disabled: generating,
                  },
                ]}
              />
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={setQ} placeholder="Concepto o proveedor…" className="w-full sm:w-64" />
        <PeriodFilterBar
          // PeriodFilterBar encapsula el DateRangeCalendarPopover sin duplicar el filtro temporal.
          preset={periodPreset}
          onPresetChange={setPeriodPreset}
          customFrom={customFrom}
          customTo={customTo}
          onCustomFromChange={setCustomFrom}
          onCustomToChange={setCustomTo}
          porMeses
          enLinea
        />
        <Button variant="outline" onClick={handleExportCSV} className="sm:ml-auto">
          <Download /> Exportar CSV
        </Button>
      </div>

      {bulkProgress && (
        <div className="bg-card/50 border border-border rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-foreground flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-brand-400" /> Leyendo tus facturas
            </h3>
            {!bulkProgress.some((b) => b.status === 'analizando') && (
              <button onClick={() => setBulkProgress(null)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <ul className="space-y-1 text-xs">
            {bulkProgress.map((b, i) => (
              <li key={`${b.name}-${i}`} className="flex items-center gap-2">
                {b.status === 'analizando' && <span className="text-brand-300">Analizando…</span>}
                {b.status === 'guardada' && <span className="text-foreground">Guardada</span>}
                {b.status === 'error' && <span className="text-red-400">Error{b.error ? `: ${b.error}` : ''}</span>}
                <span className="text-muted-foreground truncate">{b.name}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-64" />
        </div>
      ) : fallo ? (
        <div className="rounded-lg border border-border p-8 text-center text-sm" role="alert">
          <p>No se han podido cargar los gastos.</p>
          <p className="mt-1 text-xs text-muted-foreground">{fallo}</p>
          <button type="button" onClick={load} className="mt-3 text-brand-400 hover:underline">
            Reintentar
          </button>
        </div>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="dashboard-card min-w-0 p-5" aria-label="Gasto del periodo">
              <h2 className="text-sm font-semibold">Gastado en el periodo</h2>
              <p className="mt-2 flex flex-wrap items-baseline gap-x-3">
                <span className="text-3xl font-bold tracking-tight tabular-nums">{sinDecimales(totals.total)}</span>
                {cambio && <span className="text-sm text-muted-foreground">{cambio}</span>}
              </p>
              <div className="mt-4 flex h-2.5 gap-1 overflow-hidden rounded-full bg-foreground/[0.07]" aria-hidden>
                {estados
                  .filter((x) => x.importe > 0)
                  .map((x) => (
                    <span
                      key={x.key}
                      style={{ width: `${(x.importe / totals.total) * 100}%`, background: TONO[STATUS_TONO[x.key]] }}
                    />
                  ))}
              </div>
              <dl className="mt-4 space-y-2.5 text-sm">
                {estados.map((x) => (
                  <div key={x.key} className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ background: TONO[STATUS_TONO[x.key]] }}
                      aria-hidden
                    />
                    <dt>{STATUS_LABELS[x.key]}</dt>
                    <dd className="ml-auto font-semibold tabular-nums">{formatCurrency(x.importe)}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-4 flex flex-wrap justify-between gap-x-3 border-t border-border pt-3 text-sm">
                <span className="text-muted-foreground">Gastos fijos al mes</span>
                <span className="font-semibold tabular-nums">{formatCurrency(totals.recurrenteMensual)}</span>
                <span className="w-full text-xs text-muted-foreground">
                  Los sueldos y los gastos fijos se crean solos el día 1.
                </span>
              </p>
            </section>
            <section className="dashboard-card min-w-0 p-5" aria-label="Gasto por categoría">
              <h2 className="text-sm font-semibold">En qué se va</h2>
              {gastoPorCategoria.length ? (
                <ul className="mt-5 space-y-3.5">
                  {gastoPorCategoria.map((c) => (
                    <BarraFila key={c.label} etiqueta={c.label} pct={(c.value / gastoPorCategoria[0].value) * 100}>
                      <span className="font-medium text-foreground">{sinDecimales(c.value)}</span>{' '}
                      {formatPercent((c.value / totals.total) * 100, 0)}
                    </BarraFila>
                  ))}
                </ul>
              ) : (
                <p className="py-14 text-center text-sm text-muted-foreground">Sin gastos en este periodo.</p>
              )}
            </section>
          </div>

          {serieDiaria.length > 1 && (
            <Plegado titulo="Día a día" resumen={`${formatNumber(serieDiaria.length)} días con gasto`}>
              <TrendChart
                title="Gasto en el periodo"
                data={serieDiaria}
                previousTotal={gastoPeriodoAnterior}
                format={(n) => formatCurrency(n)}
              />
            </Plegado>
          )}

          {revisarFuera.length > 0 && (
            <Aviso
              titulo={
                revisarFuera.length === 1
                  ? 'Hay 1 gasto por revisar con fecha fuera de este periodo'
                  : `Hay ${formatNumber(revisarFuera.length)} gastos por revisar con fecha fuera de este periodo`
              }
              accion={
                /* Sin fechas legibles no hay rango que ofrecer; el recuento se queda igual, sin un botón inútil. */
                rangoRevision && (
                  <button type="button" onClick={verLosDeFuera} className="text-sm text-brand-400 hover:underline">
                    Verlos
                  </button>
                )
              }
            >
              No se listan aquí ni suman en los totales del periodo. La factura de un colaborador se fecha en el mes en
              que se le paga.
            </Aviso>
          )}

          <Tabla columnas={['Gasto', 'Categoría', 'Fecha', 'Importe', 'Estado', '']} minimo="min-w-[760px]">
            {!visibleItems.length && (
              <FilaVacia columnas={6}>
                {monthItems.length === 0 ? 'No hay gastos en este periodo.' : 'Ningún gasto coincide con la búsqueda.'}
              </FilaVacia>
            )}
            {visibleItems.map((e) => {
              const isExpanded = expandedInvoiceId === e.id
              const abrir = () => setExpandedInvoiceId((cur) => (cur === e.id ? null : e.id))
              const detalle = [
                e.counterparty,
                e.recurring && 'fijo',
                e.auto_source && 'creado solo',
                !e.invoice_url && 'sin factura',
              ]
                .filter(Boolean)
                .join(' · ')
              return (
                <Fragment key={e.id}>
                  <FilaFicha href={null} onAbrir={abrir} aria-expanded={isExpanded}>
                    <td className="max-w-80 p-3">
                      <Persona href={null} onAbrir={abrir} nombre={e.concept} detalle={detalle} />
                    </td>
                    <td className="p-3 text-muted-foreground">{nombreCategoria(e.category)}</td>
                    <td className="p-3 whitespace-nowrap text-muted-foreground">{formatDate(e.expense_date)}</td>
                    <td className="p-3 font-medium whitespace-nowrap tabular-nums">{formatCurrency(e.amount)}</td>
                    <td className="p-3" onClick={(ev) => ev.stopPropagation()}>
                      <div className="flex items-center gap-2">
                        {canManage ? (
                          <Select
                            value={e.status}
                            onValueChange={(v) => void updateStatus(e.id, v as Expense['status'])}
                          >
                            <SelectTrigger className="h-8 w-36 text-xs" aria-label={`Estado de ${e.concept}`}>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              {STATUS_OPTIONS.map((st) => (
                                <SelectItem key={st.value} value={st.value}>
                                  <span className="flex items-center gap-2">
                                    <span
                                      className="h-1.5 w-1.5 rounded-full"
                                      style={{ background: TONO[STATUS_TONO[st.value]] }}
                                      aria-hidden
                                    />
                                    {st.label}
                                  </span>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Estado tono={STATUS_TONO[e.status]}>{STATUS_LABELS[e.status]}</Estado>
                        )}
                        {e.needs_review && <Estado tono="ambar">Revisar</Estado>}
                      </div>
                    </td>
                    <td className="p-3" onClick={(ev) => ev.stopPropagation()}>
                      <div className="flex justify-end">
                        <MenuFila
                          etiqueta={`Acciones de ${e.concept}`}
                          acciones={
                            canManage
                              ? [
                                  e.needs_review && {
                                    texto: 'Dar por revisado',
                                    onClick: () => void toggleReview(e.id),
                                  },
                                  { texto: 'Editar', onClick: () => openEdit(e) },
                                  !e.invoice_url && {
                                    texto: attachingId === e.id ? 'Subiendo…' : 'Subir factura',
                                    onClick: () => {
                                      setAttachTargetId(e.id)
                                      attachInputRef.current?.click()
                                    },
                                  },
                                  { texto: 'Borrar', onClick: () => void removeExpense(e), peligro: true },
                                ]
                              : []
                          }
                        />
                      </div>
                    </td>
                  </FilaFicha>
                  {isExpanded && (
                    <tr className="border-b border-border/50 bg-muted/30">
                      <td colSpan={6} className="px-4 py-4">
                        <div className="mb-3 rounded border border-border bg-card/60 p-3 text-xs space-y-1">
                          <p className="font-medium text-foreground">Quién emite la factura y cómo se pagó</p>
                          <p className="text-muted-foreground">
                            Origen: {origenGasto(e, users)}
                            {e.created_at ? ` · creado el ${formatDate(e.created_at)}` : ''}
                          </p>
                          {(e.invoice_number || e.invoice_due_date) && (
                            <p className="text-muted-foreground">
                              Factura: {e.invoice_number ?? '—'}
                              {e.invoice_due_date ? ` · vence ${formatDate(e.invoice_due_date)}` : ''}
                            </p>
                          )}
                          {(e.counterparty_tax_id || e.counterparty_address) && (
                            <p className="text-muted-foreground">
                              {e.counterparty_tax_id ? `NIF/CIF: ${e.counterparty_tax_id}` : ''}
                              {e.counterparty_address
                                ? `${e.counterparty_tax_id ? ' · ' : ''}${e.counterparty_address}`
                                : ''}
                            </p>
                          )}
                          {(e.counterparty_bank_account || e.counterparty_bank_name) && (
                            <p className="text-muted-foreground">
                              Cuenta del emisor: {e.counterparty_bank_account ?? '—'}
                              {e.counterparty_bank_name ? ` (${e.counterparty_bank_name})` : ''} — confirmada por
                              humanos antes de pagar
                            </p>
                          )}
                          {(e.paid_at || e.paid_from_account || e.payment_reference) && (
                            <p className="text-muted-foreground">
                              Pago: {e.paid_at ? formatDate(e.paid_at) : 'sin fecha'}
                              {e.paid_from_account ? ` desde ${e.paid_from_account}` : ''}
                              {e.payment_reference ? ` · ref. ${e.payment_reference}` : ''}
                            </p>
                          )}
                        </div>
                        {e.invoice_url ? (
                          <InvoicePreview
                            path={extractStoragePath(e.invoice_url) ?? e.invoice_url}
                            title={`Factura ${e.concept}`}
                          />
                        ) : (
                          <div className="flex items-center gap-3" onClick={(ev) => ev.stopPropagation()}>
                            <p className="text-xs text-muted-foreground">Sin factura adjunta</p>
                            {canManage && (
                              <button
                                onClick={() => {
                                  setAttachTargetId(e.id)
                                  attachInputRef.current?.click()
                                }}
                                disabled={attachingId === e.id}
                                className="text-xs px-2 py-1 rounded-md border border-brand-500/30 bg-brand-500/10 text-brand-300 hover:bg-brand-500/20 disabled:opacity-50"
                              >
                                {attachingId === e.id ? 'Subiendo…' : 'Subir factura'}
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </Tabla>
        </>
      )}

      <Dialog open={showNew} onOpenChange={(o) => !o && resetNewModal()}>
        <DialogContent className="max-w-md w-full gap-3 p-5 max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-foreground font-semibold">Nuevo gasto</DialogTitle>
          </DialogHeader>
          {analyzing && (
            <p className="text-xs text-brand-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 animate-pulse" /> Analizando factura…
            </p>
          )}
          {aiExtracted && !analyzing && (
            <div className="text-xs text-foreground border border-border rounded-lg px-3 py-2 space-y-1">
              <p className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5" /> Leído de la factura: repásalo antes de crear
              </p>
              {typeof aiExtracted.confidence === 'number' && (
                <p className="text-muted-foreground">
                  Confianza: {Math.round(aiExtracted.confidence * (aiExtracted.confidence <= 1 ? 100 : 1))}%
                </p>
              )}
              {typeof aiExtracted.vat === 'number' && (
                <p className="text-muted-foreground">IVA detectado: {formatCurrency(aiExtracted.vat)}</p>
              )}
              {aiValidacion && aiValidacion.checks.some((c) => !c.ok) && (
                <ul className="space-y-0.5 text-red-300">
                  {aiValidacion.checks
                    .filter((c) => !c.ok)
                    .map((c, i) => (
                      <li key={i}>• {c.texto}</li>
                    ))}
                </ul>
              )}
            </div>
          )}
          <Campo nombre="Concepto">
            <input value={ne.concept} onChange={(e) => setNe({ ...ne, concept: e.target.value })} className={cls} />
          </Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo nombre="Categoría">
              <select
                value={ne.category}
                onChange={(e) => setNe({ ...ne, category: e.target.value as Expense['category'] })}
                className={cls}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo nombre="Subcategoría">
              <input
                value={ne.subcategory}
                onChange={(e) => setNe({ ...ne, subcategory: e.target.value })}
                className={cls}
              />
            </Campo>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Campo nombre="Importe (€)">
              <input
                type="number"
                step="0.01"
                min="0"
                value={ne.amount}
                onChange={(e) => setNe({ ...ne, amount: e.target.value })}
                className={cls}
              />
            </Campo>
            <Campo nombre="Fecha">
              <input
                type="date"
                value={ne.expense_date}
                onChange={(e) => setNe({ ...ne, expense_date: e.target.value })}
                className={cls}
              />
            </Campo>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Campo nombre="Cómo se paga">
              <select
                value={ne.payment_method}
                onChange={(e) => setNe({ ...ne, payment_method: e.target.value })}
                className={cls}
              >
                {PAYMENT_METHODS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo nombre="Estado">
              <select
                value={ne.status}
                onChange={(e) => setNe({ ...ne, status: e.target.value as Expense['status'] })}
                className={cls}
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Campo>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Campo nombre="Cuenta propia de pago (ej. BBVA …)">
              <input
                value={ne.paid_from_account}
                onChange={(e) => setNe({ ...ne, paid_from_account: e.target.value })}
                className={cls}
              />
            </Campo>
            <Campo nombre="Referencia del pago">
              <input
                value={ne.payment_reference}
                onChange={(e) => setNe({ ...ne, payment_reference: e.target.value })}
                className={cls}
              />
            </Campo>
          </div>
          <p className="text-2xs text-muted-foreground">
            La cuenta bancaria extraída de la factura es la del EMISOR: no demuestra el pago. La cuenta propia y la
            referencia los introduce el usuario al registrar el pago.
          </p>
          <div className="flex items-center gap-2">
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={ne.recurring}
                onChange={(e) => setNe({ ...ne, recurring: e.target.checked })}
                className="rounded border-border bg-muted"
              />
              Gasto recurrente
            </label>
            {ne.recurring && (
              <select
                value={ne.frequency}
                onChange={(e) => setNe({ ...ne, frequency: e.target.value as NonNullable<Expense['frequency']> })}
                className="flex-1 bg-muted border border-border rounded-lg p-2 text-sm text-foreground"
              >
                {FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            )}
          </div>
          <Campo nombre="Proveedor / contraparte">
            <input
              value={ne.counterparty}
              onChange={(e) => setNe({ ...ne, counterparty: e.target.value })}
              className={cls}
            />
          </Campo>
          <Campo nombre="Persona (opcional)">
            <select value={ne.person_id} onChange={(e) => setNe({ ...ne, person_id: e.target.value })} className={cls}>
              <option value="">Nadie en concreto</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          </Campo>
          <Campo nombre="Notas">
            <textarea
              value={ne.notes}
              onChange={(e) => setNe({ ...ne, notes: e.target.value })}
              rows={2}
              className={cls}
            />
          </Campo>
          <div className="flex justify-end gap-2 pt-1">
            <Button variant="ghost" onClick={resetNewModal}>
              Cancelar
            </Button>
            <Button onClick={() => void guardar(crearGasto)} disabled={guardando}>
              Crear
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {editing && (
        <Dialog open onOpenChange={(o) => !o && closeEdit()}>
          <DialogContent className="max-w-md w-full gap-3 p-5 max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-foreground font-semibold">Editar gasto</DialogTitle>
            </DialogHeader>
            <Campo nombre="Concepto">
              <input value={ee.concept} onChange={(e) => setEe({ ...ee, concept: e.target.value })} className={cls} />
            </Campo>
            <div className="grid grid-cols-2 gap-3">
              <Campo nombre="Categoría">
                <select
                  value={ee.category}
                  onChange={(e) => setEe({ ...ee, category: e.target.value as Expense['category'] })}
                  className={cls}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo nombre="Subcategoría">
                <input
                  value={ee.subcategory}
                  onChange={(e) => setEe({ ...ee, subcategory: e.target.value })}
                  className={cls}
                />
              </Campo>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Campo nombre="Importe (€)">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={ee.amount}
                  onChange={(e) => setEe({ ...ee, amount: e.target.value })}
                  className={cls}
                />
              </Campo>
              <Campo nombre="Fecha">
                <input
                  type="date"
                  value={ee.expense_date}
                  onChange={(e) => setEe({ ...ee, expense_date: e.target.value })}
                  className={cls}
                />
              </Campo>
            </div>
            <Campo nombre="Estado">
              <select
                value={ee.status}
                onChange={(e) => setEe({ ...ee, status: e.target.value as Expense['status'] })}
                className={cls}
              >
                {STATUS_OPTIONS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo nombre="Proveedor / contraparte">
              <input
                value={ee.counterparty}
                onChange={(e) => setEe({ ...ee, counterparty: e.target.value })}
                className={cls}
              />
            </Campo>
            <Campo nombre="Cuenta propia de pago">
              <input
                value={ee.paid_from_account}
                onChange={(e) => setEe({ ...ee, paid_from_account: e.target.value })}
                className={cls}
              />
            </Campo>
            <Campo nombre="Referencia del pago">
              <input
                value={ee.payment_reference}
                onChange={(e) => setEe({ ...ee, payment_reference: e.target.value })}
                className={cls}
              />
            </Campo>
            <Campo nombre="Notas">
              <textarea
                value={ee.notes}
                onChange={(e) => setEe({ ...ee, notes: e.target.value })}
                rows={2}
                className={cls}
              />
            </Campo>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={closeEdit}>
                Cancelar
              </Button>
              <Button onClick={() => void guardar(guardarCambios)} disabled={guardando}>
                Guardar
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

/** Rótulo siempre a la vista: con solo el texto de dentro, al escribir ya no se sabe qué campo es. */
function Campo({ nombre, children }: { nombre: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs text-muted-foreground">{nombre}</span>
      {children}
    </label>
  )
}

const cls =
  'w-full bg-muted border border-border rounded-lg p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-brand-500'
