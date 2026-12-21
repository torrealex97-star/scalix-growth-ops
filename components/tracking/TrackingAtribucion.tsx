'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, Circle, Copy, KeyRound, Radar, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { AudienciasPanel } from '@/components/integrations/AudienciasPanel'
import { ConversionesPanel } from '@/components/integrations/ConversionesPanel'
import { TrackingSitesPanel } from '@/components/settings/TrackingSitesPanel'
import { formatNumber } from '@/lib/utils'
import type { EstadoConversiones } from '@/lib/conversiones/config'

type Luz = 'ok' | 'aviso' | 'off' | 'cargando'
type Site = { tracking_enabled: boolean; events24h: number }

const LUZ_TEXTO: Record<Luz, string> = {
  ok: 'Listo',
  aviso: 'Falta algo',
  off: 'Sin configurar',
  cargando: 'Comprobando…',
}

function Semaforo({ luz }: { luz: Luz }) {
  if (luz === 'ok') return <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden />
  if (luz === 'aviso') return <AlertTriangle className="h-4 w-4 text-amber-400" aria-hidden />
  return <Circle className="h-4 w-4 text-muted-foreground" aria-hidden />
}

function Resumen({ id, titulo, luz, detalle }: { id: string; titulo: string; luz: Luz; detalle: string }) {
  return (
    <a href={`#${id}`} className="rounded-lg border bg-card p-3 text-left transition-colors hover:border-brand-400/50">
      <p className="flex items-center gap-2 text-sm font-medium">
        <Semaforo luz={luz} />
        {titulo}
      </p>
      {/* El color nunca es el único dato: el texto dice lo mismo. */}
      <p className="mt-1 text-xs text-muted-foreground">
        {LUZ_TEXTO[luz]} · {detalle}
      </p>
    </a>
  )
}

function Seccion({
  id,
  numero,
  titulo,
  queEs,
  children,
}: {
  id: string
  numero: number
  titulo: string
  queEs: string
  children: React.ReactNode
}) {
  return (
    <section id={id} className="scroll-mt-6 space-y-3 rounded-xl border bg-card/40 p-4 sm:p-5">
      <header>
        <h2 className="text-lg font-semibold">
          {numero}. {titulo}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{queEs}</p>
      </header>
      {children}
    </section>
  )
}

/** 64 hex aleatorios generados en el navegador: la clave no pasa por ningún servidor hasta guardarla. */
function generarClave(): string {
  const b = new Uint8Array(32)
  crypto.getRandomValues(b)
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

function ClaveServidor({ tenant }: { tenant: string }) {
  const [valor, setValor] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [guardada, setGuardada] = useState<boolean | null>(null)
  const [version, setVersion] = useState(0)
  const [errorLectura, setErrorLectura] = useState(false)

  // Solo se consulta SI hay una clave (nunca su valor): el endpoint de ajustes enmascara los secretos.
  useEffect(() => {
    const cancelar = new AbortController()
    fetch(`/api/${tenant}/evergreen/settings/integraciones`, { signal: cancelar.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error('lectura')
        const j = (await r.json()) as { state?: Record<string, { source: string }> }
        setGuardada((j.state?.TRACKING_INGEST_KEY?.source ?? 'none') !== 'none')
        setErrorLectura(false)
      })
      .catch((e: unknown) => {
        if (e instanceof DOMException && e.name === 'AbortError') return
        setErrorLectura(true)
      })
    return () => cancelar.abort()
  }, [tenant, version])

  const guardar = useCallback(async () => {
    const v = valor.trim()
    if (v.length < 24) {
      toast.error('La clave debe tener al menos 24 caracteres. Usa «Generar».')
      return
    }
    setGuardando(true)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/settings/integraciones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates: { TRACKING_INGEST_KEY: v } }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j?.error ?? 'No se pudo guardar')
      toast.success('Clave guardada. Pégala idéntica en la herramienta que envía los eventos.')
      setValor('')
      setVersion((x) => x + 1)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo guardar')
    } finally {
      setGuardando(false)
    }
  }, [valor, tenant])

  return (
    <div className="space-y-3 text-sm">
      <div className="rounded-md border border-dashed p-3 text-xs text-muted-foreground">
        <p className="font-medium text-foreground">En una frase</p>
        <p className="mt-1">
          Es una contraseña que inventas tú. Solo la necesitas si <strong>otra herramienta</strong> (n8n, Make, tu
          propio servidor) va a <strong>enviar eventos a la app</strong>. El píxel de tus páginas (bloque 1) y las
          plataformas (bloque 2) <strong>no la usan</strong>: si no usas herramientas externas, ignora este bloque.
        </p>
        <p className="mt-2 font-medium text-foreground">Cómo se usa</p>
        <ol className="mt-1 list-decimal space-y-0.5 pl-4">
          <li>Pulsa «Generar» y «Guardar» (se guarda cifrada y ya no se vuelve a mostrar).</li>
          <li>
            En la herramienta externa, haz un POST a <code>/api/{tenant}/evergreen/tracking/events</code> con la
            cabecera <code>Authorization: Bearer &lt;la misma clave&gt;</code>.
          </li>
          <li>Si el envío devuelve 401, las dos claves no son idénticas: vuelve a pegarla.</li>
        </ol>
      </div>

      <p className="flex items-center gap-1.5 text-xs">
        {guardada === null ? (
          <Circle className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
        ) : guardada ? (
          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden />
        ) : (
          <Circle className="h-3.5 w-3.5 text-muted-foreground" aria-hidden />
        )}
        <span>
          {errorLectura
            ? 'No se pudo comprobar si hay una clave guardada.'
            : guardada === null
              ? 'Comprobando…'
              : guardada
                ? 'Hay una clave guardada (por seguridad no se muestra).'
                : 'Sin clave: ninguna herramienta externa puede enviar eventos (el píxel sigue funcionando).'}
        </span>
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="text"
          autoComplete="off"
          data-lpignore="true"
          className="max-w-md font-mono text-xs"
          placeholder="Pulsa «Generar» o pega la tuya"
          value={valor}
          onChange={(e) => setValor(e.target.value)}
          aria-label="Clave de servidor"
        />
        <Button type="button" size="sm" variant="outline" onClick={() => setValor(generarClave())}>
          <RefreshCw className="mr-2 h-3.5 w-3.5" aria-hidden />
          Generar
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!valor}
          onClick={() => {
            void navigator.clipboard.writeText(valor).then(
              () => toast.success('Copiada'),
              () => toast.error('No se pudo copiar')
            )
          }}
        >
          <Copy className="mr-2 h-3.5 w-3.5" aria-hidden />
          Copiar
        </Button>
        <Button type="button" size="sm" onClick={() => void guardar()} disabled={guardando || !valor.trim()}>
          Guardar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        Copia la clave ANTES de guardar: después queda cifrada y no se puede volver a ver (solo sustituir por otra).
      </p>
    </div>
  )
}

