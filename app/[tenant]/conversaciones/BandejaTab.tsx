'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  MessageSquare,
  Bot,
  CheckCircle2,
  Clock,
  Inbox,
  Loader2,
  Pin,
  PinOff,
  Play,
  Send,
  Settings2,
  StickyNote,
  Undo2,
} from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { useParamUrl } from '@/lib/hooks/useParamUrl'
import { useSesion, useTenantId, useTenant } from '@/lib/tenant-context'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { EmptyState } from '@/components/ui/empty-state'
import { ESTADOS, ETIQUETA_ESTADO, esEstado, type Estado } from '@/lib/conversaciones/estados'
import { estadoVentana } from '@/lib/conversaciones/ventana'
import { ROLES_GESTION, ROLES_IA } from '@/lib/conversaciones/acciones'
import { MAX_NOTA, type TokenNota } from '@/lib/conversaciones/notas'
import HiloReplay from './HiloReplay'
import type { EventoReplay, MensajeReplay } from '@/lib/conversaciones/replay'
import { formatDateTime } from '@/lib/utils'
import { rellenarRespuesta, type RespuestaRapida } from '@/lib/conversaciones/respuestas-rapidas'
import { AgendaDelChat } from '@/components/conversaciones/AgendaDelChat'
import ImportarDm from '@/components/conversaciones/agente/ImportarDm'
import { canalLegible } from '@/lib/conversaciones/canales'

type Fila = {
  id: string
  channel: string
  status: string
  ai_mode: string
  labels: string[]
  last_inbound_at: string | null
  last_message_at: string | null
  unread_count: number
  contact_id: string | null
  assignee_id: string | null
  contacts: Contacto | Contacto[] | null
}
type Contacto = { full_name: string | null; instagram: string | null }
type Mensaje = { id: string; direction: string; author: string; body: string; sent_at: string }
type Borrador = { id: string; texto: string }
type Evento = { id: string; kind: string; data: Record<string, unknown> | null; created_at: string }
type Nota = { id: string; texto: string; fijada: boolean; creadoEn: string; autor: string; tokens?: TokenNota[] }
type Miembro = { id: string; nombre: string }
type Reparto = {
  sinAsignar: number
  lidera: boolean
  equipo: (Miembro & { rol: string; puedeTodas: boolean })[]
}
const DE = ['todas', 'mias', 'libres'] as const
type De = (typeof DE)[number]
const ETIQUETA_DE: Record<De, string> = { todas: 'De todo el equipo', mias: 'Las mías', libres: 'Sin asignar' }

const contactoDe = (c: Fila['contacts']) => (Array.isArray(c) ? c[0] : c)
const usuarioDe = (c: Fila['contacts']) => {
  const u = contactoDe(c)?.instagram?.trim().replace(/^@/, '')
  return u ? `@${u}` : null
}
const nombreDe = (c: Fila['contacts']) => contactoDe(c)?.full_name?.trim() || usuarioDe(c) || 'Sin nombre'
const TODOS = 'todas'
const NADIE = 'nadie'
const AUTOR: Record<string, string> = { lead: 'Lead', humano: 'Equipo', ia: 'IA', sistema: 'Sistema' }

// Filtro por plataforma. Instagram y TikTok se filtran en la consulta (no sobre los 100 cargados): así
// elegir una plataforma enseña SUS últimas conversaciones aunque haya otros canales más recientes.
const PLATAFORMAS = ['todos', 'instagram', 'tiktok', 'otros'] as const
type Plataforma = (typeof PLATAFORMAS)[number]
const ETIQUETA_PLATAFORMA: Record<Plataforma, string> = {
  todos: 'Todas',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  otros: 'Otros canales',
}

