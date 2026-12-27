'use client'

import { useState } from 'react'
import { RefreshCw, X } from 'lucide-react'
import { toast } from 'sonner'
import { Estado } from '@/components/cobros/tabla'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { conWww, dominioVisible, estadoWeb, origenDe, webRepetida, type WebMedida } from '@/lib/tracking/sitios'
import { formatNumber } from '@/lib/utils'
import { pedir } from './guardar'
import { Apartado, Aviso, BotonCopiar, Ficha, FilaInterruptor } from './piezas'

const sitiosUrl = (tenant: string) => `/api/${tenant}/evergreen/tracking/sites`
const cuando = (iso: string) =>
  new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    new Date(iso)
  )

/** El código que se pega en la web. El píxel de Meta solo se añade con un ID numérico. */
function codigoDe(web: WebMedida, pixelMeta: string, soloCualificados: boolean) {
  const valido = /^\d{8,20}$/.test(pixelMeta)
  return `<script defer src="${window.location.origin}/tracker.js" data-site="${web.public_key}"${
    valido ? ` data-meta-pixel="${pixelMeta}"${soloCualificados ? ' data-meta-avisos="visitas"' : ''}` : ''
  }></script>`
}

export function FichaWeb({
  tenant,
  web,
  todas,
  pixelMeta,
  soloCualificados,
  onCambio,
}: {
  tenant: string
  web: WebMedida
  todas: WebMedida[]
  pixelMeta: string
  soloCualificados: boolean
  onCambio: () => Promise<void>
}) {
  const [nuevo, setNuevo] = useState('')
  const [nombre, setNombre] = useState(web.name)
  const [conMeta, setConMeta] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const repetida = webRepetida(web, todas)
  const estado = estadoWeb(web, todas)
  const conRuta = web.allowed_origins.filter((o) => origenDe(o) !== o)

  const cambiar = async (cambio: Record<string, unknown>, hecho: string) => {
    setOcupado(true)
    try {
      await pedir(sitiosUrl(tenant), 'PATCH', { id: web.id, ...cambio })
      toast.success(hecho)
      await onCambio()
      return true
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se ha podido guardar')
      return false
    } finally {
      setOcupado(false)
    }
  }
  const anadir = async () => {
    const o = origenDe(nuevo)
    if (!o) return void toast.error('Escribe un dominio, por ejemplo midominio.com')
    const lista = [...new Set([...web.allowed_origins, ...conWww(o)])]
    if (await cambiar({ allowed_origins: lista }, 'Dominio añadido')) setNuevo('')
  }
  const comprobar = async () => {
    setOcupado(true)
    await onCambio()
    setOcupado(false)
  }

  return (
    <Ficha titulo={web.name} queEs="Lo que se mide en esta web, en qué dominios y el código que lleva la página.">
      <Apartado>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1.5">
            <Estado tono={estado.tono}>{estado.texto}</Estado>
            <p className="text-xs text-muted-foreground">
              {web.lastEventAt ? `Última visita: ${cuando(web.lastEventAt)}` : 'Aún no ha llegado ninguna visita'}
              {web.events24h ? ` · ${formatNumber(web.events24h)} acciones en 24 h` : ''}
              {web.errors24h ? ` · ${formatNumber(web.errors24h)} rechazadas` : ''}
            </p>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => void comprobar()} disabled={ocupado}>
            <RefreshCw className={ocupado ? 'animate-spin' : ''} aria-hidden />
            Comprobar
          </Button>
        </div>
        {repetida && web.tracking_enabled && !web.events7d ? (
          <Aviso>
            Este dominio ya se mide con «{repetida.name}», que cuenta todas sus páginas. Esta sobra: puedes apagarla sin
            perder nada.
          </Aviso>
        ) : null}
        <FilaInterruptor
          titulo="Medir esta web"
          detalle="Apagada, el código sigue en tu página pero no se guarda nada."
          activo={web.tracking_enabled}
          disabled={ocupado}
          onCambiar={(v) => void cambiar({ tracking_enabled: v }, v ? 'Web encendida' : 'Web apagada')}
        />
      </Apartado>

      <Apartado titulo="Dominios">
        <p className="text-xs text-muted-foreground">
          Solo cuentan las visitas de estos dominios. Con el dominio basta: entran todas sus páginas.
        </p>
        {web.allowed_origins.length === 0 && <Aviso>Falta el dominio. Hasta que lo añadas no se cuenta nada.</Aviso>}
        <ul className="flex flex-wrap gap-2">
          {web.allowed_origins.map((o) => (
            <li key={o} className="inline-flex items-center rounded-md border border-border pl-2.5 text-sm">
              <span className="max-w-60 truncate">{dominioVisible(o)}</span>
              <button
                type="button"
                aria-label={`Quitar ${dominioVisible(o)}`}
                disabled={ocupado}
                onClick={() =>
                  void cambiar({ allowed_origins: web.allowed_origins.filter((x) => x !== o) }, 'Dominio quitado')
                }
                className="grid h-9 w-9 place-items-center rounded-md text-muted-foreground hover:text-foreground max-sm:h-10 max-sm:w-10"
              >
                <X className="h-3.5 w-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        {conRuta.length > 0 && (
          <div className="space-y-2">
            <Aviso>
              «{dominioVisible(conRuta[0])}» es una página, no un dominio, y así no se cuenta ninguna visita.
            </Aviso>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={ocupado}
              onClick={() =>
                void cambiar(
                  { allowed_origins: web.allowed_origins.map((o) => origenDe(o)).filter(Boolean) },
                  'Dominio corregido'
                )
              }
            >
              Dejar solo el dominio
            </Button>
          </div>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void anadir()
          }}
        >
          <Input
            value={nuevo}
            onChange={(e) => setNuevo(e.target.value)}
            placeholder="otrodominio.com"
            aria-label="Añadir un dominio"
            inputMode="url"
            autoCapitalize="none"
          />
          <Button type="submit" variant="outline" disabled={ocupado || !nuevo.trim()}>
            Añadir
          </Button>
        </form>
      </Apartado>

      <Apartado titulo="Código para tu web">
        <p className="text-xs text-muted-foreground">
          Pégalo una vez en el código de cabecera (&lt;head&gt;) de tu web o funnel. Es el mismo para todas las páginas.
        </p>
        <code className="block break-all rounded-md border border-border bg-foreground/[0.03] p-3 text-xs text-muted-foreground">
          {codigoDe(web, conMeta ? pixelMeta : '', soloCualificados)}
        </code>
        {pixelMeta ? (
          <label htmlFor="con-meta" className="flex cursor-pointer items-start gap-2.5 text-sm">
            <Checkbox id="con-meta" checked={conMeta} onCheckedChange={(c) => setConMeta(Boolean(c))} />
            <span>
              Cargar también el píxel de Meta
              <span className="mt-0.5 block text-xs text-muted-foreground">
                Solo si tu web no lo lleva ya. Pide antes el consentimiento de cookies.
              </span>
            </span>
          </label>
        ) : null}
        <BotonCopiar texto={codigoDe(web, conMeta ? pixelMeta : '', soloCualificados)}>Copiar código</BotonCopiar>
        <p className="text-xs text-muted-foreground">
          Después abre tu web en otra pestaña, vuelve aquí y pulsa «Comprobar»: tiene que aparecer tu visita.
        </p>
      </Apartado>

      <Apartado>
        <details>
          <summary className="cursor-pointer py-1 text-sm text-muted-foreground hover:text-foreground">
            Más opciones
          </summary>
          <div className="mt-3 space-y-4">
            <form
              className="space-y-1.5"
              onSubmit={(e) => {
                e.preventDefault()
                void cambiar({ name: nombre }, 'Nombre guardado')
              }}
            >
              <Label htmlFor="web-nombre">Nombre</Label>
              <div className="flex gap-2">
                <Input id="web-nombre" value={nombre} onChange={(e) => setNombre(e.target.value)} />
                <Button
                  type="submit"
                  variant="outline"
                  disabled={ocupado || !nombre.trim() || nombre.trim() === web.name}
                >
                  Guardar
                </Button>
              </div>
            </form>
            <FilaInterruptor
              titulo="Aceptar visitas de localhost"
              detalle="Para quien programa la web en su ordenador. En lo normal, apagado."
              activo={web.allow_localhost}
              disabled={ocupado}
              onCambiar={(v) => void cambiar({ allow_localhost: v }, 'Guardado')}
            />
          </div>
        </details>
      </Apartado>
    </Ficha>
  )
}