/**
 * Pantalla única de Integraciones → Tracking y atribución. Reúne lo que antes estaba repartido entre Data Health
 * (píxel propio), la ficha de Integraciones (clave de servidor) y los paneles de conversiones y audiencias.
 * Todo se carga solo al abrir la pantalla y las peticiones se cancelan al salir.
 */
export function TrackingAtribucion({ tenant }: { tenant: string }) {
  const base = `/${tenant}/settings/integraciones`
  const [conv, setConv] = useState<EstadoConversiones | null | undefined>(undefined)
  const [sites, setSites] = useState<Site[] | null | undefined>(undefined)
  const [aud, setAud] = useState<{ activo: boolean; listas: number } | null | undefined>(undefined)
  const [clave, setClave] = useState<boolean | null | undefined>(undefined)

  useEffect(() => {
    const cancelar = new AbortController()
    const get = async <T,>(url: string): Promise<T | null> => {
      try {
        const r = await fetch(url, { signal: cancelar.signal })
        return r.ok ? ((await r.json()) as T) : null
      } catch {
        return null
      }
    }
    void get<{ estado: EstadoConversiones }>(`/api/${tenant}/evergreen/settings/integraciones/conversiones`).then(
      (j) => {
        if (!cancelar.signal.aborted) setConv(j?.estado ?? null)
      }
    )
    void get<{ sites: Site[] }>(`/api/${tenant}/evergreen/tracking/sites`).then((j) => {
      if (!cancelar.signal.aborted) setSites(j?.sites ?? null)
    })
    void get<{ state?: Record<string, { source: string }> }>(`/api/${tenant}/evergreen/settings/integraciones`).then(
      (j) => {
        if (!cancelar.signal.aborted) setClave(j ? (j.state?.TRACKING_INGEST_KEY?.source ?? 'none') !== 'none' : null)
      }
    )
    return () => cancelar.abort()
  }, [tenant])

  const luzPixel: Luz =
    sites === undefined
      ? 'cargando'
      : !sites || sites.length === 0
        ? 'off'
        : sites.some((s) => s.tracking_enabled && s.events24h > 0)
          ? 'ok'
          : 'aviso'
  const detallePixel =
    sites === undefined
      ? ''
      : sites === null
        ? 'no se pudo leer'
        : sites.length === 0
          ? 'crea tu primer sitio'
          : `${formatNumber(sites.reduce((n, s) => n + s.events24h, 0))} eventos en 24 h`

  const luzPlat = (p: 'meta' | 'tiktok' | 'google_ads'): { luz: Luz; detalle: string } => {
    if (conv === undefined) return { luz: 'cargando', detalle: '' }
    const d = conv?.destinos.find((x) => x.plataforma === p)
    if (!d) return { luz: 'off', detalle: 'sin dato' }
    if (!d.configurado) return { luz: 'off', detalle: `faltan ${d.faltan.length} clave(s)` }
    return d.habilitado
      ? { luz: 'ok', detalle: 'enviando eventos' }
      : { luz: 'aviso', detalle: 'configurado pero apagado' }
  }
  const meta = luzPlat('meta')
  const tt = luzPlat('tiktok')
  const gg = luzPlat('google_ads')
  const luzAud: Luz =
    aud === undefined
      ? 'cargando'
      : !aud
        ? 'off'
        : aud.activo && aud.listas > 0
          ? 'ok'
          : aud.listas > 0
            ? 'aviso'
            : 'off'

  return (
    <div className="space-y-6">
      <header>
        <div className="flex items-center gap-2">
          <Radar className="h-5 w-5 text-brand-400" aria-hidden />
          <h1 className="text-2xl font-bold">Tracking y atribución</h1>
        </div>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">
          Todo lo que mide y envía datos, en una sola pantalla: el píxel de tus páginas, el envío de conversiones a
          Meta, TikTok y Google Ads, las audiencias y la clave para herramientas externas.{' '}
          <Link href={base} className="underline underline-offset-2">
            Volver a Integraciones
          </Link>
        </p>
      </header>

      <nav aria-label="Estado del tracking" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        <Resumen id="pixel" titulo="1 · Píxel de tus páginas" luz={luzPixel} detalle={detallePixel} />
        <Resumen id="plataformas" titulo="2 · Meta" luz={meta.luz} detalle={meta.detalle} />
        <Resumen id="plataformas" titulo="2 · TikTok" luz={tt.luz} detalle={tt.detalle} />
        <Resumen id="plataformas" titulo="2 · Google Ads" luz={gg.luz} detalle={gg.detalle} />
        <Resumen
          id="audiencias"
          titulo="3 · Audiencias"
          luz={luzAud}
          detalle={
            aud === undefined
              ? ''
              : !aud
                ? 'sin dato'
                : `${aud.listas} lista(s) · ${aud.activo ? 'encendidas' : 'apagadas'}`
          }
        />
        <Resumen
          id="clave"
          titulo="4 · Clave de servidor (opcional)"
          luz={clave === undefined ? 'cargando' : clave ? 'ok' : 'off'}
          detalle={clave ? 'guardada' : 'solo si usas herramientas externas'}
        />
      </nav>

      <Seccion
        id="pixel"
        numero={1}
        titulo="Píxel de tus páginas"
        queEs="Un trocito de código que pegas en cualquier página (landing, VSL, embudo) para saber cuántas visitas tienes y de qué anuncio vienen. Crea un sitio, copia el código y pégalo en el <head> de la página."
      >
        <TrackingSitesPanel />
      </Seccion>

      <Seccion
        id="plataformas"
        numero={2}
        titulo="Meta, TikTok y Google Ads"
        queEs="Aquí la app envía a cada plataforma las conversiones (lead, agenda, compra…) desde el servidor, para que optimicen mejor aunque el navegador las bloquee. Cada plataforma necesita sus claves y un interruptor encendido."
      >
        <ul className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['meta', 'Meta: píxel y token'],
            ['tiktok', 'TikTok: píxel y token'],
            ['google_ads', 'Google Ads: cuenta y acción'],
            ['conversiones', 'Interruptor general y consentimiento'],
          ].map(([id, texto]) => (
            <li key={id}>
              <Link
                href={`${base}?abrir=${id}`}
                className="flex h-full items-center gap-2 rounded-md border p-2 text-xs transition-colors hover:border-brand-400/50"
              >
                <KeyRound className="h-3.5 w-3.5 shrink-0 text-brand-400" aria-hidden />
                {texto}
              </Link>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Cada enlace abre la ficha donde se escriben las claves y vuelve a esta pantalla al cerrar. Abajo ves el estado
          real y puedes probar un envío.
        </p>
        <ConversionesPanel tenant={tenant} />
      </Seccion>

      <Seccion
        id="audiencias"
        numero={3}
        titulo="Audiencias personalizadas"
        queEs="La app mantiene listas de personas (compradoras, asistieron sin comprar…) dentro de tus audiencias de Meta y Google Ads, para excluirlas o recuperarlas en los anuncios. Tú creas la audiencia vacía en la plataforma y aquí pegas su ID."
      >
        <AudienciasPanel tenant={tenant} onEstado={setAud} />
      </Seccion>

      <Seccion
        id="clave"
        numero={4}
        titulo="Clave de servidor (Ingest Key) — opcional"
        queEs="Una contraseña para que herramientas externas envíen eventos a la app. Si no usas ninguna, no hace falta."
      >
        <ClaveServidor tenant={tenant} />
      </Seccion>
    </div>
  )
}
