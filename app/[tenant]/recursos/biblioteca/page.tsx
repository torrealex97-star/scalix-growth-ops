'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Drama, FileText, Loader2, PlayCircle, Plus, Video, X } from 'lucide-react'
import { Estado, FilaFicha, FilaVacia, MenuFila, Persona, Tabla } from '@/components/cobros/tabla'
import { Aviso, PrimerPaso } from '@/components/marketing/graficas'
import { formatDateTime, formatNumber } from '@/lib/utils'
import { isLeadership, type AppRole } from '@/lib/auth/permissions'
import { createClient } from '@/lib/supabase/client'
import { activeUserNamesQuery } from '@/lib/users'
import type { Roleplay } from '@/lib/types/database'
import { toast } from 'sonner'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { BibliotecaSops } from '@/components/formacion/BibliotecaSops'

type Call = {
  id: string
  appointment_datetime: string
  recording_url: string | null
  transcript_drive_url: string | null
  ai_summary: string | null
  ai_call_score: number | null
  status: string
  library_shared: boolean
  contacts: { full_name: string | null } | null
  closer: { id: string; full_name: string | null } | null
}

const STATUS_LABELS: Record<string, string> = {
  show: 'Se presentó',
  completed: 'Completada',
  confirmed: 'Confirmada',
  scheduled: 'Programada',
  no_show: 'No se presentó',
  rescheduled: 'Reagendada',
  cancelled: 'Cancelada',
  cancelled_admin: 'Cancelada',
  cancelled_lead: 'Cancelada',
}

type TeamUser = { id: string; full_name: string }

const abrir = (url: string | null) => (url ? () => void window.open(url, '_blank', 'noopener,noreferrer') : undefined)

/** Nota de 0 a 10. Sin nota no es un cero: es que nadie la ha puntuado. */
function NotaIA({ valor }: { valor: number | null }) {
  if (valor == null) return <span className="text-muted-foreground">Sin nota</span>
  return (
    <span className="flex items-center gap-2">
      <span className="h-1.5 w-12 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
        <span className="block h-full rounded-full bg-brand-500" style={{ width: `${Math.min(10, valor) * 10}%` }} />
      </span>
      <span className="font-medium">{formatNumber(valor, { maximumFractionDigits: 1 })}</span>
    </span>
  )
}

