'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Loader2, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatNumber } from '@/lib/utils'
import type { EstadoConversiones } from '@/lib/conversiones/config'
import type { Plataforma } from '@/lib/conversiones/catalogo'

type Evento = {
  id: string
  etiqueta: string
  descripcion: string
  conValor: boolean
  nombres: Record<Plataforma, { nombre: string; estandar: boolean }>
}
type Conteo = { aceptados: number; fallidos: number }
type Barrido = { enviados: number; fallidos: number; omitidos: number }
type Estado = {
  estado: EstadoConversiones
  eventos: Evento[]
  envios7d: Record<string, Conteo> | null
  barrido7d: Record<string, Barrido> | null
  erroresDestinosExtra: string[]
}
type ResultadoPrueba = {
  plataforma: string
  estado: 'enviado' | 'omitido' | 'fallido'
  motivo?: string
  error?: string
  detalle?: string
}

const NOMBRE: Record<Plataforma, string> = { meta: 'Meta', tiktok: 'TikTok', google_ads: 'Google Ads' }

const MOTIVOS: Record<string, string> = {
  destino_apagado_o_sin_configurar: 'La plataforma está apagada o le faltan claves.',
  falta_codigo_de_prueba: 'Falta el código de prueba (empieza por TEST).',
  sin_senal_de_emparejamiento: 'El contacto de prueba no trae señal para emparejar.',
  sin_accion_de_conversion: 'No hay acción de conversión configurada para ese evento en Google Ads.',
  google_no_admite_nombre_libre: 'Google Ads no admite un nombre libre: usa la acción de conversión.',
}

/**
 * Conversiones desde la app: estado de cada plataforma, envíos de prueba y barrido manual. Todo lo que muestra
 * viene del servidor; los valores secretos nunca llegan al navegador (solo los nombres de las claves que faltan).
 */
