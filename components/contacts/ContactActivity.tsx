'use client'

import { useMemo, useState } from 'react'
import {
  AlertCircle,
  Calendar,
  Clock,
  CreditCard,
  FileText,
  GraduationCap,
  Link2,
  MessageSquare,
  Phone,
  PlayCircle,
  ShoppingBag,
  StickyNote,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { grupoDeEvento, type GrupoEvento, type TimelineEvent, type TimelineEventType } from '@/lib/contact-timeline'
import { CANALES_INTENTO, INTENTOS_OBJETIVO, RESULTADOS_INTENTO } from '@/lib/crm/intentos'
import type { MensajeContacto } from '@/lib/crm/mensajes-actividad'
import { useTenant } from '@/lib/tenant-context'
import { cn, formatDateTime } from '@/lib/utils'

const ICONO: Record<TimelineEventType, typeof Clock> = {
  attribution: Link2,
  created: Clock,
  appointment: Calendar,
  transcript: FileText,
  recording: PlayCircle,
  activity: Phone,
  message: MessageSquare,
  contract: FileText,
  sale: ShoppingBag,
  payment: CreditCard,
  delinquency: AlertCircle,
  csm: GraduationCap,
  feedback: MessageSquare,
  note: StickyNote,
}

const FILTROS: { value: GrupoEvento; label: string }[] = [
  { value: 'mensajes', label: 'Mensajes' },
  { value: 'llamadas', label: 'Llamadas' },
  { value: 'citas', label: 'Citas' },
  { value: 'dinero', label: 'Dinero' },
  { value: 'notas', label: 'Notas' },
]

const NOTA = 'nota'
const MENSAJES_A_LA_VISTA = 4

/** Apuntar una nota o un intento sin salir de la ficha. */
function Registrar({
  intentos,
  onNota,
  onIntento,
}: {
  intentos: number | null
  onNota: (texto: string) => Promise<boolean>
  onIntento: (i: { type: string; result: string; notes: string }) => Promise<boolean>
}) {
  const [texto, setTexto] = useState('')
  const [canal, setCanal] = useState('llamada')
  const [resultado, setResultado] = useState('')
  const [guardando, setGuardando] = useState(false)
  const esNota = canal === NOTA
  const listo = esNota ? texto.trim() !== '' : resultado !== ''

  const guardar = async () => {
    setGuardando(true)
    const ok = await (esNota
      ? onNota(texto.trim())
      : onIntento({ type: canal, result: resultado, notes: texto.trim() }))
    setGuardando(false)
    if (!ok) return
    setTexto('')
    setResultado('')
  }

  return (
    <div className="mb-4 rounded-lg border border-border p-3 focus-within:border-brand-500">
      <textarea
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        rows={2}
        aria-label="Nota o detalle del intento"
        placeholder={esNota ? 'Escribe una nota…' : 'Registra un intento. Si quieres, añade qué te dijo…'}
        className="w-full resize-none bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
      />
      <div className="flex flex-wrap items-center gap-2">
        <Select value={canal} onValueChange={setCanal}>
          <SelectTrigger className="h-8 w-auto gap-1.5 text-sm" aria-label="Qué registras">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {CANALES_INTENTO.map((c) => (
              <SelectItem key={c.value} value={c.value}>
                {c.label}
              </SelectItem>
            ))}
            <SelectItem value={NOTA}>Nota</SelectItem>
          </SelectContent>
        </Select>
        {!esNota && (
          <Select value={resultado} onValueChange={setResultado}>
            <SelectTrigger className="h-8 w-auto gap-1.5 text-sm" aria-label="Qué pasó">
              <SelectValue placeholder="¿Qué pasó?" />
            </SelectTrigger>
            <SelectContent>
              {RESULTADOS_INTENTO.map((r) => (
                <SelectItem key={r.value} value={r.value}>
                  {r.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <div className="ml-auto flex items-center gap-2">
          {intentos !== null && (
            <span className="text-xs tabular-nums text-muted-foreground">
              {intentos <= INTENTOS_OBJETIVO ? `${intentos} de ${INTENTOS_OBJETIVO} intentos` : `${intentos} intentos`}
            </span>
          )}
          <Button size="sm" onClick={guardar} disabled={!listo || guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
      </div>
    </div>
  )
}

function Mensajes({ mensajes }: { mensajes: MensajeContacto[] }) {
  const [todos, setTodos] = useState(false)
  const visibles = todos ? mensajes : mensajes.slice(-MENSAJES_A_LA_VISTA)
  return (
    <div className="mt-1.5 max-w-lg space-y-1.5">
      {visibles.length < mensajes.length && (
        <button
          type="button"
          onClick={() => setTodos(true)}
          className="rounded-sm text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
        >
          Ver los {mensajes.length} mensajes de ese día
        </button>
      )}
      {visibles.map((m) => (
        <p
          key={m.id}
          className={cn(
            'w-fit max-w-full whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm text-foreground',
            m.direction === 'saliente' ? 'ml-auto bg-brand-500/10' : 'bg-muted'
          )}
        >
          <span className="sr-only">{m.direction === 'saliente' ? 'Equipo: ' : 'Contacto: '}</span>
          {m.body?.trim() || 'Mensaje sin texto'}
        </p>
      ))}
    </div>
  )
}

export function ContactActivity({
  eventos,
  puedeRegistrar,
  intentos,
  onNota,
  onIntento,
}: {
  /** En orden cronológico; aquí se pinta lo último primero. */
  eventos: TimelineEvent[]
  puedeRegistrar: boolean
  intentos: number | null
  onNota: (texto: string) => Promise<boolean>
  onIntento: (i: { type: string; result: string; notes: string }) => Promise<boolean>
}) {
  const tenant = useTenant()
  const [filtro, setFiltro] = useState<GrupoEvento | null>(null)
  const { cuenta, visibles } = useMemo(() => {
    const cuenta = new Map<GrupoEvento, number>()
    for (const e of eventos) {
      const g = grupoDeEvento(e)
      if (g) cuenta.set(g, (cuenta.get(g) ?? 0) + (e.mensajes?.length ?? 1))
    }
    return { cuenta, visibles: eventos.filter((e) => !filtro || grupoDeEvento(e) === filtro).reverse() }
  }, [eventos, filtro])
  const filtros = FILTROS.filter((f) => cuenta.has(f.value))

  return (
    <div className="dashboard-card p-4 sm:p-5">
      {puedeRegistrar && <Registrar intentos={intentos} onNota={onNota} onIntento={onIntento} />}
      {filtros.length > 1 && (
        <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Filtrar la actividad">
          {[{ value: null, label: 'Todo' }, ...filtros].map((f) => (
            <button
              key={f.label}
              type="button"
              aria-pressed={filtro === f.value}
              onClick={() => setFiltro(f.value)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-xs tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500',
                filtro === f.value
                  ? 'border-foreground bg-foreground text-background'
                  : 'border-border text-foreground hover:bg-muted'
              )}
            >
              {f.label}
              {f.value && ` ${cuenta.get(f.value)}`}
            </button>
          ))}
        </div>
      )}
      {visibles.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">
          Sin actividad registrada todavía para este contacto.
        </p>
      ) : (
        <ol className="space-y-4">
          {visibles.map((event) => {
            const Icon = event.canal && event.canal !== 'llamada' ? MessageSquare : ICONO[event.type]
            const interno = event.href?.startsWith('/') && !event.href.startsWith('//')
            return (
              <li key={event.id} className="flex gap-3">
                <div className="flex flex-col items-center">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-border bg-muted">
                    <Icon className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="mt-1 w-px flex-1 bg-border" />
                </div>
                <div className="min-w-0 flex-1 pb-4">
                  <p className="text-xs text-muted-foreground">{formatDateTime(event.occurredAt)}</p>
                  {event.href ? (
                    <a
                      href={interno ? `/${tenant}${event.href}` : event.href}
                      target={interno ? undefined : '_blank'}
                      rel={interno ? undefined : 'noreferrer'}
                      className="rounded-sm text-sm font-medium text-brand-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                    >
                      {event.title}
                    </a>
                  ) : (
                    <p className="text-sm font-medium text-foreground">{event.title}</p>
                  )}
                  {event.mensajes && <Mensajes mensajes={event.mensajes} />}
                  {event.detail && (
                    <p className="whitespace-pre-wrap break-words text-sm text-muted-foreground">{event.detail}</p>
                  )}
                  {event.source && <p className="text-xs text-muted-foreground/70">{event.source}</p>}
                  {event.transcriptRef && (
                    <p className="mt-1 text-xs font-medium text-brand-400">
                      Transcripción completa en la pestaña Agendas
                    </p>
                  )}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
