'use client'

import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Pencil, Play, Plus, Power, Save, Trash2, Workflow, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { useTenant, useTenantId } from '@/lib/tenant-context'
import {
  CANALES_AUTOMATIZACION,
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

export default function AutomatizacionesTab() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const base = `/api/${tenant}/evergreen/conversaciones/automatizaciones`
  const [reglas, setReglas] = useState<ReglaApi[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sinMigracion, setSinMigracion] = useState(false)
  const [form, setForm] = useState<FormState | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [procesando, setProcesando] = useState(false)

  const cargar = useCallback(
    async (senal?: AbortSignal) => {
      const res = await fetch(base, { signal: senal })
      const body = await res.json().catch(() => ({}))
      if (senal?.aborted) return
      if (!res.ok) {
        setError(body.error ?? 'No se pudieron cargar las automatizaciones')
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
    cargar(ctrl.signal).catch((e) => {
      if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : 'No se pudieron cargar')
    })
    return () => ctrl.abort()
  }, [cargar])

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

  if (reglas === null && !error) return <Skeleton className="h-96 w-full" />
  if (error && reglas === null)
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    )
  if (sinMigracion)
    return (
      <div role="alert" className="dashboard-card p-4 text-sm text-muted-foreground">
        Las automatizaciones aún no están activas en la base de datos de esta subcuenta. Falta aplicar la migración de
        conversaciones (el código ya está desplegado; no se envía nada hasta que exista la tabla).
      </div>
    )

  return (
    <div className="space-y-4">
      <section className="dashboard-card space-y-3 p-4" aria-label="Automatizaciones de conversaciones">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
              <Workflow className="h-5 w-5 text-brand-400" aria-hidden /> Automatizaciones
            </h2>
            <p className="text-sm text-muted-foreground">
              Reglas deterministas para responder, etiquetar o programar seguimientos. Los mensajes salen por
              GoHighLevel; la API directa de Meta no se usa aquí.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" onClick={procesarEsperas} disabled={procesando}>
              {procesando ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              ) : (
                <Play className="h-4 w-4" aria-hidden />
              )}
              Procesar esperas ahora
            </Button>
            <Button type="button" size="sm" onClick={() => setForm(formVacio())} disabled={!!form}>
              <Plus className="h-4 w-4" aria-hidden /> Nueva automatización
            </Button>
          </div>
        </div>
        <ul className="list-disc space-y-1 pl-5 text-xs text-muted-foreground">
          <li>
            Se respeta la ventana de 24 h de Meta y la etiqueta <code>no-contactar</code>. Nunca se escribe en frío.
          </li>
          <li>
            Para <strong>comentario → DM</strong>, el workflow de GHL debe mandar <code>origen=comentario</code> y, si
            quieres separar publicaciones, <code>publicacion</code> en el webhook de mensajes.
          </li>
          <li>
            <strong>Seguimientos programados:</strong> una espera de 1 a 23 h desde que se programa, siempre dentro de
            las 24 h del último mensaje del lead. Solo se envían si hay mensaje del lead y la ventana sigue abierta:
            nunca en frío.
          </li>
          <li>
            Si el lead responde o una persona atiende antes del envío, el seguimiento se cancela. Límites por subcuenta:
            200 pendientes y 200 envíos al día; máximo 1 pendiente por conversación.
          </li>
          <li>
            Se procesan al recibir un mensaje de la subcuenta, en las pasadas diarias (09:00 y 21:00 UTC) o con
            «Procesar esperas ahora»; si la ventana se cerró, se omiten. Un envío trabado más de 5 min pasa a una
            persona y no se reintenta a ciegas.
          </li>
          <li>
            Variables disponibles en el mensaje: <code>{'{{nombre}}'}</code>, <code>{'{{negocio}}'}</code> y{' '}
            <code>{'{{enlace_agenda}}'}</code> (salen de la ficha del contacto y del guion del agente).
          </li>
        </ul>
      </section>

      {form && (
        <section className="dashboard-card space-y-4 p-4" aria-label="Editor de automatización">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-foreground">
              {form.id ? 'Editar automatización' : 'Nueva automatización'}
            </h3>
            <Button type="button" variant="ghost" size="sm" onClick={() => setForm(null)}>
              <X className="h-4 w-4" aria-hidden /> Cerrar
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
            <div className="grid gap-3 md:grid-cols-2">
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
              <div className="space-y-1">
                <Label htmlFor="auto-coincidencia">Coincidencia de la palabra</Label>
                <select
                  id="auto-coincidencia"
                  className={SELECT_CLASS}
                  value={form.coincidencia}
                  disabled={form.triggerTipo !== 'palabra_clave'}
                  onChange={(e) => setForm({ ...form, coincidencia: e.target.value as ModoCoincidencia })}
                >
                  <option value="contiene">Contiene la palabra</option>
                  <option value="exacta">El mensaje es exactamente esa palabra</option>
                </select>
              </div>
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
              <span className="text-sm font-medium text-foreground">Canales (ninguno marcado = cualquiera)</span>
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
                Canales disponibles en el motor: {CANALES_AUTOMATIZACION.join(', ')} (TikTok y WhatsApp salen por GHL).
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
            >
              <Plus className="h-4 w-4" aria-hidden /> Añadir acción
            </Button>
          </fieldset>

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setForm(null)} disabled={guardando}>
              Cancelar
            </Button>
            <Button type="button" onClick={guardar} disabled={guardando}>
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
        <EmptyState
          icon={Workflow}
          title="Todavía no hay automatizaciones"
          description="Crea una regla para responder con una palabra clave, un comentario o el primer mensaje, y etiquetar o programar seguimientos."
          action={
            <Button type="button" size="sm" onClick={() => setForm(formVacio())}>
              <Plus className="h-4 w-4" aria-hidden /> Nueva automatización
            </Button>
          }
        />
      )}

      {reglas && reglas.length > 0 && (
        <ul className="space-y-3" aria-label="Lista de automatizaciones">
          {reglas.map((r) => (
            <li key={r.id} className="dashboard-card space-y-2 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-foreground">{r.nombre}</h3>
                    <span
                      className={`rounded-full px-2 py-0.5 text-2xs font-semibold ${
                        r.activa ? 'bg-emerald-500/15 text-emerald-400' : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {r.activa ? 'Activa' : 'Inactiva'}
                    </span>
                    <span className="text-2xs text-muted-foreground">Prioridad {r.prioridad}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">{resumenDisparador(r.disparador)}</p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setForm(formDesdeRegla(r))}
                    disabled={!!form}
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden /> Editar
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={() => alternar(r)}>
                    <Power className="h-3.5 w-3.5" aria-hidden /> {r.activa ? 'Desactivar' : 'Activar'}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => borrar(r)}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden /> Borrar
                  </Button>
                </div>
              </div>
              <ol className="list-decimal space-y-0.5 pl-5 text-xs text-foreground">
                {r.acciones.map((a, i) => (
                  <li key={i}>{resumenAccion(a)}</li>
                ))}
              </ol>
            </li>
          ))}
        </ul>
      )}
      <p className="text-2xs text-muted-foreground">
        Subcuenta: {tenantId ? 'configurada' : 'sin identificar'} · Las reglas se guardan por subcuenta con historial de
        auditoría. Si editas una regla, el seguimiento pendiente usa la versión nueva; si quitas o mueves la espera, se
        omite. Si la desactivas o borras, tampoco se envía.
      </p>
    </div>
  )
}