export function ConversionesPanel({ tenant }: { tenant: string }) {
  const [datos, setDatos] = useState<Estado | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [plataforma, setPlataforma] = useState<Plataforma>('meta')
  const [evento, setEvento] = useState('lead')
  const [codigo, setCodigo] = useState('')
  const [probando, setProbando] = useState(false)
  const [resultado, setResultado] = useState<ResultadoPrueba | null>(null)
  const [errorPrueba, setErrorPrueba] = useState<string | null>(null)
  const [barriendo, setBarriendo] = useState(false)
  const [resumen, setResumen] = useState<string | null>(null)

  useEffect(() => {
    const cancelar = new AbortController()
    fetch(`/api/${tenant}/evergreen/settings/integraciones/conversiones`, { signal: cancelar.signal })
      .then(async (r) => {
        const j = await r.json()
        if (!r.ok) throw new Error(j?.error ?? 'No se pudo cargar')
        setDatos(j as Estado)
        setError(null)
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setError(e instanceof Error ? e.message : 'No se pudo cargar')
      })
    return () => cancelar.abort()
  }, [tenant, version])

  const probar = useCallback(async () => {
    setProbando(true)
    setResultado(null)
    setErrorPrueba(null)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/settings/integraciones/conversiones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ plataforma, evento, testEventCode: codigo.trim() || undefined }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error ?? 'No se pudo enviar la prueba')
      setResultado(j.resultado as ResultadoPrueba)
    } catch (e) {
      setErrorPrueba(e instanceof Error ? e.message : 'No se pudo enviar la prueba')
    } finally {
      setProbando(false)
    }
  }, [tenant, plataforma, evento, codigo])

  const barrer = useCallback(async () => {
    setBarriendo(true)
    setResumen(null)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/cron/conversiones`, { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error ?? 'No se pudo ejecutar el barrido')
      setResumen(
        j.activo
          ? `Leídos ${formatNumber(j.leidos)} · pendientes ${formatNumber(j.pendientes)} · enviados ${formatNumber(j.enviados)} · fallidos ${formatNumber(j.fallidos)}${
              j.huecos?.length ? ` · avisos: ${j.huecos.join(' | ')}` : ''
            }`
          : 'El interruptor general está apagado: no se envía nada.'
      )
      setVersion((v) => v + 1)
    } catch (e) {
      setResumen(e instanceof Error ? e.message : 'No se pudo ejecutar el barrido')
    } finally {
      setBarriendo(false)
    }
  }, [tenant])

  if (error) {
    return (
      <section className="my-5 rounded-lg border p-3 text-sm">
        <p className="font-medium">Estado de las conversiones</p>
        <p className="mt-1 text-xs text-muted-foreground">No se pudo cargar: {error}</p>
      </section>
    )
  }
  if (!datos) {
    return (
      <section className="my-5 rounded-lg border p-3 text-sm">
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> Cargando el estado de las conversiones…
        </p>
      </section>
    )
  }

  const e = datos.estado
  const necesitaCodigo = plataforma !== 'google_ads'
  return (
    <section className="my-5 space-y-4 rounded-lg border p-3 text-sm">
      <div>
        <p className="font-medium">Estado de las conversiones</p>
        <p className="mt-1 flex items-center gap-1.5 text-xs">
          {e.emisorActivo ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden />
          ) : (
            <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-hidden />
          )}
          <span>
            Interruptor general: <strong>{e.emisorActivo ? 'ENCENDIDO' : 'apagado (no se envía nada)'}</strong> ·
            consentimiento: <strong>{e.consentimiento}</strong>
          </span>
        </p>
      </div>

      <ul className="space-y-2">
        {e.destinos.map((d) => {
          const b = datos.barrido7d?.[d.plataforma]
          const m = datos.envios7d?.[d.plataforma]
          return (
            <li key={d.plataforma} className="rounded-md border p-2 text-xs">
              <p className="font-medium text-foreground">
                {NOMBRE[d.plataforma]} ·{' '}
                {d.configurado ? (d.habilitado ? 'configurado y encendido' : 'configurado, apagado') : 'sin configurar'}
              </p>
              {d.faltan.length > 0 ? (
                <p className="mt-0.5 text-muted-foreground">Faltan: {d.faltan.join(', ')}</p>
              ) : null}
              <p className="mt-0.5 text-muted-foreground">
                Últimos 7 días:{' '}
                {b
                  ? `barrido ${formatNumber(b.enviados)} enviados, ${formatNumber(b.fallidos)} fallidos, ${formatNumber(b.omitidos)} omitidos`
                  : 'registro del barrido sin dato'}
                {m
                  ? ` · ingesta del píxel ${formatNumber(m.aceptados)} aceptados, ${formatNumber(m.fallidos)} fallidos`
                  : ''}
              </p>
            </li>
          )
        })}
      </ul>

      {e.googleSinAccion.length > 0 && e.destinos.find((d) => d.plataforma === 'google_ads')?.configurado ? (
        <p className="text-xs text-muted-foreground">
          Google Ads sin acción de conversión para: {e.googleSinAccion.join(', ')} (esos eventos no se envían allí).
        </p>
      ) : null}
      {datos.erroresDestinosExtra.length > 0 ? (
        <ul className="space-y-0.5 text-xs text-amber-400">
          {datos.erroresDestinosExtra.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      ) : null}

      <div className="space-y-2 border-t pt-3">
        <p className="font-medium">Enviar una prueba</p>
        <p className="text-xs text-muted-foreground">
          Usa un contacto ficticio. Meta y TikTok exigen el código TEST de su herramienta de eventos de prueba (así no
          cuenta en producción). Google Ads solo valida la petición. Funciona con el interruptor general apagado.
        </p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="conv-plataforma">Plataforma</Label>
            <select
              id="conv-plataforma"
              className="w-full rounded-md border border-border bg-transparent px-2 py-2 text-xs"
              value={plataforma}
              onChange={(ev) => setPlataforma(ev.target.value as Plataforma)}
            >
              {(Object.keys(NOMBRE) as Plataforma[]).map((p) => (
                <option key={p} value={p}>
                  {NOMBRE[p]}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="conv-evento">Evento</Label>
            <select
              id="conv-evento"
              className="w-full rounded-md border border-border bg-transparent px-2 py-2 text-xs"
              value={evento}
              onChange={(ev) => setEvento(ev.target.value)}
            >
              {datos.eventos.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.etiqueta} → {x.nombres[plataforma].nombre}
                  {x.nombres[plataforma].estandar ? '' : ' (personalizado)'}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="conv-codigo">Código de prueba</Label>
            <Input
              id="conv-codigo"
              placeholder={necesitaCodigo ? 'TEST12345' : 'No hace falta'}
              disabled={!necesitaCodigo}
              value={codigo}
              onChange={(ev) => setCodigo(ev.target.value)}
            />
          </div>
        </div>
        <Button type="button" size="sm" onClick={() => void probar()} disabled={probando}>
          {probando ? (
            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
          ) : (
            <Send className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          )}
          Enviar prueba
        </Button>
        {errorPrueba ? <p className="text-xs text-red-400">{errorPrueba}</p> : null}
        {resultado ? (
          <p className="text-xs">
            {resultado.estado === 'enviado' ? (
              <span className="text-emerald-400">
                Enviado{resultado.detalle ? ` · ${resultado.detalle}` : ''}. Compruébalo en su herramienta de eventos de
                prueba.
              </span>
            ) : resultado.estado === 'omitido' ? (
              <span className="text-amber-400">No se envió: {MOTIVOS[resultado.motivo ?? ''] ?? resultado.motivo}</span>
            ) : (
              <span className="text-red-400">Falló: {resultado.error}</span>
            )}
          </p>
        ) : null}
      </div>

      <div className="space-y-2 border-t pt-3">
        <p className="font-medium">Enviar los pendientes ahora</p>
        <p className="text-xs text-muted-foreground">
          El barrido diario envía los hechos que aún no se han enviado (lead, agenda, asistencia y venta). Aquí puedes
          lanzarlo a mano. Con el interruptor general apagado no hace nada.
        </p>
        <Button type="button" size="sm" variant="outline" onClick={() => void barrer()} disabled={barriendo}>
          {barriendo ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
          Ejecutar el barrido
        </Button>
        {resumen ? <p className="text-xs text-muted-foreground">{resumen}</p> : null}
      </div>
    </section>
  )
}