/** Alta: nombre y dominio. Lo demás (identificador, clave, www) sale solo. */
export function NuevaWeb({
  tenant,
  abierta,
  onCerrar,
  onCreada,
}: {
  tenant: string
  abierta: boolean
  onCerrar: () => void
  onCreada: (id: string) => Promise<void>
}) {
  const [dominio, setDominio] = useState('')
  const [nombre, setNombre] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [creando, setCreando] = useState(false)

  const crear = async () => {
    const o = origenDe(dominio)
    if (!o) return setError('Escribe un dominio, por ejemplo midominio.com')
    setCreando(true)
    setError(null)
    try {
      const j = await pedir<{ site: { id: string } }>(sitiosUrl(tenant), 'POST', {
        name: nombre.trim() || dominioVisible(o),
        allowed_origins: conWww(o),
      })
      setDominio('')
      setNombre('')
      await onCreada(j.site.id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se ha podido crear')
    } finally {
      setCreando(false)
    }
  }

  return (
    <Dialog open={abierta} onOpenChange={(v) => !v && onCerrar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Añadir una web</DialogTitle>
          <DialogDescription>Una por dominio, no por página. Después te doy el código para pegar.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault()
            void crear()
          }}
        >
          <div className="space-y-1.5">
            <Label htmlFor="nueva-dominio">Dominio</Label>
            <Input
              id="nueva-dominio"
              value={dominio}
              onChange={(e) => setDominio(e.target.value)}
              placeholder="midominio.com"
              inputMode="url"
              autoCapitalize="none"
              autoFocus
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="nueva-nombre">Nombre (opcional)</Label>
            <Input
              id="nueva-nombre"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Web principal"
            />
          </div>
          {error && <p className="text-sm text-[hsl(var(--mal))]">{error}</p>}
          <DialogFooter>
            <Button type="submit" disabled={creando || !dominio.trim()}>
              {creando ? 'Creando…' : 'Crear y ver el código'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
