'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Chips, Estado, FilaFicha, FilaVacia, Persona, Tabla, type Tono } from '@/components/cobros/tabla'
import { Aviso, BarraFila, Plegado, PrimerPaso } from '@/components/marketing/graficas'
import { formatDate, formatDateTime } from '@/lib/utils'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { toast } from 'sonner'
import type { SuggestionWithUser, SuggestionStatus, SuggestionType, SuggestionTeamStat } from '@/lib/types/database'
import { useTenant } from '@/lib/tenant-context'

const TIPOS: Record<SuggestionType, string> = { mejora: 'Mejora', error: 'Error', comentario: 'Comentario' }

const STATUS_META: Record<SuggestionStatus, { label: string; tono: Tono }> = {
  nueva: { label: 'Nueva', tono: 'ambar' },
  en_revision: { label: 'En revisión', tono: 'marca' },
  planificada: { label: 'Planificada', tono: 'marca' },
  en_progreso: { label: 'En progreso', tono: 'marca' },
  resuelta: { label: 'Resuelta', tono: 'verde' },
  descartada: { label: 'Descartada', tono: 'gris' },
}

const STATUS_ORDER: SuggestionStatus[] = [
  'nueva',
  'en_revision',
  'planificada',
  'en_progreso',
  'resuelta',
  'descartada',
]

