'use client'

import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import type { LucideIcon } from 'lucide-react'
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  ChevronDown,
  CircleDot,
  Clock,
  Loader2,
  MessageSquare,
  Pencil,
  Play,
  Plus,
  Power,
  RefreshCw,
  Save,
  Send,
  Tag,
  Trash2,
  User,
  Workflow,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { useTenant } from '@/lib/tenant-context'
import {
  ESTADOS_ACCION,
  type AccionAutomatizacion,
  type DisparadorAutomatizacion,
  type EstadoAccion,
  type ModoCoincidencia,
} from '@/lib/conversaciones/automatizaciones'

// AUTOMATIZACIONES (reglas deterministas sobre GHL): pantalla para crear palabra clave → mensaje, origen
// (comentario / seguidor / privado) → mensaje, etiquetar, pasar a IA o programar un seguimiento con espera.
// Todo se envía por GHL; el motor está desacoplado del canal para poder enchufar Meta más adelante.

type ReglaApi = {
  id: string
  nombre: string
  activa: boolean
  prioridad: number
  disparador: DisparadorAutomatizacion
  acciones: AccionAutomatizacion[]
}

type FormState = {
  id?: string
  nombre: string
  activa: boolean
  prioridad: number
  triggerTipo: DisparadorAutomatizacion['tipo']
  palabrasTexto: string
  coincidencia: ModoCoincidencia
  origen: 'comentario' | 'seguidor' | 'privado'
  publicacion: string
  canales: string[]
  acciones: AccionAutomatizacion[]
}

const CANALES_VISIBLES = ['instagram', 'facebook', 'whatsapp', 'tiktok'] as const

function formVacio(): FormState {
  return {
    nombre: '',
    activa: true,
    prioridad: 100,
    triggerTipo: 'palabra_clave',
    palabrasTexto: '',
    coincidencia: 'contiene',
    origen: 'comentario',
    publicacion: '',
    canales: [],
    acciones: [{ tipo: 'enviar_mensaje', texto: '' }],
  }
}

function formDesdeRegla(r: ReglaApi): FormState {
  const d = r.disparador
  return {
    id: r.id,
    nombre: r.nombre,
    activa: r.activa,
    prioridad: r.prioridad,
    triggerTipo: d.tipo,
    palabrasTexto: d.tipo === 'palabra_clave' ? d.palabras.join(', ') : '',
    coincidencia: d.tipo === 'palabra_clave' ? d.coincidencia : 'contiene',
    origen: d.tipo === 'origen' ? d.origen : 'comentario',
    publicacion: d.tipo === 'origen' ? (d.publicacion ?? '') : '',
    canales: [...d.canales],
    acciones: r.acciones.map((a) => ({ ...a })),
  }
}

function payloadDe(f: FormState): Record<string, unknown> {
  const canales = [...f.canales]
  let disparador: DisparadorAutomatizacion
  if (f.triggerTipo === 'palabra_clave') {
    disparador = {
      tipo: 'palabra_clave',
      palabras: f.palabrasTexto
        .split(/[\n,]+/)
        .map((p) => p.trim())
        .filter(Boolean),
      coincidencia: f.coincidencia,
      canales,
    }
  } else if (f.triggerTipo === 'origen') {
    disparador = {
      tipo: 'origen',
      origen: f.origen,
      publicacion: f.publicacion.trim() || null,
      canales,
    }
  } else {
    disparador = { tipo: 'primer_mensaje', canales }
  }
  return {
    ...(f.id ? { id: f.id } : {}),
    nombre: f.nombre,
    activa: f.activa,
    prioridad: Number.isFinite(f.prioridad) ? Math.trunc(f.prioridad) : 100,
    disparador,
    acciones: f.acciones,
  }
}

function resumenDisparador(d: DisparadorAutomatizacion): string {
  const canal = d.canales.length ? ` · ${d.canales.join(', ')}` : ' · cualquier canal'
  if (d.tipo === 'palabra_clave')
    return `Palabra clave (${d.coincidencia === 'exacta' ? 'exacta' : 'contiene'}): ${d.palabras.join(', ')}${canal}`
  if (d.tipo === 'origen') return `Origen: ${d.origen}${d.publicacion ? ` · ${d.publicacion}` : ''}${canal}`
  return `Primer mensaje de la conversación${canal}`
}

