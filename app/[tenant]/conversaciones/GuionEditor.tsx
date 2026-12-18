'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { AlertTriangle, History, Wand2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatNumber } from '@/lib/utils'
import { avisosGuion, marcadoresPendientes, MAX_CARACTERES_GUION, tokensAprox } from '@/lib/conversaciones/guion'
import { datosDesdeGuion, renderizarPlantilla } from '@/lib/conversaciones/plantilla-guion'
import type { GuionAgente } from '@/lib/conversaciones/redactor'

// EDITOR DEL GUION DEL AGENTE. El texto es del propio tenant (la ruta lo lee y lo guarda por la sesión, nunca por el
// cuerpo). La plantilla se genera AQUÍ con los datos que el formulario tiene en pantalla: sin endpoint y sin guardar
// antes de cargarla. Lo que se escribe es un borrador hasta pulsar «Guardar guion».

type Version = { version: number; creadoEn: string; autorId: string | null; activa: boolean }
type Activa = { version: number; texto: string }

const fecha = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' })
const cuando = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : fecha.format(d)
}

export default function GuionEditor({ tenant, guion }: { tenant: string; guion: GuionAgente }) {
  const base = `/api/${tenant}/evergreen/conversaciones/agente/guion`
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [activa, setActiva] = useState<Activa | null>(null)
  const [versiones, setVersiones] = useState<Version[]>([])
  const [texto, setTexto] = useState('')
  const [ocupado, setOcupado] = useState(false)
  // Una sola petición viva a la vez: cualquier nueva cancela la anterior y el desmontaje cancela la última.
  const ctl = useRef<AbortController | null>(null)
  const nuevaSenal = useCallback(() => {
    ctl.current?.abort()
    ctl.current = new AbortController()
    return ctl.current.signal
  }, [])

  const cargar = useCallback(
    async (signal: AbortSignal) => {
      try {
        const res = await fetch(base, { signal })
        const body = await res.json().catch(() => ({}))
        if (signal.aborted) return
        if (!res.ok) {
          setError(body.error ?? 'No se pudo cargar el guion')
          return
        }
        setActiva(body.activa ?? null)
        setVersiones(Array.isArray(body.versiones) ? body.versiones : [])
        setTexto(body.activa?.texto ?? '')
        setError(null)
      } catch {
        if (!signal.aborted) setError('No se pudo cargar el guion')
      } finally {
        if (!signal.aborted) setCargando(false)
      }
    },
    [base]
  )

  useEffect(() => {
    void cargar(nuevaSenal())
    return () => ctl.current?.abort()
  }, [cargar, nuevaSenal])

  const guardado = activa?.texto ?? ''
  const sinGuardar = texto !== guardado
  const largo = texto.length
  const excede = largo > MAX_CARACTERES_GUION
  const avisos = avisosGuion(texto)
  const pendientes = [...new Set(marcadoresPendientes(texto))]

  function cargarPlantilla() {
    if (texto.trim() && !window.confirm('Esto reemplaza el texto del editor (aún sin guardar). ¿Continuar?')) return
    setTexto(renderizarPlantilla(datosDesdeGuion(guion)))
  }

  async function enviar(url: string, cuerpo: unknown, ok: string) {
    const signal = nuevaSenal()
    setOcupado(true)
    try {
      const res = await fetch(url, {
        method: url === base ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
        signal,
      })
      const body = await res.json().catch(() => ({}))
      if (signal.aborted) return
      if (!res.ok) throw new Error(body.error ?? 'No se pudo guardar el guion')
      toast.success(`${ok} (versión ${formatNumber(body.version)})`)
      // Recarga con un controlador propio: abortar el de esta petición dejaría `ocupado` activo para siempre.
      ctl.current = new AbortController()
      await cargar(ctl.current.signal)
    } catch (e) {
      if (!signal.aborted) toast.error(e instanceof Error ? e.message : 'No se pudo guardar el guion')
    } finally {
      if (!signal.aborted) setOcupado(false)
    }
  }

  function restaurar(v: number) {
    const aviso = sinGuardar ? ' Perderás los cambios sin guardar del editor.' : ''
    if (
      !window.confirm(
        `Se creará una versión nueva con el texto de la versión ${formatNumber(v)} y pasará a ser la activa.${aviso} ¿Continuar?`
      )
    )
      return
    void enviar(`${base}/restaurar`, { version: v }, 'Versión restaurada')
  }

  if (cargando) return <Skeleton className="h-72" />

  return (
    <section className="space-y-3 dashboard-card p-4" aria-label="Guion del agente">
      <div>
        <h2 className="text-sm font-semibold text-foreground">Guion del agente (texto completo)</h2>
        <p className="text-xs text-muted-foreground">
          Escribe o pega tu guion de setting. El agente lo sigue para el recorrido y el estilo, pero las reglas de
          seguridad (sin precios, sin datos de pago, un solo enlace, traspaso a una persona) mandan siempre. Sin guion
          propio usa los campos de arriba.
        </p>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-400">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={cargarPlantilla} disabled={ocupado}>
          <Wand2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          Cargar plantilla
        </Button>
        <span className="text-xs text-muted-foreground">
          Se rellena con los datos de esta subcuenta que ves arriba; lo que falte queda como «[COMPLETAR: …]».
        </span>
      </div>

      <textarea
        aria-label="Texto del guion"
        rows={16}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        spellCheck
        className="w-full rounded-lg border border-border bg-muted p-2 font-mono text-sm text-foreground"
      />

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span className={excede ? 'text-red-400' : undefined}>
          {formatNumber(largo)} / {formatNumber(MAX_CARACTERES_GUION)} caracteres · ≈ {formatNumber(tokensAprox(texto))}{' '}
          tokens
        </span>
        {sinGuardar ? <span className="text-amber-400">Cambios sin guardar</span> : null}
      </div>

      {pendientes.length > 0 ? (
        <p
          role="status"
          className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-400"
        >
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>
            Faltan por completar: {pendientes.join(' · ')}. Mientras queden, el agente no se puede activar y, si ya
            estaba activo, no responde.
          </span>
        </p>
      ) : null}

      {avisos.length > 0 ? (
        <ul className="space-y-1 rounded-md border border-border bg-muted/50 p-2 text-xs text-muted-foreground">
          {avisos.map((a) => (
            <li key={a}>• {a}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          onClick={() => void enviar(base, { texto }, 'Guion guardado')}
          disabled={ocupado || !sinGuardar || !texto.trim() || excede}
        >
          {ocupado ? 'Guardando…' : 'Guardar guion'}
        </Button>
        <Link href="?tab=agente" className="text-xs text-brand-400 underline">
          Probar en Agente de IA › Simulador (guarda antes de salir)
        </Link>
      </div>

      {versiones.length > 0 ? (
        <div className="space-y-1.5">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <History className="h-3.5 w-3.5" aria-hidden />
            Versiones (se conservan las {formatNumber(10)} últimas)
          </h3>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {versiones.map((v) => (
              <li key={v.version} className="flex items-center justify-between gap-2 p-2 text-xs">
                <span className="text-foreground">
                  Versión {formatNumber(v.version)}{' '}
                  <span className="text-muted-foreground">· {cuando(v.creadoEn)}</span>
                  {v.activa ? (
                    <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-400">activa</span>
                  ) : null}
                </span>
                {v.activa ? null : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => restaurar(v.version)}
                    disabled={ocupado}
                    aria-label={`Restaurar la versión ${formatNumber(v.version)}`}
                  >
                    Restaurar
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