export default function BandejaTab() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const [estado, setEstado] = useParamUrl<string>('estado', TODOS)
  const [plataforma, setPlataforma] = useParamUrl<Plataforma>('canal', 'todos', PLATAFORMAS)
  const [de, setDe] = useParamUrl<De>('de', 'todas', DE)
  const [reparto, setReparto] = useState<Reparto | null>(null)
  const [lista, setLista] = useState<Fila[] | null>(null)
  const [errorLista, setErrorLista] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [mensajes, setMensajes] = useState<Mensaje[] | null>(null)
  const [errorHilo, setErrorHilo] = useState(false)
  const [trabajando, setTrabajando] = useState(false)
  const [borradores, setBorradores] = useState<Borrador[]>([])
  const [eventoTrazas, setEventoTrazas] = useState<Evento[] | null>(null)
  const [notas, setNotas] = useState<Nota[] | null>(null)
  const [equipo, setEquipo] = useState<Miembro[]>([])
  const [textoNota, setTextoNota] = useState('')
  const [filtroMencion, setFiltroMencion] = useState<string | null>(null)
  const [replayAbierto, setReplayAbierto] = useState(false)
  const [edicion, setEdicion] = useState<Record<string, string>>({})
  const [respuesta, setRespuesta] = useState('')
  const [rapidas, setRapidas] = useState<RespuestaRapida[]>([])
  const [puedeEditarRapidas, setPuedeEditarRapidas] = useState(false)
  const [tituloNueva, setTituloNueva] = useState('')
  const [etiquetaNueva, setEtiquetaNueva] = useState('')
  // Turno de la última lectura de la lista: si dos filtros se pulsan seguidos, la respuesta vieja
  // (que puede llegar después) no pisa la de la selección actual.
  const peticionLista = useRef(0)

  const puedeIA = !!sesion && (sesion.isSuperAdmin || (ROLES_IA as readonly string[]).includes(sesion.rol ?? ''))
  const miId = sesion?.userId ?? null
  // Las notas son internas del equipo de gestión (el MISMO set que puede actuar en la conversación).
  const puedeNota = !!sesion && (sesion.isSuperAdmin || (ROLES_GESTION as readonly string[]).includes(sesion.rol ?? ''))

  useEffect(() => {
    const ctrl = new AbortController()
    fetch(`/api/${tenant}/evergreen/conversaciones/respuestas-rapidas`, { signal: ctrl.signal })
      .then(async (r) => {
        const b = await r.json().catch(() => ({}))
        if (!r.ok) throw new Error(b?.error || 'No se pudieron cargar las respuestas rápidas')
        setRapidas(Array.isArray(b.respuestas) ? b.respuestas : [])
        setPuedeEditarRapidas(b.puedeEditar === true)
      })
      .catch((e) => {
        if (ctrl.signal.aborted) return
        toast.error('No se pudieron cargar las respuestas rápidas', {
          description: e instanceof Error ? e.message : undefined,
        })
      })
    return () => ctrl.abort()
  }, [tenant])

  const cargarReparto = useCallback(
    async (signal?: AbortSignal) => {
      const r = await fetch(`/api/${tenant}/evergreen/conversaciones/asignar`, { signal }).catch(() => null)
      if (signal?.aborted) return
      setReparto(r?.ok ? ((await r.json()) as Reparto) : null)
    },
    [tenant]
  )
  useEffect(() => {
    if (!puedeNota) return
    const ctrl = new AbortController()
    void cargarReparto(ctrl.signal)
    return () => ctrl.abort()
  }, [cargarReparto, puedeNota])

  async function asignarLibres(m: Miembro) {
    if (!reparto) return
    const quien = m.id === miId ? 'a ti' : `a ${m.nombre}`
    if (!window.confirm(`Se asignarán ${quien} las ${reparto.sinAsignar} conversaciones que no lleva nadie.`)) return
    setTrabajando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/asignar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuarioId: m.id }),
      })
      const b = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(b.error ?? 'No se pudieron asignar')
      toast.success(`${b.asignadas} asignadas ${quien}`)
      await Promise.all([cargarLista(), cargarReparto()])
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudieron asignar')
    } finally {
      setTrabajando(false)
    }
  }

  async function guardarRapidas(nuevas: RespuestaRapida[], ok: string) {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/respuestas-rapidas`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ respuestas: nuevas }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'No se pudo guardar')
      setRapidas(body.respuestas ?? nuevas)
      toast.success(ok)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    }
  }

  const cargarLista = useCallback(async () => {
    const turno = ++peticionLista.current
    const sb = createClient()
    let q = sb
      .from('conversations')
      .select(
        'id,channel,status,ai_mode,labels,last_inbound_at,last_message_at,unread_count,contact_id,assignee_id,contacts(full_name,instagram)'
      )
      .eq('tenant_id', tenantId)
      .order('last_message_at', { ascending: false, nullsFirst: false })
      .limit(100)
    if (estado !== TODOS && esEstado(estado)) q = q.eq('status', estado)
    if (plataforma === 'instagram' || plataforma === 'tiktok') q = q.eq('channel', plataforma)
    else if (plataforma === 'otros') q = q.neq('channel', 'instagram').neq('channel', 'tiktok')
    if (de === 'mias' && miId) q = q.eq('assignee_id', miId)
    else if (de === 'libres') q = q.is('assignee_id', null)
    const { data, error } = await q
    if (turno !== peticionLista.current) return
    if (error) {
      setErrorLista(true)
      return
    }
    setErrorLista(false)
    const filas = (data ?? []) as unknown as Fila[]
    setLista(filas)
    // Con quién habla la setter antes de que haya cita: la base de datos no le deja leer ese contacto entero.
    const sinContacto = filas.filter((f) => f.contact_id && !contactoDe(f.contacts)).map((f) => f.id)
    if (sinContacto.length === 0) return
    const r = await fetch(`/api/${tenant}/evergreen/conversaciones/contactos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ conversaciones: sinContacto }),
    }).catch(() => null)
    const nombres = r?.ok ? ((await r.json()) as { contactos: Record<string, Contacto> }).contactos : null
    if (turno !== peticionLista.current || !nombres) return
    setLista((prev) => prev?.map((f) => (nombres[f.id] ? { ...f, contacts: nombres[f.id] } : f)) ?? prev)
  }, [tenant, tenantId, estado, plataforma, de, miId])

  useEffect(() => {
    setLista(null)
    void cargarLista()
  }, [cargarLista])

  // Los eventos de bitácora alimentan TRES vistas (borradores del agente, replay y trazas tras emitir
  // una nota), así que se cargan UNA vez por conversación y cada accion sobre notas/hilo los refresca sin
  // repetir consultas en el componente.
  const cargarEventos = useCallback(
    async (id: string) => {
      const sb = createClient()
      const { data, error } = await sb
        .from('conversation_events')
        .select('id,kind,data,created_at')
        .eq('tenant_id', tenantId)
        .eq('conversation_id', id)
        .order('created_at', { ascending: false })
        .limit(300)
      if (error) {
        setErrorHilo(true)
        return []
      }
      const evs = (data ?? []) as Evento[]
      setEventoTrazas(evs)
      setBorradores(
        evs
          .filter((e) => e.kind === 'borrador')
          .filter(
            (e) => (e.data as { texto?: string; estado?: string } | null)?.estado === 'pendiente' && !!e.data?.texto
          )
          .slice(0, 5)
          .map((e) => ({ id: e.id, texto: (e.data as { texto: string }).texto }))
      )
      return evs
    },
    [tenantId]
  )

  const cargarNotas = useCallback(
    async (id: string) => {
      const resp = await fetch(`/api/${tenant}/evergreen/conversaciones/${id}/notas`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null)
      if (!resp) setErrorHilo(true)
      setNotas(resp && Array.isArray(resp.notas) ? resp.notas : [])
      setEquipo(resp && Array.isArray(resp.equipo) ? resp.equipo : [])
      return resp
    },
    [tenant]
  )

  useEffect(() => {
    if (!sel) {
      setMensajes(null)
      setNotas(null)
      setEquipo([])
      setEventoTrazas(null)
      setReplayAbierto(false)
      return
    }
    let vivo = true
    setErrorHilo(false)
    setMensajes(null)
    setNotas(null)
    setEquipo([])
    setEventoTrazas(null)
    setBorradores([])
    setRespuesta('')
    setReplayAbierto(false)
    ;(async () => {
      const sb = createClient()
      const { data, error } = await sb
        .from('conversation_messages')
        .select('id,direction,author,body,sent_at')
        .eq('tenant_id', tenantId)
        .eq('conversation_id', sel)
        .order('sent_at', { ascending: true })
        .limit(300)
      if (!vivo) return
      if (error) setErrorHilo(true)
      setMensajes((data ?? []) as Mensaje[])
      if (!vivo) return
      await Promise.all([cargarEventos(sel), cargarNotas(sel)])
    })()
    return () => {
      vivo = false
    }
  }, [sel, tenantId, cargarEventos, cargarNotas])

  const mentionsConocidos = useMemo(
    () =>
      filtroMencion === null ? [] : equipo.filter((m) => m.nombre.toLowerCase().startsWith(filtroMencion)).slice(0, 6),
    [equipo, filtroMencion]
  )

  function alEscribirNota(valor: string) {
    setTextoNota(valor)
    const m = /(^|\s)@([^\s]*)$/.exec(valor)
    setFiltroMencion(m ? m[2].toLowerCase() : null)
  }

  function elegirMencion(nombre: string) {
    setTextoNota((v) => v.replace(/(^|\s)@([^\s]*)$/, (_fuente, espacio: string) => `${espacio}@${nombre} `))
    setFiltroMencion(null)
  }

  async function guardarNota() {
    if (!sel || !textoNota.trim()) return
    const texto = textoNota
    setTextoNota('')
    setFiltroMencion(null)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/${sel}/notas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto }),
      })
      const cuerpo = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(cuerpo.error ?? 'No se pudo guardar')
      const nueva = cuerpo.nota as Nota
      setNotas((prev) => [...(prev ?? []), nueva])
      await cargarEventos(sel)
      toast.success('Nota privada guardada')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    }
  }

  async function fijarNota(n: Nota, fijada: boolean) {
    if (!sel) return
    try {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/${sel}/notas`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notaId: n.id, fijada }),
      })
      const cuerpo = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(cuerpo.error ?? 'No se pudo guardar')
      setNotas((prev) => (prev ?? []).map((x) => (x.id === n.id ? { ...x, fijada: cuerpo.fijada === fijada } : x)))
      await cargarEventos(sel)
      toast.success(fijada ? 'Nota fijada' : 'Nota desfijada')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    }
  }

  const ordenNotas = useMemo(
    () =>
      [...(notas ?? [])].sort((a, b) =>
        a.fijada !== b.fijada ? (a.fijada ? -1 : 1) : a.creadoEn < b.creadoEn ? -1 : 1
      ),
    [notas]
  )

  const actual = useMemo(() => lista?.find((c) => c.id === sel) ?? null, [lista, sel])

  async function accion(cuerpo: Record<string, unknown>, ok: string) {
    if (!sel) return
    setTrabajando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/${sel}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'No se pudo aplicar')
      toast.success(ok)
      await cargarLista()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo aplicar')
    } finally {
      setTrabajando(false)
    }
  }

  async function asignar(usuarioId: string | null) {
    await accion({ accion: 'asignar', usuarioId }, usuarioId ? 'Conversación asignada' : 'Conversación sin asignar')
    await cargarReparto()
  }

  async function recargarHilo() {
    const id = sel
    setSel(null)
    await cargarLista()
    setTimeout(() => setSel(id), 0)
  }

  async function enviarRespuesta() {
    if (!sel || !respuesta.trim()) return
    setTrabajando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/${sel}/responder`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texto: respuesta }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'No se pudo enviar')
      toast.success('Mensaje enviado')
      setRespuesta('')
      await recargarHilo()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo enviar')
    } finally {
      setTrabajando(false)
    }
  }

  async function resolverBorrador(b: Borrador, accion: 'aprobar' | 'descartar') {
    if (!sel) return
    setTrabajando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/${sel}/borradores`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accion, eventoId: b.id, texto: edicion[b.id] ?? b.texto }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'No se pudo completar')
      toast.success(accion === 'aprobar' ? 'Borrador enviado' : 'Borrador descartado')
      await recargarHilo()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo completar')
    } finally {
      setTrabajando(false)
    }
  }

  // Solo setters: son quienes llevan conversaciones en su día a día. Para dar una suelta vale todo el equipo.
  const destinos = (reparto?.equipo ?? []).filter((m) => m.puedeTodas && m.rol === 'setter')
  const quienLleva = (id: string | null) =>
    !id
      ? 'Sin asignar'
      : id === miId
        ? 'Tú'
        : (reparto?.equipo.find((m) => m.id === id)?.nombre ?? 'Alguien que ya no está')

  const ventana = actual ? estadoVentana(actual.channel, 'ia', actual.last_inbound_at) : null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Todas las conversaciones de Instagram y TikTok (y el resto de canales conectados a GHL), con su hilo y sus
          respuestas.
        </p>
        <ImportarDm onImportado={() => void cargarLista()} />
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Plataforma">
        {PLATAFORMAS.map((p) => (
          <button
            key={p}
            type="button"
            aria-pressed={plataforma === p}
            onClick={() => {
              setPlataforma(p)
              setSel(null)
            }}
            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold ${plataforma === p ? 'border-brand-600 bg-brand-600 text-white' : 'border-border text-muted-foreground hover:text-foreground'}`}
          >
            {ETIQUETA_PLATAFORMA[p]}
          </button>
        ))}
        {puedeNota ? (
          <Select
            value={de}
            onValueChange={(v) => {
              setDe(v as De)
              setSel(null)
            }}
          >
            <SelectTrigger
              aria-label="Quién la lleva"
              className="h-8 w-44 text-xs sm:ml-auto max-sm:h-10 max-sm:w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DE.map((d) => (
                <SelectItem key={d} value={d}>
                  {ETIQUETA_DE[d]}
                  {d === 'libres' && reparto ? ` (${reparto.sinAsignar})` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Estado">
        {[TODOS, ...ESTADOS].map((e) => (
          <button
            key={e}
            type="button"
            role="tab"
            aria-selected={estado === e}
            onClick={() => {
              setEstado(e)
              setSel(null)
            }}
            className={`rounded-full border px-3 py-1 text-xs ${estado === e ? 'border-brand-500 bg-brand-500/10 text-foreground' : 'border-border text-muted-foreground hover:text-foreground'}`}
          >
            {e === TODOS ? 'Todas' : ETIQUETA_ESTADO[e as Estado]}
          </button>
        ))}
      </div>

      {reparto && reparto.sinAsignar > 0 && destinos.length > 0 ? (
        <div className="dashboard-card flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm text-foreground">
            {reparto.sinAsignar === 1
              ? 'Hay 1 conversación que no lleva nadie.'
              : `Hay ${reparto.sinAsignar} conversaciones que no lleva nadie.`}{' '}
            <span className="text-muted-foreground">Hasta que se asignen no salen en «Tus conversaciones».</span>
          </p>
          {destinos.length === 1 ? (
            <Button
              size="sm"
              className="max-sm:h-10"
              disabled={trabajando}
              onClick={() => void asignarLibres(destinos[0])}
            >
              {destinos[0].id === miId ? 'Quedármelas todas' : `Asignar todas a ${destinos[0].nombre}`}
            </Button>
          ) : (
            <Select value="" onValueChange={(v) => void asignarLibres(destinos.find((m) => m.id === v)!)}>
              <SelectTrigger aria-label="Asignar todas a" className="h-9 w-52 max-sm:h-10" disabled={trabajando}>
                <SelectValue placeholder="Asignar todas a…" />
              </SelectTrigger>
              <SelectContent>
                {destinos.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.nombre}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <section aria-label="Lista de conversaciones" className="space-y-2 dashboard-card">
          {errorLista ? (
            <p
              role="alert"
              className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-400"
            >
              No se pudieron cargar las conversaciones. Recarga la página.
            </p>
          ) : lista === null ? (
            [...Array(5)].map((_, i) => <Skeleton key={i} className="h-16" />)
          ) : lista.length === 0 ? (
            estado !== TODOS || plataforma !== 'todos' || de !== 'todas' ? (
              <EmptyState
                icon={Inbox}
                title="Sin conversaciones con estos filtros"
                description="No hay conversaciones con lo que has elegido arriba."
                action={
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setEstado(TODOS)
                      setPlataforma('todos')
                      setDe('todas')
                      setSel(null)
                    }}
                  >
                    Ver todas
                  </Button>
                }
                className="py-10"
              />
            ) : (
              <EmptyState
                icon={Inbox}
                title="Sin conversaciones"
                description="Cuando un lead escriba y el webhook de mensajes de GHL esté conectado, aparecerá aquí. También puedes importar los DM de Instagram y TikTok desde GHL."
                className="py-10"
              />
            )
          ) : (
            lista.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setSel(c.id)}
                className={`w-full rounded-lg border p-3 text-left transition-colors ${sel === c.id ? 'border-brand-500 bg-brand-500/5' : 'border-border bg-card/50 hover:border-brand-500/50'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium text-foreground">{nombreDe(c.contacts)}</span>
                  {c.unread_count > 0 ? (
                    <span className="shrink-0 rounded-full bg-brand-500 px-1.5 text-3xs font-semibold text-primary-foreground">
                      {c.unread_count}
                    </span>
                  ) : null}
                </div>
                <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  <span>{canalLegible(c.channel)}</span>
                  <span>·</span>
                  <span>{ETIQUETA_ESTADO[esEstado(c.status) ? c.status : 'abierta']}</span>
                  {reparto ? (
                    <>
                      <span>·</span>
                      <span className="truncate">{quienLleva(c.assignee_id)}</span>
                    </>
                  ) : null}
                  {c.ai_mode !== 'off' ? (
                    <span className="inline-flex items-center gap-0.5">
                      <Bot className="h-3 w-3" aria-hidden /> {c.ai_mode}
                    </span>
                  ) : null}
                </div>
              </button>
            ))
          )}
        </section>

        <section aria-label="Conversación" className="min-h-64 rounded-lg border border-border bg-card/40 p-4">
          {!actual ? (
            <EmptyState icon={MessageSquare} title="Elige una conversación" className="py-16" />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5" aria-label="Etiquetas">
                {actual.labels.map((et) => (
                  <span
                    key={et}
                    className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-foreground"
                  >
                    {et}
                    <button
                      type="button"
                      aria-label={`Quitar la etiqueta ${et}`}
                      disabled={trabajando}
                      onClick={() =>
                        accion(
                          { accion: 'etiquetas', etiquetas: actual.labels.filter((x) => x !== et) },
                          'Etiqueta quitada'
                        )
                      }
                      className="text-muted-foreground hover:text-foreground"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  value={etiquetaNueva}
                  onChange={(e) => setEtiquetaNueva(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || !etiquetaNueva.trim()) return
                    e.preventDefault()
                    const nueva = etiquetaNueva.trim().toLowerCase()
                    setEtiquetaNueva('')
                    if (!actual.labels.includes(nueva))
                      accion({ accion: 'etiquetas', etiquetas: [...actual.labels, nueva] }, 'Etiqueta añadida')
                  }}
                  maxLength={30}
                  placeholder="+ etiqueta"
                  aria-label="Añadir etiqueta"
                  className="w-28 rounded-full border border-dashed border-border bg-transparent px-2 py-0.5 text-xs text-foreground placeholder:text-muted-foreground"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">{nombreDe(actual.contacts)}</h2>
                  <p className="text-xs text-muted-foreground">
                    {canalLegible(actual.channel)} · último mensaje {formatDateTime(actual.last_message_at)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={trabajando || replayAbierto || (eventoTrazas ?? []).length === 0}
                    onClick={() => setReplayAbierto(true)}
                    title="Reproducir el hilo paso a paso, al reloj real de la conversación"
                  >
                    <Play className="mr-1.5 h-3.5 w-3.5" /> Replay
                  </Button>
                  {actual.status === 'resuelta' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={trabajando}
                      onClick={() => accion({ accion: 'reabrir' }, 'Conversación reabierta')}
                    >
                      <Undo2 className="mr-1.5 h-3.5 w-3.5" /> Reabrir
                    </Button>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={trabajando}
                        onClick={() => accion({ accion: 'resolver' }, 'Conversación resuelta')}
                      >
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" /> Resolver
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={trabajando}
                        onClick={() =>
                          accion(
                            { accion: 'aplazar', hasta: new Date(Date.now() + 24 * 3_600_000).toISOString() },
                            'Aplazada 24 h'
                          )
                        }
                      >
                        <Clock className="mr-1.5 h-3.5 w-3.5" /> Aplazar 24 h
                      </Button>
                    </>
                  )}
                  {actual.ai_mode !== 'off' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={trabajando}
                      onClick={() => accion({ accion: 'traspasar' }, 'Pasa a una persona')}
                    >
                      Pasar a una persona
                    </Button>
                  ) : null}
                </div>
              </div>

              {reparto ? (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">La lleva</span>
                  {reparto.lidera ? (
                    <Select
                      value={actual.assignee_id ?? NADIE}
                      onValueChange={(v) => void asignar(v === NADIE ? null : v)}
                      disabled={trabajando}
                    >
                      <SelectTrigger aria-label="Quién lleva esta conversación" className="h-9 w-56 max-sm:h-10">
                        <SelectValue placeholder={quienLleva(actual.assignee_id)} />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NADIE}>Sin asignar</SelectItem>
                        {reparto.equipo.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.nombre}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <>
                      <span className="font-medium text-foreground">{quienLleva(actual.assignee_id)}</span>
                      {!actual.assignee_id || actual.assignee_id === miId ? (
                        <Button
                          size="sm"
                          variant="outline"
                          className="max-sm:h-10"
                          disabled={trabajando}
                          onClick={() => void asignar(actual.assignee_id ? null : miId)}
                        >
                          {actual.assignee_id ? 'Soltarla' : 'Quedármela'}
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}

              {reparto ? <AgendaDelChat conversacionId={actual.id} alCambiar={() => void cargarLista()} /> : null}

              {ventana ? (
                <p className={`text-xs ${ventana.abierta ? 'text-emerald-400' : 'text-amber-400'}`}>
                  Ventana de la IA: {ventana.motivo}
                  {ventana.expiraEn && ventana.abierta ? ` · hasta ${formatDateTime(ventana.expiraEn)}` : ''}
                </p>
              ) : null}

              {puedeIA ? (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  Agente de IA en esta conversación
                  <select
                    value={actual.ai_mode}
                    disabled={trabajando}
                    onChange={(e) => accion({ accion: 'modo_ia', modo: e.target.value }, 'Modo de la IA actualizado')}
                    className="rounded border border-border bg-card px-2 py-1 text-xs text-foreground"
                  >
                    <option value="off">Apagado</option>
                    <option value="borrador">Borrador (aprueba una persona)</option>
                    <option value="autonomo">Autónomo (solo dentro de la ventana)</option>
                  </select>
                </label>
              ) : null}

              {errorHilo ? (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm text-amber-400"
                >
                  <span>No se pudo leer el hilo completo. Puede faltar contexto o notas.</span>
                  <button
                    type="button"
                    onClick={() => void recargarHilo()}
                    className="rounded border border-amber-500/40 px-2 py-1 text-xs hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                  >
                    Reintentar
                  </button>
                </div>
              ) : null}
              <div className="max-h-[50vh] space-y-2 overflow-y-auto rounded-lg border border-border/60 bg-background/40 p-3">
                {mensajes === null ? (
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Cargando" />
                ) : mensajes.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Aún no hay mensajes guardados.</p>
                ) : (
                  mensajes.map((m) => (
                    <div key={m.id} className={`flex ${m.direction === 'saliente' ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[85%] rounded-lg px-3 py-2 text-sm ${m.direction === 'saliente' ? 'bg-brand-500/15 text-foreground' : 'bg-muted text-foreground'}`}
                      >
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        <p className="mt-1 text-3xs text-muted-foreground">
                          {AUTOR[m.author] ?? m.author} · {formatDateTime(m.sent_at)}
                        </p>
                      </div>
                    </div>
                  ))
                )}
              </div>
              {/* REPLAY temporal (patrón OpenReplay): sustituye el hilo, no lo bloquea — se sale con «Salir». */}
              {replayAbierto && (eventoTrazas !== null || mensajes !== null) ? (
                <HiloReplay
                  mensajes={((mensajes ?? []) as MensajeReplay[]).map((m) => ({
                    direction: m.direction,
                    author: m.author,
                    body: m.body,
                    sent_at: m.sent_at,
                  }))}
                  eventos={((eventoTrazas ?? []) as EventoReplay[]).map((e) => ({
                    id: e.id,
                    kind: e.kind,
                    data: e.data,
                    created_at: e.created_at,
                  }))}
                  notas={(notas ?? []).map((n) => ({ id: n.id, texto: n.texto, creadoEn: n.creadoEn }))}
                  onSalir={() => setReplayAbierto(false)}
                />
              ) : null}

              {/* NOTAS PRIVADAS del equipo (patrón Chatwoot): nunca salen al lead. Las fijadas van arriba. */}
              <div className="space-y-2" aria-label="Notas privadas del equipo">
                <p className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <StickyNote className="h-3.5 w-3.5" aria-hidden /> Notas privadas
                  <span className="font-normal text-muted-foreground">· las ve solo tu equipo</span>
                </p>
                {ordenNotas.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Sin notas. Déjales lo acordado, qué sigue y recordatorios internos sobre este fichero.
                  </p>
                ) : (
                  <div className="max-h-40 space-y-1.5 overflow-y-auto pr-1">
                    {ordenNotas.map((n) => (
                      <div key={n.id} className="rounded-lg border border-border bg-muted/40 p-2">
                        <p className="text-sm whitespace-pre-wrap break-words text-foreground">
                          {n.tokens?.length
                            ? n.tokens.map((t, i) => (
                                <span key={i} className={t.userId ? 'font-medium text-brand-400' : undefined}>
                                  {t.texto}
                                </span>
                              ))
                            : n.texto}
                        </p>
                        <div className="mt-0.5 flex items-center justify-between gap-2 text-3xs text-muted-foreground">
                          <span>
                            {n.autor} · {formatDateTime(n.creadoEn)}
                          </span>
                          <button
                            type="button"
                            aria-label={n.fijada ? `Desfijar la nota de ${n.autor}` : `Fijar la nota de ${n.autor}`}
                            onClick={() => fijarNota(n, !n.fijada)}
                            className="inline-flex items-center gap-0.5 hover:text-foreground"
                          >
                            {n.fijada ? (
                              <PinOff className="h-3 w-3" aria-hidden />
                            ) : (
                              <Pin className="h-3 w-3" aria-hidden />
                            )}
                            {n.fijada ? 'Desfijar' : 'Fijar'}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {puedeNota ? (
                  <div className="space-y-1.5">
                    {mentionsConocidos.length > 0 ? (
                      <div className="flex flex-wrap gap-1" aria-label="Menciones del equipo">
                        {mentionsConocidos.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => elegirMencion(m.nombre)}
                            className="rounded-full border border-brand-500/40 bg-brand-500/10 px-2 py-0.5 text-3xs text-foreground hover:border-brand-500"
                          >
                            @{m.nombre}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    <div className="flex gap-2">
                      <textarea
                        value={textoNota}
                        onChange={(e) => alEscribirNota(e.target.value)}
                        rows={2}
                        maxLength={MAX_NOTA}
                        placeholder="Nota interna… escribe @ para mencionar a alguien del equipo"
                        aria-label="Texto de la nota privada"
                        className="w-full rounded-lg border border-border bg-muted p-2 text-sm text-foreground placeholder:text-muted-foreground"
                      />
                      <Button size="sm" variant="outline" disabled={!textoNota.trim() || !sel} onClick={guardarNota}>
                        Añadir nota
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>

              {borradores.map((b) => (
                <div key={b.id} className="space-y-2 rounded-lg border border-brand-500/40 bg-brand-500/5 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <Bot className="h-3.5 w-3.5" aria-hidden /> Borrador del agente: revísalo antes de enviarlo
                  </p>
                  <textarea
                    value={edicion[b.id] ?? b.texto}
                    onChange={(e) => setEdicion((p) => ({ ...p, [b.id]: e.target.value }))}
                    rows={3}
                    maxLength={1000}
                    aria-label="Texto del borrador"
                    className="w-full rounded-lg border border-border bg-muted p-2 text-sm text-foreground"
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      disabled={trabajando || !ventana?.abierta}
                      onClick={() => resolverBorrador(b, 'aprobar')}
                    >
                      <Send className="mr-1.5 h-3.5 w-3.5" /> Aprobar y enviar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={trabajando}
                      onClick={() => resolverBorrador(b, 'descartar')}
                    >
                      Descartar
                    </Button>
                  </div>
                </div>
              ))}

              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  {rapidas.length ? (
                    <select
                      aria-label="Respuestas rápidas"
                      value=""
                      disabled={!ventana?.abierta}
                      onChange={(e) => {
                        const r = rapidas.find((x) => x.id === e.target.value)
                        if (r) setRespuesta(rellenarRespuesta(r.texto, nombreDe(actual.contacts)))
                      }}
                      className="rounded-lg border border-border bg-muted p-1.5 text-xs text-foreground"
                    >
                      <option value="">Respuesta rápida…</option>
                      {rapidas.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.titulo}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  {puedeEditarRapidas && rapidas.length ? (
                    <select
                      aria-label="Quitar una respuesta rápida"
                      value=""
                      onChange={(e) => {
                        const id = e.target.value
                        // Confirmación: con teclado, mover la flecha por un <select> cerrado dispara `change` y borraría la
                        // primera respuesta rápida del equipo sin querer.
                        if (
                          id &&
                          window.confirm(
                            '¿Quitar esta respuesta rápida? Dejará de estar disponible para todo el equipo.'
                          )
                        )
                          guardarRapidas(
                            rapidas.filter((x) => x.id !== id),
                            'Respuesta rápida quitada'
                          )
                      }}
                      className="rounded-lg border border-border bg-muted p-1.5 text-xs text-muted-foreground"
                    >
                      <option value="">Quitar…</option>
                      {rapidas.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.titulo}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  {puedeEditarRapidas && respuesta.trim() ? (
                    <span className="flex items-center gap-1">
                      <input
                        value={tituloNueva}
                        onChange={(e) => setTituloNueva(e.target.value)}
                        maxLength={40}
                        placeholder="Título para guardar este texto"
                        aria-label="Título de la respuesta rápida"
                        className="w-48 rounded-lg border border-border bg-muted p-1.5 text-xs text-foreground"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!tituloNueva.trim()}
                        onClick={async () => {
                          await guardarRapidas(
                            [...rapidas, { id: '', titulo: tituloNueva.trim(), texto: respuesta.trim() }],
                            'Respuesta rápida guardada'
                          )
                          setTituloNueva('')
                        }}
                      >
                        Guardar
                      </Button>
                    </span>
                  ) : null}
                </div>
                <textarea
                  value={respuesta}
                  onChange={(e) => setRespuesta(e.target.value)}
                  rows={3}
                  maxLength={1000}
                  placeholder={
                    ventana?.abierta
                      ? 'Escribe tu respuesta…'
                      : 'La ventana de respuesta está cerrada: responde desde GHL.'
                  }
                  disabled={!ventana?.abierta}
                  aria-label="Tu respuesta"
                  className="w-full rounded-lg border border-border bg-muted p-2 text-sm text-foreground placeholder:text-muted-foreground disabled:opacity-60"
                />
                <Button
                  size="sm"
                  disabled={trabajando || !respuesta.trim() || !ventana?.abierta}
                  onClick={enviarRespuesta}
                >
                  <Send className="mr-1.5 h-3.5 w-3.5" /> Enviar
                </Button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