function resumenAccion(a: AccionAutomatizacion): string {
  switch (a.tipo) {
    case 'enviar_mensaje':
      return `Enviar mensaje: ${a.texto.slice(0, 80)}${a.texto.length > 80 ? '…' : ''}`
    case 'etiquetar':
      return `Añadir etiquetas: ${a.etiquetas.join(', ')}`
    case 'pasar_a_ia':
      return `Pasar a IA en modo ${a.modo}`
    case 'pausar_ia':
      return `Pausar IA y pasar a una persona${a.asignar ? ' (reparto automático)' : ''}`
    case 'cambiar_estado':
      return `Cambiar estado de la conversación a ${a.estado}`
    case 'esperar': {
      const partes: string[] = []
      if (a.horas) partes.push(`${a.horas} h`)
      if (a.minutos) partes.push(`${a.minutos} min`)
      return `Programar seguimiento en ${partes.join(' ') || '1 h'}${a.solo_si_sin_respuesta ? ' (solo si el lead no responde)' : ''}`
    }
    default:
      return 'Acción'
  }
}

function resumenDisparadorChip(d: DisparadorAutomatizacion): string {
  if (d.tipo === 'palabra_clave') {
    const tipo = d.coincidencia === 'exacta' ? 'Palabra exacta' : 'Palabra clave'
    return `${tipo}: ${d.palabras.join(', ')}`
  }
  if (d.tipo === 'origen') return `Origen: ${d.origen}${d.publicacion ? ` · ${d.publicacion}` : ''}`
  return 'Primer mensaje'
}

function chipAccion(a: AccionAutomatizacion): { Icono: LucideIcon; etiqueta: string; detalle: string } {
  switch (a.tipo) {
    case 'enviar_mensaje': {
      const texto = a.texto.trim()
      return {
        Icono: Send,
        etiqueta: 'Mensaje',
        detalle: texto.length > 42 ? `${texto.slice(0, 42)}…` : texto,
      }
    }
    case 'etiquetar':
      return { Icono: Tag, etiqueta: 'Etiquetas', detalle: a.etiquetas.join(', ') }
    case 'pasar_a_ia':
      return { Icono: Bot, etiqueta: 'IA', detalle: a.modo === 'autonomo' ? 'Autónomo' : 'Borrador' }
    case 'pausar_ia':
      return { Icono: User, etiqueta: 'Pausar IA', detalle: a.asignar ? 'Con reparto' : 'A persona' }
    case 'cambiar_estado':
      return { Icono: CircleDot, etiqueta: 'Estado', detalle: a.estado }
    case 'esperar': {
      const partes: string[] = []
      if (a.horas) partes.push(`${a.horas} h`)
      if (a.minutos) partes.push(`${a.minutos} min`)
      return { Icono: Clock, etiqueta: 'Seguimiento', detalle: partes.join(' ') || '1 h' }
    }
  }
}

function accionVacia(tipo: AccionAutomatizacion['tipo']): AccionAutomatizacion {
  switch (tipo) {
    case 'enviar_mensaje':
      return { tipo: 'enviar_mensaje', texto: '' }
    case 'etiquetar':
      return { tipo: 'etiquetar', etiquetas: [] }
    case 'pasar_a_ia':
      return { tipo: 'pasar_a_ia', modo: 'borrador' }
    case 'pausar_ia':
      return { tipo: 'pausar_ia', asignar: false }
    case 'cambiar_estado':
      return { tipo: 'cambiar_estado', estado: 'abierta' }
    case 'esperar':
      return { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true }
  }
}

const TIPOS_ACCION: { valor: AccionAutomatizacion['tipo']; etiqueta: string }[] = [
  { valor: 'enviar_mensaje', etiqueta: 'Enviar mensaje' },
  { valor: 'etiquetar', etiqueta: 'Añadir etiquetas' },
  { valor: 'esperar', etiqueta: 'Programar seguimiento (esperar)' },
  { valor: 'pasar_a_ia', etiqueta: 'Pasar a IA' },
  { valor: 'pausar_ia', etiqueta: 'Pausar IA / pasar a persona' },
  { valor: 'cambiar_estado', etiqueta: 'Cambiar estado' },
]

const SELECT_CLASS =
  'flex h-9 w-full rounded-md border border-border bg-card px-3 py-1 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-brand-500'