export default function BibliotecaPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const [role, setRole] = useState<AppRole | ''>('')
  const [calls, setCalls] = useState<Call[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [closerFilter, setCloserFilter] = useState('all')
  const [minScore, setMinScore] = useState('all')
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'calls' | 'roleplays' | 'sops'>('calls')

  // Roleplays de entrenamiento
  const [roleplays, setRoleplays] = useState<Roleplay[]>([])
  const [teamUsers, setTeamUsers] = useState<TeamUser[]>([])
  const [showNewRp, setShowNewRp] = useState(false)
  const [savingRp, setSavingRp] = useState(false)
  const [rp, setRp] = useState({
    title: '',
    participant_id: '',
    participant_name: '',
    recording_url: '',
    transcript_url: '',
    score: '',
    notes: '',
  })

  const leadership = isLeadership(role as AppRole)

  const load = useCallback(async () => {
    // Vía endpoint server-side (service role): la RLS acota a cada rep sus propias agendas, pero la
    // biblioteca muestra las llamadas COMPARTIDAS de todo el equipo para entrenamiento cruzado.
    try {
      const res = await fetch(`/api/${tenant}/evergreen/biblioteca`)
      const data = await res.json()
      if (!res.ok) throw new Error(data?.error || 'Error')
      setRole((data.leadership ? 'admin' : 'closer') as AppRole)
      setCalls((data.calls as Call[]) ?? [])
      setError(false)
    } catch {
      setError(true)
    }
    setLoading(false)
  }, [tenant])
  useEffect(() => {
    load()
  }, [load])

  const loadRoleplays = useCallback(async () => {
    const sb = createClient()
    const [{ data: rps }, { data: us }] = await Promise.all([
      sb.from('roleplays').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }),
      activeUserNamesQuery(sb, tenantId),
    ])
    setRoleplays((rps as Roleplay[]) ?? [])
    setTeamUsers((us as TeamUser[]) ?? [])
  }, [tenantId])
  useEffect(() => {
    loadRoleplays()
  }, [loadRoleplays])

  const saveRoleplay = async () => {
    if (!rp.title.trim()) {
      toast.error('Ponle un título al roleplay')
      return
    }
    setSavingRp(true)
    const sb = createClient()
    const { error } = await sb.from('roleplays').insert({
      title: rp.title.trim(),
      participant_id: rp.participant_id || null,
      participant_name: rp.participant_name.trim() || null,
      recording_url: rp.recording_url.trim() || null,
      transcript_url: rp.transcript_url.trim() || null,
      score: rp.score ? Number(rp.score) : null,
      notes: rp.notes.trim() || null,
      shared: true,
      created_by: sesion?.userId ?? null,
      tenant_id: tenantId,
    })
    setSavingRp(false)
    if (error) {
      toast.error('No se pudo guardar', { description: error.message })
      return
    }
    toast.success('Roleplay añadido')
    setShowNewRp(false)
    setRp({
      title: '',
      participant_id: '',
      participant_name: '',
      recording_url: '',
      transcript_url: '',
      score: '',
      notes: '',
    })
    loadRoleplays()
  }

  const removeRoleplay = async (id: string) => {
    if (!confirm('¿Eliminar este roleplay?')) return
    const sb = createClient()
    const { data, error } = await sb.from('roleplays').delete().eq('id', id).eq('tenant_id', tenantId).select('id')
    if (error || !data?.length) {
      toast.error('No se ha podido eliminar', { description: error?.message })
      return
    }
    setRoleplays((prev) => prev.filter((r) => r.id !== id))
    toast.success('Roleplay eliminado')
  }

  const participantLabel = (r: Roleplay) =>
    r.participant_name || teamUsers.find((u) => u.id === r.participant_id)?.full_name || '—'

  const closers = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of calls) if (c.closer?.id) map.set(c.closer.id, c.closer.full_name || '—')
    return Array.from(map, ([id, name]) => ({ id, name }))
  }, [calls])

  const filtered = useMemo(() => {
    const term = normalizeText(search.trim())
    const min = minScore === 'all' ? 0 : Number(minScore)
    return calls.filter((c) => {
      if (closerFilter !== 'all' && c.closer?.id !== closerFilter) return false
      if (min > 0 && (c.ai_call_score ?? 0) < min) return false
      if (term) {
        const hay = normalizeText(`${c.contacts?.full_name ?? ''} ${c.closer?.full_name ?? ''}`)
        if (!hay.includes(term)) return false
      }
      return true
    })
  }, [calls, closerFilter, minScore, search])

  const toggleShared = async (c: Call) => {
    const res = await fetch(`/api/${tenant}/evergreen/appointments/update`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ appointmentId: c.id, patch: { library_shared: !c.library_shared } }),
    })
    if (!res.ok) {
      toast.error('No se pudo actualizar')
      return
    }
    setCalls((prev) => prev.map((x) => (x.id === c.id ? { ...x, library_shared: !x.library_shared } : x)))
    toast.success(c.library_shared ? 'Llamada oculta del equipo' : 'Llamada compartida con el equipo')
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Biblioteca de llamadas</h1>
        <p className="mt-1 text-sm text-muted-foreground">Aprende de las mejores llamadas del equipo</p>
      </div>

      {/* Tabs: Llamadas / Roleplays / SOPs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-border">
        <button
          onClick={() => setTab('calls')}
          className={`px-4 max-sm:px-2.5 py-2 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${tab === 'calls' ? 'border-brand-500 text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
        >
          <Video className="w-4 h-4" /> Llamadas
        </button>
        <button
          onClick={() => setTab('roleplays')}
          className={`px-4 max-sm:px-2.5 py-2 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${tab === 'roleplays' ? 'border-brand-500 text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
        >
          <Drama className="w-4 h-4" /> Roleplays{' '}
          <span className="text-xs text-muted-foreground">{roleplays.length}</span>
        </button>
        <button
          onClick={() => setTab('sops')}
          className={`px-4 max-sm:px-2.5 py-2 text-sm font-medium border-b-2 -mb-px flex items-center gap-2 ${tab === 'sops' ? 'border-brand-500 text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
        >
          <FileText className="w-4 h-4" /> SOPs
        </button>
      </div>

      {tab === 'sops' && <BibliotecaSops />}

      {tab === 'calls' && (
        <>
          {/* Filtros */}
          <div className="flex flex-wrap items-center gap-3">
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Buscar por cliente o closer…"
              className="flex-1 min-w-[200px]"
            />
            <Select value={closerFilter} onValueChange={setCloserFilter}>
              <SelectTrigger className="w-44 bg-card border-border">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">Todos los closers</SelectItem>
                {closers.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={minScore} onValueChange={setMinScore}>
              <SelectTrigger className="w-40 bg-card border-border">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="bg-card border-border">
                <SelectItem value="all">Cualquier nota</SelectItem>
                <SelectItem value="7">Nota ≥ 7</SelectItem>
                <SelectItem value="8">Nota ≥ 8</SelectItem>
                <SelectItem value="9">Nota ≥ 9</SelectItem>
              </SelectContent>
            </Select>
            {(search.trim() || closerFilter !== 'all' || minScore !== 'all') && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch('')
                  setCloserFilter('all')
                  setMinScore('all')
                }}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4 mr-1" /> Limpiar filtros
              </Button>
            )}
          </div>

          {error && (
            <div role="alert">
              <Aviso
                titulo="No se han podido cargar las llamadas"
                accion={
                  <Button variant="outline" onClick={() => void load()}>
                    Reintentar
                  </Button>
                }
              >
                {calls.length ? 'Ves lo último que se cargó.' : 'Puede haber llamadas aunque no salgan aquí.'}
              </Aviso>
            </div>
          )}

          {loading ? (
            <Skeleton className="h-48" />
          ) : calls.length === 0 ? (
            !error && (
              <PrimerPaso titulo="Aún no hay llamadas grabadas">
                Cuando una llamada tenga su grabación, aparecerá aquí con su nota y su resumen.
              </PrimerPaso>
            )
          ) : (
            <Tabla columnas={['Llamada', 'Closer', 'Nota', 'Resumen', '']} minimo="min-w-[860px]">
              {!filtered.length && <FilaVacia columnas={5}>Ninguna llamada coincide con los filtros.</FilaVacia>}
              {filtered.map((c) => (
                <FilaFicha key={c.id} href={null} onAbrir={abrir(c.recording_url)}>
                  <td className="max-w-60 p-3">
                    <Persona
                      href={null}
                      onAbrir={abrir(c.recording_url)}
                      nombre={c.contacts?.full_name || 'Sin nombre'}
                      detalle={formatDateTime(c.appointment_datetime)}
                    />
                  </td>
                  <td className="p-3">
                    <span className="block">{c.closer?.full_name || '—'}</span>
                    <span className="text-xs text-muted-foreground">{STATUS_LABELS[c.status] ?? c.status}</span>
                  </td>
                  <td className="whitespace-nowrap p-3 tabular-nums">
                    <NotaIA valor={c.ai_call_score} />
                  </td>
                  <td className="max-w-80 p-3">
                    <p className="line-clamp-2 text-xs text-muted-foreground" title={c.ai_summary ?? undefined}>
                      {c.ai_summary ?? 'Sin analizar'}
                    </p>
                  </td>
                  <td className="p-3">
                    <div className="flex items-center justify-end gap-2">
                      {!c.library_shared && <Estado tono="gris">Solo dirección</Estado>}
                      {c.recording_url && (
                        <Button asChild size="sm" variant="outline">
                          <a href={c.recording_url} target="_blank" rel="noopener noreferrer">
                            <PlayCircle /> Ver
                          </a>
                        </Button>
                      )}
                      <MenuFila
                        etiqueta={`Acciones de la llamada de ${c.contacts?.full_name || 'contacto'}`}
                        acciones={[
                          !!c.transcript_drive_url && {
                            texto: 'Leer la transcripción',
                            onClick: () => window.open(c.transcript_drive_url!, '_blank', 'noopener,noreferrer'),
                          },
                          leadership && {
                            texto: c.library_shared ? 'Ocultar al equipo' : 'Compartir con el equipo',
                            onClick: () => void toggleShared(c),
                          },
                        ]}
                      />
                    </div>
                  </td>
                </FilaFicha>
              ))}
            </Tabla>
          )}
        </>
      )}

      {tab === 'roleplays' && (
        <>
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Entrenamientos del equipo</p>
            {leadership && (
              <Button size="sm" onClick={() => setShowNewRp(true)}>
                <Plus className="w-4 h-4 mr-1.5" /> Añadir roleplay
              </Button>
            )}
          </div>

          {roleplays.length === 0 ? (
            <PrimerPaso titulo="Aún no hay roleplays">
              Guarda aquí los entrenamientos del equipo, con su grabación y su nota.
            </PrimerPaso>
          ) : (
            <Tabla columnas={['Roleplay', 'Quién', 'Nota', 'Qué se practicó', '']} minimo="min-w-[760px]">
              {roleplays.map((r) => (
                <FilaFicha key={r.id} href={null} onAbrir={abrir(r.recording_url)}>
                  <td className="max-w-64 p-3">
                    <Persona
                      href={null}
                      onAbrir={abrir(r.recording_url)}
                      nombre={r.title}
                      detalle={formatDateTime(r.created_at)}
                    />
                  </td>
                  <td className="p-3">{participantLabel(r)}</td>
                  <td className="whitespace-nowrap p-3 tabular-nums">
                    <NotaIA valor={r.score} />
                  </td>
                  <td className="max-w-80 p-3">
                    <p className="line-clamp-2 text-xs text-muted-foreground" title={r.notes ?? undefined}>
                      {r.notes || '—'}
                    </p>
                  </td>
                  <td className="p-3">
                    <div className="flex items-center justify-end gap-2">
                      {r.recording_url && (
                        <Button asChild size="sm" variant="outline">
                          <a href={r.recording_url} target="_blank" rel="noopener noreferrer">
                            <PlayCircle /> Ver
                          </a>
                        </Button>
                      )}
                      <MenuFila
                        etiqueta={`Acciones de ${r.title}`}
                        acciones={[
                          !!r.transcript_url && {
                            texto: 'Leer la transcripción',
                            onClick: () => window.open(r.transcript_url!, '_blank', 'noopener,noreferrer'),
                          },
                          leadership && {
                            texto: 'Eliminar',
                            peligro: true,
                            onClick: () => void removeRoleplay(r.id),
                          },
                        ]}
                      />
                    </div>
                  </td>
                </FilaFicha>
              ))}
            </Tabla>
          )}

          {showNewRp && (
            <Dialog open={showNewRp} onOpenChange={(open) => !savingRp && setShowNewRp(open)}>
              <DialogContent className="w-full max-w-lg gap-3">
                <DialogHeader>
                  <DialogTitle className="flex items-center gap-2">Nuevo roleplay</DialogTitle>
                </DialogHeader>
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">Título</label>
                  <Input
                    value={rp.title}
                    onChange={(e) => setRp({ ...rp, title: e.target.value })}
                    className="bg-muted border-border"
                    placeholder="Roleplay objeciones — Jaime"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Participante</label>
                    <Select
                      value={rp.participant_id || '__none'}
                      onValueChange={(v) => setRp({ ...rp, participant_id: v === '__none' ? '' : v })}
                    >
                      <SelectTrigger className="bg-muted border-border">
                        <SelectValue placeholder="Del equipo…" />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        <SelectItem value="__none">— libre —</SelectItem>
                        {teamUsers.map((u) => (
                          <SelectItem key={u.id} value={u.id}>
                            {u.full_name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">Nota (0-10)</label>
                    <Input
                      type="number"
                      min="0"
                      max="10"
                      step="0.5"
                      value={rp.score}
                      onChange={(e) => setRp({ ...rp, score: e.target.value })}
                      className="bg-muted border-border"
                    />
                  </div>
                </div>
                {!rp.participant_id && (
                  <div className="space-y-1">
                    <label className="text-xs text-muted-foreground">
                      Nombre del participante (si no es del equipo)
                    </label>
                    <Input
                      value={rp.participant_name}
                      onChange={(e) => setRp({ ...rp, participant_name: e.target.value })}
                      className="bg-muted border-border"
                    />
                  </div>
                )}
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">Enlace de la grabación</label>
                  <Input
                    value={rp.recording_url}
                    onChange={(e) => setRp({ ...rp, recording_url: e.target.value })}
                    className="bg-muted border-border"
                    placeholder="https://…"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">Enlace de la transcripción (opcional)</label>
                  <Input
                    value={rp.transcript_url}
                    onChange={(e) => setRp({ ...rp, transcript_url: e.target.value })}
                    className="bg-muted border-border"
                    placeholder="https://…"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-muted-foreground">Notas</label>
                  <textarea
                    value={rp.notes}
                    onChange={(e) => setRp({ ...rp, notes: e.target.value })}
                    rows={3}
                    className="w-full bg-muted border border-border rounded-lg p-2.5 text-sm text-foreground"
                    placeholder="Qué se practicó, feedback…"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-1">
                  <button onClick={() => setShowNewRp(false)} className="px-3 py-2 text-sm text-muted-foreground">
                    Cancelar
                  </button>
                  <button
                    onClick={saveRoleplay}
                    disabled={savingRp}
                    className="flex items-center gap-2 px-3 py-2 text-sm bg-primary text-primary-foreground rounded-lg disabled:opacity-50"
                  >
                    {savingRp ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" /> Guardando…
                      </>
                    ) : (
                      'Guardar'
                    )}
                  </button>
                </div>
              </DialogContent>
            </Dialog>
          )}
        </>
      )}
    </div>
  )
}
