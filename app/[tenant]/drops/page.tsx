'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createClient } from '@/lib/supabase/client'
import { leerTodas } from '@/lib/supabase/paginate'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { formatCurrency, formatDate, formatPercent } from '@/lib/utils'
import { razon } from '@/lib/metrics/razon'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Chips, Estado, FilaFicha, FilaVacia, MenuFila, Persona, Tabla, type Tono } from '@/components/cobros/tabla'
import { Aviso, BarraFila, PrimerPaso, Tarjeta } from '@/components/marketing/graficas'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DEFAULT_PERIOD,
  downloadCSV,
  getPeriodRange,
  PERIOD_LABELS,
  PERIOD_PRESETS_STANDARD,
  type PeriodPreset,
} from '@/lib/filters/period'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { DateRangeCalendarPopover } from '@/components/ui/calendar-popover'

const REASONS = [
  { value: 'impago', label: 'Impago' },
  { value: 'no_ve_valor', label: 'No ve valor' },
  { value: 'cambio_circunstancias', label: 'Cambio de circunstancias' },
  { value: 'competencia', label: 'Competencia' },
  { value: 'mala_experiencia', label: 'Mala experiencia' },
  { value: 'otro', label: 'Otro' },
] as const

const TYPES = [
  { value: 'voluntaria', label: 'Voluntaria' },
  { value: 'impago', label: 'Impago' },
  { value: 'refund', label: 'Devolución' },
  { value: 'pausa', label: 'Pausa' },
] as const

const RESULTS = [
  { value: 'perdida', label: 'Perdida' },
  { value: 'recuperada', label: 'Recuperada' },
  { value: 'en_proceso', label: 'En proceso' },
  { value: 'pausada', label: 'Pausada' },
] as const

function reasonLabel(v: string | null) {
  return REASONS.find((r) => r.value === v)?.label || v || '—'
}
function typeLabel(v: string | null) {
  return TYPES.find((t) => t.value === v)?.label || v || '—'
}
const TONO_RESULTADO: Record<string, Tono> = {
  perdida: 'rojo',
  recuperada: 'verde',
  en_proceso: 'ambar',
  pausada: 'gris',
}
const resultLabel = (v: string) => RESULTS.find((r) => r.value === v)?.label ?? v

const NUEVA = {
  contact_id: '',
  reason: 'impago',
  type: 'voluntaria',
  request_date: '',
  retention_action: '',
  result: 'en_proceso',
  refund_amount: '',
  notes: '',
}

type Contact = { id: string; full_name: string }
type DropRow = {
  id: string
  sale_id: string | null
  contact_id: string
  request_date: string | null
  effective_date: string | null
  reason: string | null
  reason_detail: string | null
  type: string
  handled_by: string | null
  retention_action: string | null
  result: string
  refund_amount: number
  notes: string | null
  created_at: string
  contacts?: { full_name: string } | null
  handler?: { full_name: string } | null
}