export default function SugerenciasPage() {
  const tenant = useTenant()
  const [items, setItems] = useState<SuggestionWithUser[]>([])
  const [loading, setLoading] = useState(true)
  const [filterStatus, setFilterStatus] = useState<'all' | SuggestionStatus>('all')
  const [filterType, setFilterType] = useState<'all' | SuggestionType>('all')
  const [search, setSearch] = useState('')
  const [savingId, setSavingId] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const [abiertaId, setAbiertaId] = useState<string | null>(null)
  const [nota, setNota] = useState('')
  const [teamStats, setTeamStats] = useState<SuggestionTeamStat[]>([])

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/suggestions`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setItems((data.suggestions ?? []) as SuggestionWithUser[])
      setError(false)
    } catch {
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [tenant])

  // Ranking Kaizen: agregados de TODO el equipo, no solo lo que ve este usuario
  // en `items` (un rep normal solo recibe sus propias sugerencias de /suggestions).
  const loadTeamStats = useCallback(async () => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/suggestions/team-stats`)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setTeamStats((data.stats ?? []) as SuggestionTeamStat[])
    } catch (err) {
      console.error('[sugerencias] Error al cargar ranking Kaizen:', err)
    }
  }, [tenant])

  useEffect(() => {
    load()
    loadTeamStats()
  }, [load, loadTeamStats])

  const patch = async (id: string, body: Record<string, unknown>) => {
    setSavingId(id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/suggestions/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setItems((prev) => prev.map((s) => (s.id === id ? { ...s, ...data.suggestion } : s)))
      toast.success('Actualizado')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al guardar')
    } finally {
      setSavingId(null)
    }
  }

  const remove = async (id: string) => {
    if (!confirm('¿Eliminar esta sugerencia? No se puede deshacer.')) return
    setSavingId(id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/suggestions/${id}`, { method: 'DELETE' })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      setItems((prev) => prev.filter((s) => s.id !== id))
      toast.success('Eliminada')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Error al eliminar')
    } finally {
      setSavingId(null)
    }
  }

  const filtered = useMemo(() => {
    const q = normalizeText(search.trim())
    return items.filter(
      (s) =>
        (filterStatus === 'all' || s.status === filterStatus) &&
        (filterType === 'all' || s.type === filterType) &&
        (q === '' ||
          normalizeText(
            `${s.title} ${s.message} ${s.users?.full_name ?? ''} ${s.users?.email ?? ''} ${s.page_url ?? ''}`
          ).includes(q))
    )
  }, [items, filterStatus, filterType, search])

  const abierta = items.find((s) => s.id === abiertaId) ?? null
  const cambiada = abierta && nota !== (abierta.admin_notes ?? '')
  const maximo = Math.max(1, ...teamStats.map((t) => t.total))
  const opciones = [
    { key: 'all' as const, label: 'Todas', n: items.length },
    ...STATUS_ORDER.map((k) => ({
      key: k,
      label: STATUS_META[k].label,
      n: items.filter((s) => s.status === k).length,
    })).filter((o) => o.n > 0 || o.key === filterStatus),
  ]
  const abrir = (s: SuggestionWithUser) => {
    setAbiertaId(s.id)
    setNota(s.admin_notes ?? '')
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Sugerencias</h1>
        <p className="mt-1 text-sm text-muted-foreground">Lo que el equipo pide mejorar o arreglar en la app</p>
      </div>

      {error && (
        <div role="alert">
          <Aviso
            titulo="No se han podido cargar las sugerencias"
            accion={
              <Button variant="outline" onClick={() => void load()}>
                Reintentar
              </Button>
            }
          >
            {items.length ? 'Ves lo último que se cargó.' : 'Puede haber sugerencias aunque no salgan aquí.'}
          </Aviso>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-64" />
      ) : items.length === 0 ? (
        !error && (
          <PrimerPaso titulo="Todavía no hay sugerencias">
            Cualquiera puede enviar una desde «Sugerencias», arriba en la barra.
          </PrimerPaso>
        )
      ) : (
        <>
          <Chips etiqueta="Filtrar por estado" opciones={opciones} valor={filterStatus} onCambio={setFilterStatus} />
          <div className="flex flex-wrap gap-3">
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Buscar por título, texto o persona…"
              className="w-full sm:w-80"
            />
            <Select value={filterType} onValueChange={(v) => setFilterType(v as typeof filterType)}>
              <SelectTrigger className="w-full sm:w-44" aria-label="Tipo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos los tipos</SelectItem>
                {(Object.keys(TIPOS) as SuggestionType[]).map((t) => (
                  <SelectItem key={t} value={t}>
                    {TIPOS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Tabla columnas={['Sugerencia', 'Quién', 'Estado', '']} minimo="min-w-[720px]">
            {!filtered.length && <FilaVacia columnas={4}>Ninguna coincide con los filtros.</FilaVacia>}
            {filtered.map((s) => (
              <FilaFicha key={s.id} href={null} onAbrir={() => abrir(s)}>
                <td className="max-w-96 p-3">
                  <Persona href={null} onAbrir={() => abrir(s)} nombre={s.title} detalle={s.message} />
                </td>
                <td className="max-w-48 p-3">
                  <Persona
                    href={null}
                    nombre={<span className="font-normal">{s.users?.full_name || s.users?.email || 'Anónimo'}</span>}
                    detalle={formatDate(s.created_at)}
                  />
                </td>
                <td className="p-3">
                  <Estado tono={STATUS_META[s.status].tono}>{STATUS_META[s.status].label}</Estado>
                </td>
                <td className="p-3 text-right text-xs text-muted-foreground">{TIPOS[s.type]}</td>
              </FilaFicha>
            ))}
          </Tabla>
        </>
      )}

      {teamStats.length > 0 && (
        <Plegado titulo="Quién ayuda a mejorar" resumen="Ideas enviadas y hechas por persona">
          <ul className="space-y-3">
            {teamStats.map((t) => (
              <BarraFila
                key={t.user_id}
                etiqueta={t.full_name || t.email || 'Sin nombre'}
                pct={(t.total / maximo) * 100}
              >
                <span className="font-medium text-foreground">{t.total}</span> · {t.resolved_total}{' '}
                {t.resolved_total === 1 ? 'hecha' : 'hechas'}
              </BarraFila>
            ))}
          </ul>
        </Plegado>
      )}

      <Dialog open={!!abierta} onOpenChange={(o) => !o && setAbiertaId(null)}>
        <DialogContent className="max-h-[88vh] max-w-lg overflow-y-auto">
          {abierta && (
            <>
              <DialogHeader>
                <DialogTitle>{abierta.title}</DialogTitle>
              </DialogHeader>
              <p className="text-xs text-muted-foreground">
                {TIPOS[abierta.type]} de {abierta.users?.full_name || abierta.users?.email || 'alguien anónimo'},{' '}
                {formatDateTime(abierta.created_at)}
              </p>
              <p className="whitespace-pre-wrap text-sm">{abierta.message}</p>
              {abierta.page_url && (
                <p className="break-all text-xs text-muted-foreground">Enviada desde {abierta.page_url}</p>
              )}
              <div className="space-y-2">
                <Label>Estado</Label>
                <Select
                  value={abierta.status}
                  onValueChange={(v) => void patch(abierta.id, { status: v })}
                  disabled={savingId === abierta.id}
                >
                  <SelectTrigger aria-label="Estado">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {STATUS_ORDER.map((st) => (
                      <SelectItem key={st} value={st}>
                        {STATUS_META[st].label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="nota-interna">Nota interna</Label>
                <Textarea id="nota-interna" rows={3} value={nota} onChange={(e) => setNota(e.target.value)} />
              </div>
              <div className="flex justify-between gap-2">
                <Button
                  variant="ghost"
                  className="text-red-400"
                  onClick={() => void remove(abierta.id)}
                  disabled={savingId === abierta.id}
                >
                  Eliminar
                </Button>
                <Button
                  onClick={() => void patch(abierta.id, { admin_notes: nota })}
                  disabled={!cambiada || savingId === abierta.id}
                >
                  Guardar nota
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