const ERROR_CARGA = 'No se pudieron cargar las automatizaciones'
const BOTON_TACTIL = 'min-h-11 sm:min-h-0'
const BOTON_ICONO_TACTIL = 'min-h-11 min-w-11 px-0 sm:min-h-0 sm:min-w-0 sm:px-3'
const BOTON_PRIMARIO = 'bg-primary text-primary-foreground hover:bg-primary/90'
const PASOS_FLUJO = [
  { Icono: MessageSquare, titulo: 'Disparador', detalle: 'Palabra clave u origen' },
  { Icono: Send, titulo: 'Acción', detalle: 'Responde o etiqueta' },
  { Icono: Clock, titulo: 'Seguimiento', detalle: 'Programa otro mensaje' },
] as const
const BOTON_PELIGRO = 'text-red-700 hover:bg-red-500/10 hover:text-red-800 dark:text-red-300 dark:hover:text-red-200'

export default function AutomatizacionesTab() {
  const tenant = useTenant()
  const base = `/api/${tenant}/evergreen/conversaciones/automatizaciones`
  const [reglas, setReglas] = useState<ReglaApi[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sinMigracion, setSinMigracion] = useState(false)
  const [form, setForm] = useState<FormState | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [procesando, setProcesando] = useState(false)
  const editorRef = useRef<HTMLElement>(null)
  const editorAbierto = form !== null

  const cargar = useCallback(
    async (senal?: AbortSignal) => {
      let res: Response
      try {
        res = await fetch(base, { signal: senal })
      } catch {
        if (!senal?.aborted) setError(ERROR_CARGA)
        return
      }
      const body = await res.json().catch(() => ({}))
      if (senal?.aborted) return
      if (!res.ok) {
        setError(typeof body.error === 'string' ? body.error : ERROR_CARGA)
        return
      }
      setError(null)
      setSinMigracion(body.sinMigracion === true)
      setReglas(Array.isArray(body.automatizaciones) ? (body.automatizaciones as ReglaApi[]) : [])
    },
    [base]
  )

  useEffect(() => {
    const ctrl = new AbortController()
    void cargar(ctrl.signal)
    return () => ctrl.abort()
  }, [cargar])

  // Al abrir el editor desde una regla lejana (sobre todo en móvil), llévalo a la vista y enfoca el primer campo.
  useEffect(() => {
    if (!editorAbierto) return
    const el = editorRef.current
    if (!el) return
    const frame = requestAnimationFrame(() => {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
      const primerCampo = el.querySelector<HTMLElement>('input:not([type="checkbox"]), select, textarea')
      primerCampo?.focus({ preventScroll: true })
    })
    return () => cancelAnimationFrame(frame)
  }, [editorAbierto])

  function reintentar() {
    setError(null)
    void cargar()
  }

  async function guardar() {
    if (!form) return
    setGuardando(true)
    try {
      const res = await fetch(base, {
        method: form.id ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payloadDe(form)),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'No se pudo guardar')
      setForm(null)
      await cargar()
      toast.success(form.id ? 'Automatización actualizada' : 'Automatización creada')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }

  async function alternar(r: ReglaApi) {
    try {
      const res = await fetch(base, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payloadDe(formDesdeRegla(r)), activa: !r.activa }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'No se pudo cambiar')
      await cargar()
      toast.success(r.activa ? 'Automatización desactivada' : 'Automatización activada')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo cambiar')
    }
  }

  async function borrar(r: ReglaApi) {
    if (!window.confirm(`¿Borrar la automatización «${r.nombre}»?`)) return
    try {
      const res = await fetch(`${base}?id=${encodeURIComponent(r.id)}`, { method: 'DELETE' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'No se pudo borrar')
      await cargar()
      toast.success('Automatización borrada')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo borrar')
    }
  }

  async function procesarEsperas() {
    setProcesando(true)
    try {
      const res = await fetch(`${base}/ejecutar`, { method: 'POST' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'No se pudieron procesar las esperas')
      toast.success(
        `Esperas procesadas: ${body.enviadas ?? 0} enviadas, ${body.omitidas ?? 0} omitidas, ${body.errores ?? 0} errores`
      )
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudieron procesar las esperas')
    } finally {
      setProcesando(false)
    }
  }

  function cambiarAccion(i: number, nueva: AccionAutomatizacion) {
    setForm((f) => (f ? { ...f, acciones: f.acciones.map((a, idx) => (idx === i ? nueva : a)) } : f))
  }

  const hayReglas = reglas !== null && reglas.length > 0
  const totalReglas = reglas?.length ?? 0
  const activas = reglas?.filter((r) => r.activa).length ?? 0
  const pausadas = totalReglas - activas

  if (reglas === null && !error) return <Skeleton className="h-96 w-full" />
  if (error && reglas === null)
    return (
      <div role="alert" className="dashboard-card border-red-500/40 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-700 dark:text-red-300" aria-hidden />
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-foreground">No se pudieron cargar las automatizaciones</h2>
              <p className="text-sm text-red-700 dark:text-red-300">
                {error === ERROR_CARGA ? 'Revisa tu conexión e inténtalo de nuevo.' : error}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={reintentar}
            className={`${BOTON_TACTIL} w-full sm:w-auto`}
          >
            <RefreshCw className="h-4 w-4" aria-hidden /> Reintentar
          </Button>
        </div>
      </div>
    )
  if (sinMigracion)
    return (
      <div role="status" className="dashboard-card p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <Workflow className="h-5 w-5" aria-hidden />
          </span>
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">Automatizaciones no disponibles todavía</h2>
            <p className="text-sm text-muted-foreground">
              Esta subcuenta aún no tiene esta función activada. Pide a administración que complete la configuración; no
              se enviará ningún mensaje mientras tanto.
            </p>
          </div>
        </div>
      </div>
    )

  return (
    <div className="space-y-4">
      <section className="dashboard-card p-4" aria-label="Automatizaciones de conversaciones">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:items-center">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-600/10 text-brand-700 dark:text-brand-300">
              <Workflow className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-foreground">Automatizaciones</h2>
                {totalReglas > 0 && (
                  <span className="rounded-full bg-brand-600/10 px-2 py-0.5 text-2xs font-semibold text-brand-700 dark:text-brand-300">
                    {totalReglas} {totalReglas === 1 ? 'regla' : 'reglas'}
                  </span>
                )}
              </div>
              <p className="text-sm text-muted-foreground">Responde, etiqueta y da seguimiento por GoHighLevel.</p>
            </div>
          </div>
          {hayReglas && (
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={procesarEsperas}
                disabled={procesando}
                className={`${BOTON_TACTIL} w-full sm:w-auto`}
              >
                {procesando ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <Play className="h-4 w-4" aria-hidden />
                )}
                Procesar esperas ahora
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => setForm(formVacio())}
                disabled={!!form}
                className={`${BOTON_PRIMARIO} ${BOTON_TACTIL} w-full sm:w-auto`}
              >
                <Plus className="h-4 w-4" aria-hidden /> Nueva automatización
              </Button>
            </div>
          )}
        </div>
        <details className="group mt-4 border-t border-border/60 pt-1 text-xs text-muted-foreground">
          <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 py-2 font-medium text-brand-700 hover:underline [&::-webkit-details-marker]:hidden dark:text-brand-300 sm:min-h-0">
            Cómo funcionan las reglas
            <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <ul className="list-disc space-y-1.5 pb-2 pl-5">
            <li>
              Nunca escribe en frío: respeta la ventana de 24 h de Meta y la etiqueta <code>no-contactar</code>.
            </li>
            <li>
              Para <strong>comentario → DM</strong>, el workflow de GHL debe enviar <code>origen=comentario</code> y, si
              quieres separar publicaciones, <code>publicacion</code>.
            </li>
            <li>
              <strong>Seguimientos:</strong> espera de 1 a 23 h, siempre dentro de las 24 h del último mensaje del lead.
              Se cancelan si el lead responde o una persona atiende.
            </li>
            <li>Límites por subcuenta: 200 pendientes y 200 envíos al día; máximo 1 pendiente por conversación.</li>
            <li>
              Se procesan al recibir un mensaje, en las pasadas diarias (09:00 y 21:00 UTC) o con «Procesar esperas
              ahora». Si la ventana se cerró, se omiten. Variables: <code>{'{{nombre}}'}</code>,{' '}
              <code>{'{{negocio}}'}</code> y <code>{'{{enlace_agenda}}'}</code>.
            </li>
          </ul>
          <p className="pb-2 pl-5 text-xs text-muted-foreground">
            Las reglas se guardan con historial de auditoría. Si editas una regla, el seguimiento pendiente usa la
            versión nueva; si quitas o mueves la espera, se omite. Si la desactivas o borras, tampoco se envía.
          </p>
        </details>
      </section>

      {form && (
        <section ref={editorRef} className="dashboard-card space-y-4 p-4" aria-label="Editor de automatización">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-foreground">
              {form.id ? 'Editar automatización' : 'Nueva automatización'}
            </h3>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label="Cerrar editor"
              title="Cerrar editor"
              onClick={() => setForm(null)}
              disabled={guardando}
              className={BOTON_ICONO_TACTIL}
            >
              <X className="h-4 w-4" aria-hidden />
            </Button>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="auto-nombre">Nombre</Label>
              <Input
                id="auto-nombre"
                value={form.nombre}
                maxLength={120}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                placeholder="Ej.: Guía por palabra clave"
              />
            </div>
            <div className="flex flex-wrap items-end gap-4">
              <div className="space-y-1">
                <Label htmlFor="auto-prioridad">Prioridad</Label>
                <Input
                  id="auto-prioridad"
                  type="number"
                  min={0}
                  max={1000}
                  value={form.prioridad}
                  onChange={(e) => setForm({ ...form, prioridad: Number(e.target.value) })}
                  className="w-28"
                />
              </div>
              <label className="flex items-center gap-2 pb-2 text-sm text-foreground">
                <input
                  type="checkbox"
                  checked={form.activa}
                  onChange={(e) => setForm({ ...form, activa: e.target.checked })}
                  className="h-4 w-4"
                />
                Activa
              </label>
            </div>
          </div>

          <fieldset className="space-y-3 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-medium text-foreground">Disparador</legend>
            <div className={`grid gap-3 ${form.triggerTipo === 'palabra_clave' ? 'md:grid-cols-2' : ''}`}>
              <div className="space-y-1">
                <Label htmlFor="auto-trigger">Cuándo actúa</Label>
                <select
                  id="auto-trigger"
                  className={SELECT_CLASS}
                  value={form.triggerTipo}
                  onChange={(e) =>
                    setForm({ ...form, triggerTipo: e.target.value as DisparadorAutomatizacion['tipo'] })
                  }
                >
                  <option value="palabra_clave">Palabra clave en un mensaje</option>
                  <option value="origen">Origen de la conversación (comentario, seguidor, privado)</option>
                  <option value="primer_mensaje">Primer mensaje de la conversación</option>
                </select>
              </div>
              {form.triggerTipo === 'palabra_clave' && (
                <div className="space-y-1">
                  <Label htmlFor="auto-coincidencia">Coincidencia de la palabra</Label>
                  <select
                    id="auto-coincidencia"
                    className={SELECT_CLASS}
                    value={form.coincidencia}
                    onChange={(e) => setForm({ ...form, coincidencia: e.target.value as ModoCoincidencia })}
                  >
                    <option value="contiene">Contiene la palabra</option>
                    <option value="exacta">El mensaje es exactamente esa palabra</option>
                  </select>
                </div>
              )}
            </div>
            {form.triggerTipo === 'palabra_clave' && (
              <div className="space-y-1">
                <Label htmlFor="auto-palabras">Palabras clave (separadas por comas o líneas)</Label>
                <Textarea
                  id="auto-palabras"
                  value={form.palabrasTexto}
                  onChange={(e) => setForm({ ...form, palabrasTexto: e.target.value })}
                  placeholder="guia, guía, info"
                  rows={2}
                />
              </div>
            )}
            {form.triggerTipo === 'origen' && (
              <div className="grid gap-3 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="auto-origen">Origen</Label>
                  <select
                    id="auto-origen"
                    className={SELECT_CLASS}
                    value={form.origen}
                    onChange={(e) => setForm({ ...form, origen: e.target.value as FormState['origen'] })}
                  >
                    <option value="comentario">Comentario</option>
                    <option value="seguidor">Seguidor</option>
                    <option value="privado">Privado</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="auto-publicacion">Publicación (opcional)</Label>
                  <Input
                    id="auto-publicacion"
                    value={form.publicacion}
                    onChange={(e) => setForm({ ...form, publicacion: e.target.value })}
                    placeholder="https://www.instagram.com/reel/… o nombre del post"
                  />
                </div>
              </div>
            )}
            <div className="space-y-1">
              <span className="text-sm font-medium text-foreground">Canales</span>
              <div className="flex flex-wrap gap-3">
                {CANALES_VISIBLES.map((canal) => (
                  <label key={canal} className="flex items-center gap-1.5 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={form.canales.includes(canal)}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          canales: e.target.checked
                            ? [...form.canales, canal]
                            : form.canales.filter((c) => c !== canal),
                        })
                      }
                      className="h-4 w-4"
                    />
                    {canal === 'instagram'
                      ? 'Instagram'
                      : canal === 'facebook'
                        ? 'Facebook'
                        : canal === 'whatsapp'
                          ? 'WhatsApp'
                          : 'TikTok'}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Si no marcas ninguno, la regla se aplica a todos los canales. TikTok y WhatsApp salen por GHL.
              </p>
            </div>
          </fieldset>

          <fieldset className="space-y-3 rounded-lg border border-border p-3">
            <legend className="px-1 text-sm font-medium text-foreground">Acciones en orden</legend>
            {form.acciones.map((accion, i) => (
              <div key={i} className="space-y-2 rounded-md border border-border/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-muted-foreground">Paso {i + 1}</span>
                  {form.acciones.length > 1 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Quitar paso ${i + 1}`}
                      onClick={() => setForm({ ...form, acciones: form.acciones.filter((_, idx) => idx !== i) })}
                      className={BOTON_ICONO_TACTIL}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    </Button>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor={`auto-accion-tipo-${i}`}>Tipo de acción</Label>
                  <select
                    id={`auto-accion-tipo-${i}`}
                    className={SELECT_CLASS}
                    value={accion.tipo}
                    onChange={(e) => cambiarAccion(i, accionVacia(e.target.value as AccionAutomatizacion['tipo']))}
                  >
                    {TIPOS_ACCION.map((t) => (
                      <option
                        key={t.valor}
                        value={t.valor}
                        disabled={
                          t.valor === 'esperar' && form.acciones.some((a, idx) => idx !== i && a.tipo === 'esperar')
                        }
                      >
                        {t.etiqueta}
                      </option>
                    ))}
                  </select>
                </div>
                {accion.tipo === 'enviar_mensaje' && (
                  <div className="space-y-1">
                    <Label htmlFor={`auto-accion-texto-${i}`}>Texto del mensaje</Label>
                    <Textarea
                      id={`auto-accion-texto-${i}`}
                      value={accion.texto}
                      maxLength={1000}
                      rows={3}
                      onChange={(e) => cambiarAccion(i, { tipo: 'enviar_mensaje', texto: e.target.value })}
                      placeholder="Te paso la guía, {{nombre}}."
                    />
                  </div>
                )}
                {accion.tipo === 'etiquetar' && (
                  <div className="space-y-1">
                    <Label htmlFor={`auto-accion-etiquetas-${i}`}>Etiquetas (separadas por comas)</Label>
                    <Input
                      id={`auto-accion-etiquetas-${i}`}
                      value={accion.etiquetas.join(', ')}
                      onChange={(e) =>
                        cambiarAccion(i, {
                          tipo: 'etiquetar',
                          etiquetas: e.target.value
                            .split(',')
                            .map((t) => t.trim())
                            .filter(Boolean),
                        })
                      }
                      placeholder="interesado, guia-enviada"
                    />
                  </div>
                )}
                {accion.tipo === 'pasar_a_ia' && (
                  <div className="space-y-1">
                    <Label htmlFor={`auto-accion-modo-${i}`}>Modo de IA</Label>
                    <select
                      id={`auto-accion-modo-${i}`}
                      className={SELECT_CLASS}
                      value={accion.modo}
                      onChange={(e) =>
                        cambiarAccion(i, {
                          tipo: 'pasar_a_ia',
                          modo: e.target.value === 'autonomo' ? 'autonomo' : 'borrador',
                        })
                      }
                    >
                      <option value="borrador">Borrador (una persona aprueba)</option>
                      <option value="autonomo">Autónomo</option>
                    </select>
                  </div>
                )}
                {accion.tipo === 'pausar_ia' && (
                  <label className="flex items-center gap-2 text-sm text-foreground">
                    <input
                      type="checkbox"
                      checked={accion.asignar}
                      onChange={(e) => cambiarAccion(i, { tipo: 'pausar_ia', asignar: e.target.checked })}
                      className="h-4 w-4"
                    />
                    Repartir la conversación a un setter (round-robin)
                  </label>
                )}
                {accion.tipo === 'cambiar_estado' && (
                  <div className="space-y-1">
                    <Label htmlFor={`auto-accion-estado-${i}`}>Estado</Label>
                    <select
                      id={`auto-accion-estado-${i}`}
                      className={SELECT_CLASS}
                      value={accion.estado}
                      onChange={(e) =>
                        cambiarAccion(i, {
                          tipo: 'cambiar_estado',
                          estado: e.target.value as EstadoAccion,
                        })
                      }
                    >
                      {ESTADOS_ACCION.map((estado) => (
                        <option key={estado} value={estado}>
                          {estado}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {accion.tipo === 'esperar' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-3">
                      <div className="space-y-1">
                        <Label htmlFor={`auto-accion-horas-${i}`}>Horas</Label>
                        <Input
                          id={`auto-accion-horas-${i}`}
                          type="number"
                          min={1}
                          max={23}
                          value={accion.horas}
                          className="w-24"
                          onChange={(e) => {
                            const horas = Math.max(1, Math.min(23, Number(e.target.value) || 1))
                            cambiarAccion(i, { ...accion, horas, minutos: horas === 23 ? 0 : accion.minutos })
                          }}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label htmlFor={`auto-accion-min-${i}`}>Minutos</Label>
                        <Input
                          id={`auto-accion-min-${i}`}
                          type="number"
                          min={0}
                          max={accion.horas >= 23 ? 0 : 59}
                          value={accion.minutos}
                          disabled={accion.horas >= 23}
                          className="w-24"
                          onChange={(e) =>
                            cambiarAccion(i, {
                              ...accion,
                              minutos: Math.max(0, Math.min(accion.horas >= 23 ? 0 : 59, Number(e.target.value) || 0)),
                            })
                          }
                        />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-sm text-foreground">
                      <input
                        type="checkbox"
                        checked={accion.solo_si_sin_respuesta}
                        onChange={(e) => cambiarAccion(i, { ...accion, solo_si_sin_respuesta: e.target.checked })}
                        className="h-4 w-4"
                      />
                      Solo enviar si el lead no ha respondido (una persona siempre cancela)
                    </label>
                    <p className="text-xs text-muted-foreground">
                      La espera dura entre 1 y 23 h desde que se programa y el envío debe caer dentro de las 24 h del
                      último mensaje del lead. Solo se permite una espera por automatización. Si no hay mensaje del lead
                      o la ventana se cierra antes, no se programa ni se envía.
                    </p>
                  </div>
                )}
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={form.acciones.length >= 12}
              onClick={() => setForm({ ...form, acciones: [...form.acciones, accionVacia('enviar_mensaje')] })}
              className={`${BOTON_TACTIL} w-full sm:w-auto`}
            >
              <Plus className="h-4 w-4" aria-hidden /> Añadir acción
            </Button>
          </fieldset>

          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Button
              type="button"
              variant="outline"
              onClick={() => setForm(null)}
              disabled={guardando}
              className={`${BOTON_TACTIL} w-full sm:w-auto`}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={guardar}
              disabled={guardando}
              className={`${BOTON_PRIMARIO} ${BOTON_TACTIL} w-full sm:w-auto`}
            >
              {guardando ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Save className="h-4 w-4" aria-hidden />
              )}
              {guardando ? 'Guardando…' : 'Guardar automatización'}
            </Button>
          </div>
        </section>
      )}

      {reglas && reglas.length === 0 && !form && (
        <section className="dashboard-card p-5 sm:p-6" aria-label="Sin automatizaciones">
          <div className="mx-auto flex max-w-2xl flex-col items-center gap-4 text-center">
            <div className="space-y-1">
              <h2 className="text-lg font-semibold text-foreground">Sin reglas todavía</h2>
              <p className="text-sm text-muted-foreground">Crea tu primera regla en tres pasos.</p>
            </div>
            <Button
              type="button"
              size="sm"
              onClick={() => setForm(formVacio())}
              className={`${BOTON_PRIMARIO} ${BOTON_TACTIL} w-full sm:w-auto`}
            >
              <Plus className="h-4 w-4" aria-hidden /> Crear primera regla
            </Button>
            <ol
              className="flex w-full flex-col items-stretch gap-2 sm:flex-row sm:items-center"
              aria-label="Cómo funciona una automatización"
            >
              {PASOS_FLUJO.map((paso, i) => {
                const Icono = paso.Icono
                return (
                  <Fragment key={paso.titulo}>
                    {i > 0 && (
                      <li aria-hidden className="hidden shrink-0 justify-center text-muted-foreground sm:flex">
                        <ArrowRight className="h-4 w-4" aria-hidden />
                      </li>
                    )}
                    <li className="flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-muted/20 p-3 text-left sm:flex-1">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600/10 text-brand-700 dark:text-brand-300">
                        <Icono className="h-4 w-4" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-foreground">{paso.titulo}</span>
                        <span className="block text-2xs text-muted-foreground">{paso.detalle}</span>
                      </span>
                    </li>
                  </Fragment>
                )
              })}
            </ol>
          </div>
        </section>
      )}

      {hayReglas && (
        <section className="space-y-3" aria-label="Reglas de automatización">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="mr-auto text-sm font-semibold text-foreground">Tus reglas</h3>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden />
              {activas} {activas === 1 ? 'activa' : 'activas'}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full bg-muted-foreground/60" aria-hidden />
              {pausadas} {pausadas === 1 ? 'pausada' : 'pausadas'}
            </span>
          </div>
          <ul className="space-y-3" aria-label="Lista de automatizaciones">
            {reglas?.map((r) => (
              <li key={r.id} className="dashboard-card p-4">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-foreground">{r.nombre}</h3>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-2xs font-semibold ${
                          r.activa
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            r.activa ? 'bg-emerald-500' : 'bg-muted-foreground/60'
                          }`}
                          aria-hidden
                        />
                        {r.activa ? 'Activa' : 'Pausada'}
                      </span>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-muted-foreground">
                        Prioridad {r.prioridad}
                      </span>
                    </div>
                    <ol className="flex flex-wrap items-center gap-1.5" aria-label="Flujo de la regla">
                      <li className="min-w-0">
                        <span
                          className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-brand-500/25 bg-brand-600/10 px-2.5 py-1.5 text-xs font-medium text-brand-800 dark:text-brand-200 sm:max-w-xs"
                          title={resumenDisparador(r.disparador)}
                        >
                          <MessageSquare className="h-3.5 w-3.5 shrink-0" aria-hidden />
                          <span className="min-w-0 truncate">{resumenDisparadorChip(r.disparador)}</span>
                        </span>
                      </li>
                      {r.acciones.map((a, i) => {
                        const chip = chipAccion(a)
                        const Icono = chip.Icono
                        return (
                          <Fragment key={i}>
                            <li aria-hidden className="text-muted-foreground">
                              <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                            </li>
                            <li className="min-w-0">
                              <span
                                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-border bg-muted/30 px-2.5 py-1.5 text-xs text-foreground sm:max-w-xs"
                                title={resumenAccion(a)}
                              >
                                <Icono className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
                                <span className="min-w-0 truncate">
                                  <span className="font-medium">{chip.etiqueta}</span>
                                  {chip.detalle ? ` · ${chip.detalle}` : ''}
                                </span>
                              </span>
                            </li>
                          </Fragment>
                        )
                      })}
                    </ol>
                  </div>
                  <div className="flex w-full flex-wrap gap-1.5 lg:w-auto lg:shrink-0">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setForm(formDesdeRegla(r))}
                      disabled={!!form}
                      className={`${BOTON_TACTIL} flex-1 sm:flex-none`}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden /> Editar
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => alternar(r)}
                      className={`${BOTON_TACTIL} flex-1 sm:flex-none`}
                    >
                      <Power className="h-3.5 w-3.5" aria-hidden /> {r.activa ? 'Desactivar' : 'Activar'}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => borrar(r)}
                      className={`${BOTON_TACTIL} ${BOTON_PELIGRO} flex-1 sm:flex-none`}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden /> Borrar
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