export default function DropsPage() {
  const sesion = useSesion()
  const tenant = useTenant()
  const tenantId = useTenantId()
  const [items, setItems] = useState<DropRow[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [loading, setLoading] = useState(true)
  const [showNew, setShowNew] = useState(false)
  const [nd, setNd] = useState(NUEVA)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(false)
  const [resultado, setResultado] = useState<string>('all')

  // Periodo
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>(DEFAULT_PERIOD)
  const [customFrom, setCustomFrom] = useState<string>('')
  const [customTo, setCustomTo] = useState<string>('')
  const [q, setQ] = useState('')
  const loadSequence = useRef(0)

  const load = useCallback(async () => {
    const sequence = ++loadSequence.current
    setLoading(true)

    try {
      const supabase = createClient()
      // Solo quien ha comprado puede cancelar: así la lista es corta y no se corta por el medio.
      const [dRes, cRes] = await Promise.all([
        supabase
          .from('drops')
          .select('*, contacts(full_name), handler:handled_by(full_name)')
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false }),
        leerTodas(() =>
          supabase
            .from('sales')
            .select('contact_id, contacts(full_name)')
            .eq('tenant_id', tenantId)
            .order('sale_date', { ascending: false })
            .order('id')
        ),
      ])
      if (sequence !== loadSequence.current) return
      setError(!!(dRes.error || cRes.error))
      if (dRes.data) setItems(dRes.data as DropRow[])
      const alumnos = new Map<string, string>()
      for (const v of (cRes.data ?? []) as unknown as { contact_id: string; contacts: { full_name: string } | null }[])
        if (v.contact_id && v.contacts?.full_name) alumnos.set(v.contact_id, v.contacts.full_name)
      setContacts(
        [...alumnos]
          .map(([id, full_name]) => ({ id, full_name }))
          .sort((a, b) => a.full_name.localeCompare(b.full_name, 'es'))
      )
    } catch {
      if (sequence === loadSequence.current) setError(true)
    } finally {
      if (sequence === loadSequence.current) setLoading(false)
    }
  }, [tenantId])
  useEffect(() => {
    void load()
  }, [load])

  const periodRange = useMemo(
    () => getPeriodRange(periodPreset, customFrom, customTo),
    [periodPreset, customFrom, customTo]
  )

  const filteredItems = useMemo(() => {
    return items.filter((d) => {
      if (periodPreset !== 'all') {
        const dateSrc = d.request_date || d.created_at
        const relevant = dateSrc ? new Date(dateSrc) : null
        if (!relevant) return false
        if (periodRange.from && relevant < periodRange.from) return false
        if (periodRange.to && relevant > periodRange.to) return false
      }
      return true
    })
  }, [items, periodPreset, periodRange])

  const visibleItems = useMemo(() => {
    const nq = normalizeText(q.trim())
    const base = resultado === 'all' ? filteredItems : filteredItems.filter((d) => d.result === resultado)
    if (!nq) return base
    return base.filter(
      (d) =>
        normalizeText(d.contacts?.full_name || '').includes(nq) ||
        normalizeText(d.handler?.full_name || '').includes(nq) ||
        normalizeText(d.notes || '').includes(nq)
    )
  }, [filteredItems, q, resultado])

  const periodFileTag = useMemo(() => {
    if (periodPreset === 'all') return 'todas'
    if (periodPreset === 'custom') {
      return `${customFrom || 'inicio'}_a_${customTo || 'fin'}`
    }
    return periodPreset
  }, [periodPreset, customFrom, customTo])

  const handleExportCSV = () => {
    const headers = ['Cliente', 'Motivo', 'Tipo', 'Fecha solicitud', 'Resultado', 'Devolución']
    const rows = filteredItems.map((d) => [
      d.contacts?.full_name ?? '',
      reasonLabel(d.reason),
      typeLabel(d.type),
      d.request_date ? new Date(d.request_date).toLocaleDateString('es-ES') : '',
      resultLabel(d.result),
      d.refund_amount,
    ])
    downloadCSV(`cancelaciones_${periodFileTag}.csv`, headers, rows)
  }

  const kpis = useMemo(() => {
    // La tasa se mide sobre las solicitudes RESUELTAS (perdida o recuperada). Dividir entre todas contaba
    // como «no recuperada» a cada solicitud todavía en proceso o pausada, y con ninguna resuelta daba un
    // 0 % que se leía como «no recuperamos ninguna» cuando todavía no hay ninguna cerrada (F18, F22).
    const recuperadas = filteredItems.filter((d) => d.result === 'recuperada').length
    const perdidas = filteredItems.filter((d) => d.result === 'perdida').length
    const recoveryRate = razon(recuperadas, recuperadas + perdidas)
    const abiertas = filteredItems.filter((d) => d.result === 'en_proceso' || d.result === 'pausada').length

    const totalRefunds = filteredItems.reduce((sum, d) => sum + (d.refund_amount || 0), 0)

    const byReason: Record<string, number> = {}
    for (const d of filteredItems) {
      const key = d.reason || 'otro'
      byReason[key] = (byReason[key] || 0) + 1
    }

    return { recoveryRate, recuperadas, perdidas, abiertas, totalRefunds, byReason }
  }, [filteredItems])

  const updateResult = async (id: string, result: string) => {
    const previousResult = items.find((item) => item.id === id)?.result
    setItems((prev) => prev.map((d) => (d.id === id ? { ...d, result } : d)))
    const supabase = createClient()
    const { data, error } = await supabase
      .from('drops')
      .update({ result })
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .select('id')
    // Sin permiso la base de datos no da error: no cambia ninguna fila.
    if (error || !data?.length) {
      setItems((prev) => prev.map((d) => (d.id === id ? { ...d, result: previousResult ?? d.result } : d)))
      toast.error('No se ha podido cambiar el resultado')
    }
  }

  const create = async () => {
    if (!nd.contact_id) {
      toast.error('Selecciona un cliente')
      return
    }
    setGuardando(true)
    const supabase = createClient()
    const { error } = await supabase.from('drops').insert({
      tenant_id: tenantId,
      contact_id: nd.contact_id,
      reason: nd.reason,
      type: nd.type,
      request_date: nd.request_date || null,
      retention_action: nd.retention_action || null,
      result: nd.result,
      refund_amount: nd.refund_amount ? Number(nd.refund_amount) : 0,
      notes: nd.notes || null,
      created_by: sesion?.userId ?? null,
    })
    setGuardando(false)
    if (error) {
      toast.error('No se ha podido guardar', { description: error.message })
      return
    }
    toast.success('Cancelación registrada')
    setShowNew(false)
    setNd(NUEVA)
    load()
  }

  const abrirNueva = () => {
    setNd({ ...NUEVA, request_date: new Date().toLocaleDateString('sv-SE') })
    setShowNew(true)
  }
  const motivos = REASONS.map((r) => ({ ...r, n: kpis.byReason[r.value] ?? 0 }))
    .filter((r) => r.n > 0)
    .sort((a, b) => b.n - a.n)
  const total = filteredItems.length
  const opciones = [
    { key: 'all', label: 'Todas', n: total },
    ...RESULTS.map((r) => ({
      key: r.value as string,
      label: r.label as string,
      n: filteredItems.filter((d) => d.result === r.value).length,
    })).filter((o) => o.n > 0 || o.key === resultado),
  ]

  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Cancelaciones</h1>
          <p className="mt-1 text-sm text-muted-foreground">Quién pide la baja, por qué y a quién habéis recuperado</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Select value={periodPreset} onValueChange={(v) => setPeriodPreset(v as PeriodPreset)}>
            <SelectTrigger className="w-40" aria-label="Periodo">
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
              className="h-9"
            />
          )}
          <Button onClick={abrirNueva}>
            <Plus /> Nueva cancelación
          </Button>
          <MenuFila
            etiqueta="Más opciones"
            acciones={[total > 0 && { texto: 'Descargar en CSV', onClick: handleExportCSV }]}
          />
        </div>
      </div>

      {error && (
        <div role="alert">
          <Aviso
            titulo="No se han podido cargar las cancelaciones"
            accion={
              <Button variant="outline" onClick={() => void load()}>
                Reintentar
              </Button>
            }
          >
            {items.length ? 'Ves lo último que se cargó.' : 'Puede haberlas aunque no salgan aquí.'}
          </Aviso>
        </div>
      )}

      {loading && !items.length ? (
        <Skeleton className="h-64" />
      ) : total === 0 ? (
        !error && (
          <PrimerPaso titulo={items.length ? 'Ninguna cancelación en este periodo' : 'Todavía no hay cancelaciones'}>
            {items.length
              ? 'Cambia el periodo para ver las anteriores.'
              : 'Cuando alguien pida la baja, apúntalo aquí con el motivo: verás qué se repite.'}
          </PrimerPaso>
        )
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Tarjeta titulo="Por qué se van" nota={total === 1 ? '1 solicitud' : `${total} solicitudes`}>
              <ul className="mt-4 space-y-3">
                {motivos.map((m) => (
                  <BarraFila key={m.value} etiqueta={m.label} pct={(m.n / total) * 100}>
                    <span className="font-medium text-foreground">{m.n}</span> · {formatPercent((m.n / total) * 100, 0)}
                  </BarraFila>
                ))}
              </ul>
            </Tarjeta>
            <Tarjeta
              titulo="A cuántas habéis recuperado"
              nota={kpis.abiertas > 0 ? `${kpis.abiertas} sin cerrar` : 'Todas cerradas'}
            >
              <p className="mt-3 text-3xl font-bold tabular-nums text-foreground">
                {formatPercent(kpis.recoveryRate.valor, 0)}
              </p>
              <p className="text-xs text-muted-foreground">
                {kpis.recoveryRate.valor === null
                  ? 'Aún no hay ninguna cerrada'
                  : `${kpis.recuperadas} recuperadas y ${kpis.perdidas} perdidas`}
              </p>
              <p className="mt-4 border-t border-border/60 pt-3 text-sm text-muted-foreground">
                Dinero devuelto:{' '}
                <span className="font-medium tabular-nums text-foreground">{formatCurrency(kpis.totalRefunds)}</span>
              </p>
            </Tarjeta>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Chips etiqueta="Filtrar por resultado" opciones={opciones} valor={resultado} onCambio={setResultado} />
            <SearchBox value={q} onChange={setQ} placeholder="Buscar alumno…" className="w-full sm:w-64" />
          </div>
          <Tabla columnas={['Cliente', 'Motivo', 'Resultado', 'Devuelto', '']} minimo="min-w-[700px]">
            {!visibleItems.length && <FilaVacia columnas={5}>Ninguna coincide con los filtros.</FilaVacia>}
            {visibleItems.map((d) => {
              const ficha = `/${tenant}/crm/contactos/${d.contact_id}`
              return (
                <FilaFicha key={d.id} href={ficha}>
                  <td className="max-w-64 p-3">
                    <Persona
                      href={ficha}
                      nombre={d.contacts?.full_name || 'Sin nombre'}
                      detalle={formatDate(d.request_date ?? d.created_at)}
                    />
                  </td>
                  <td className="max-w-72 p-3">
                    {reasonLabel(d.reason)}
                    <span className="block truncate text-xs text-muted-foreground">{d.notes || typeLabel(d.type)}</span>
                  </td>
                  <td className="p-3">
                    <Estado tono={TONO_RESULTADO[d.result] ?? 'gris'}>{resultLabel(d.result)}</Estado>
                  </td>
                  <td className="p-3 tabular-nums">{d.refund_amount ? formatCurrency(d.refund_amount) : '—'}</td>
                  <td className="p-3">
                    <div className="flex justify-end">
                      <MenuFila
                        etiqueta={`Cambiar el resultado de ${d.contacts?.full_name ?? 'esta cancelación'}`}
                        acciones={RESULTS.filter((r) => r.value !== d.result).map((r) => ({
                          texto: `Pasar a «${r.label}»`,
                          onClick: () => void updateResult(d.id, r.value),
                        }))}
                      />
                    </div>
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
        </>
      )}

      <Dialog open={showNew} onOpenChange={(o) => !guardando && setShowNew(o)}>
        <DialogContent className="max-h-[88vh] w-full max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nueva cancelación</DialogTitle>
          </DialogHeader>
          <Campo etiqueta="Cliente">
            <Elegir
              etiqueta="Cliente"
              valor={nd.contact_id}
              onCambio={(v) => setNd({ ...nd, contact_id: v })}
              opciones={contacts.map((c) => ({ value: c.id, label: c.full_name }))}
            />
          </Campo>
          <div className="grid grid-cols-2 gap-3">
            <Campo etiqueta="Motivo">
              <Elegir
                etiqueta="Motivo"
                valor={nd.reason}
                onCambio={(v) => setNd({ ...nd, reason: v })}
                opciones={REASONS}
              />
            </Campo>
            <Campo etiqueta="Tipo">
              <Elegir etiqueta="Tipo" valor={nd.type} onCambio={(v) => setNd({ ...nd, type: v })} opciones={TYPES} />
            </Campo>
            <Campo etiqueta="Cuándo lo pidió" id="baja-fecha">
              <Input
                id="baja-fecha"
                type="date"
                value={nd.request_date}
                onChange={(e) => setNd({ ...nd, request_date: e.target.value })}
              />
            </Campo>
            <Campo etiqueta="Cómo está">
              <Elegir
                etiqueta="Cómo está"
                valor={nd.result}
                onCambio={(v) => setNd({ ...nd, result: v })}
                opciones={RESULTS}
              />
            </Campo>
          </div>
          <Campo etiqueta="Qué habéis hecho para que se quede (opcional)" id="baja-accion">
            <Input
              id="baja-accion"
              value={nd.retention_action}
              onChange={(e) => setNd({ ...nd, retention_action: e.target.value })}
            />
          </Campo>
          <Campo etiqueta="Dinero devuelto, en euros (opcional)" id="baja-importe">
            <Input
              id="baja-importe"
              type="number"
              min={0}
              step="0.01"
              value={nd.refund_amount}
              onChange={(e) => setNd({ ...nd, refund_amount: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">Aquí solo se apunta: no devuelve el dinero.</p>
          </Campo>
          <Campo etiqueta="Notas (opcional)" id="baja-notas">
            <Textarea
              id="baja-notas"
              rows={2}
              value={nd.notes}
              onChange={(e) => setNd({ ...nd, notes: e.target.value })}
            />
          </Campo>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowNew(false)} disabled={guardando}>
              Cancelar
            </Button>
            <Button onClick={() => void create()} disabled={guardando}>
              Guardar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Campo({ etiqueta, id, children }: { etiqueta: string; id?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      {children}
    </div>
  )
}

function Elegir({
  etiqueta,
  valor,
  onCambio,
  opciones,
}: {
  etiqueta: string
  valor: string
  onCambio: (v: string) => void
  opciones: readonly { value: string; label: string }[]
}) {
  return (
    <Select value={valor} onValueChange={onCambio}>
      <SelectTrigger aria-label={etiqueta}>
        <SelectValue placeholder="Elige" />
      </SelectTrigger>
      <SelectContent>
        {opciones.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
