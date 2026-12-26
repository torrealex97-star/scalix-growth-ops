'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Copy, Layers, Send, X } from 'lucide-react'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  fusionarEnEstilo,
  guiaMarkdown,
  ORDEN_PIEZAS,
  reglasParaGuion,
  TITULO_PIEZA,
  type MiEstilo,
} from '@/lib/social/reel-style'
import { leerMiEstilo, quitarPieza, restaurarMiEstilo, useMiEstilo, vaciarMiEstilo } from '@/lib/social/mi-estilo-store'
import { useSesion } from '@/lib/tenant-context'
import { MenuFila } from '@/components/cobros/tabla'

/** Quién puede cambiar el estilo de guiones: lo mismo que exige PUT /settings/ig-style. */
const PUEDEN_ENVIAR = ['admin', 'director']

const NOMBRE = 'Mi estilo'

function descargar(nombre: string, texto: string, tipo: string) {
  const url = URL.createObjectURL(new Blob([texto], { type: tipo }))
  const a = document.createElement('a')
  a.href = url
  a.download = nombre
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

const guiaJSON = (estilo: MiEstilo) =>
  JSON.stringify(
    {
      guia_de_estilo: NOMBRE,
      formato: '9:16',
      piezas: Object.fromEntries(
        ORDEN_PIEZAS.filter((k) => estilo[k]).map((k) => {
          const { pieza, fuente } = estilo[k]!
          return [
            k,
            {
              de: fuente,
              origen: pieza.origen,
              titular: pieza.titular,
              specs: Object.fromEntries(pieza.specs),
              reglas: pieza.reglas,
            },
          ]
        })
      ),
    },
    null,
    2
  )

/** Botones de la guía (copiar, JSON, enviar a guiones, vaciar): los mismos en el diálogo y en la página. */
export function AccionesMiEstilo({ tenant, estilo }: { tenant: string; estilo: MiEstilo }) {
  const [enviando, setEnviando] = useState(false)
  const sesion = useSesion()
  // Sin esto, marketing/manager pulsaban y recibían un error genérico: el servidor solo deja a admin/director.
  const puedeEnviar = !!sesion && (sesion.isSuperAdmin || PUEDEN_ENVIAR.includes(sesion.rol ?? ''))

  const vaciar = () => {
    const previo = leerMiEstilo(tenant)
    vaciarMiEstilo(tenant)
    toast('Mi estilo vaciado', { action: { label: 'Deshacer', onClick: () => restaurarMiEstilo(tenant, previo) } })
  }

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(guiaMarkdown(NOMBRE, estilo))
      toast.success('Guía copiada', { description: 'Pégala a tu editor o a ChatGPT/Claude como especificación.' })
    } catch {
      toast.error('El navegador no dejó copiar; descarga el Markdown.')
    }
  }

  const enviarAGuiones = async () => {
    const reglas = reglasParaGuion(estilo)
    if (!reglas) {
      toast.error('Guarda al menos el hook, el ritmo de habla o la estructura: son las piezas que afectan al guion.')
      return
    }
    setEnviando(true)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/settings/ig-style?key=ig_style_prompt`)
      const actual = await r.json()
      if (!r.ok) throw new Error(actual.error)
      const res = await fetch(`/api/${tenant}/evergreen/settings/ig-style`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'ig_style_prompt', prompt: fusionarEnEstilo(actual.prompt || '', reglas) }),
      })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error)
      toast.success('Reglas enviadas al estilo de guiones', {
        description: 'Los próximos guiones generados las respetarán. Reenviarlas sustituye las anteriores.',
      })
    } catch (e) {
      toast.error('No se pudieron enviar', { description: e instanceof Error ? e.message : '' })
    } finally {
      setEnviando(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        onClick={copiar}
        className="flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs text-primary-foreground hover:opacity-90"
      >
        <Copy className="h-3.5 w-3.5" /> Copiar guía
      </button>
      <button
        onClick={enviarAGuiones}
        disabled={enviando || !puedeEnviar}
        className="flex min-h-10 items-center gap-1.5 rounded-lg bg-muted px-3 text-xs text-foreground hover:bg-muted/70 disabled:cursor-not-allowed disabled:opacity-60"
        title={
          puedeEnviar
            ? 'Añade las reglas de hook, habla y estructura al estilo que usa el generador de guiones'
            : 'Solo admin o director pueden cambiar el estilo de guiones. Copia la guía y pásasela.'
        }
      >
        <Send className="h-3.5 w-3.5" /> Usar en los guiones
      </button>
      <MenuFila
        etiqueta="Más acciones de Mi estilo"
        acciones={[
          {
            texto: 'Descargar para otra herramienta (JSON)',
            onClick: () => descargar('mi-estilo.json', guiaJSON(estilo), 'application/json'),
          },
          { texto: 'Vaciar', peligro: true, onClick: vaciar },
        ]}
      />
    </div>
  )
}

/** Barra compacta + diálogo con la guía combinada de las piezas guardadas. */
export function MiEstiloBar({ tenant }: { tenant: string }) {
  const estilo = useMiEstilo(tenant)
  const [abierto, setAbierto] = useState(false)
  const n = ORDEN_PIEZAS.filter((k) => estilo[k]).length
  if (!n) return null

  return (
    <>
      <button
        onClick={() => setAbierto(true)}
        className="flex w-full items-center justify-between rounded-lg border border-brand-500/30 bg-brand-500/5 px-3 py-2 text-xs text-foreground hover:bg-brand-500/10"
      >
        <span className="flex items-center gap-2">
          <Layers className="h-3.5 w-3.5 text-brand-400" />
          Mi estilo: {n}/{ORDEN_PIEZAS.length} piezas de{' '}
          {new Set(ORDEN_PIEZAS.map((k) => estilo[k]?.fuente).filter(Boolean)).size} reel(s)
        </span>
        <span className="text-brand-400">Ver guía →</span>
      </button>
      <Dialog open={abierto} onOpenChange={setAbierto}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Mi estilo</DialogTitle>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            Una pieza por apartado, cada una sacada del reel que mejor la hace. Guarda una pieza nueva del mismo
            apartado y sustituye a la anterior.
          </p>
          <div className="space-y-2">
            {ORDEN_PIEZAS.map((k) => {
              const g = estilo[k]
              return (
                <div key={k} className="flex items-start justify-between gap-3 rounded-lg border border-border p-2.5">
                  <div className="min-w-0">
                    <p className="text-3xs uppercase tracking-wide text-muted-foreground">{TITULO_PIEZA[k]}</p>
                    {g ? (
                      <>
                        <p className="text-sm font-medium text-foreground">{g.pieza.titular}</p>
                        <p className="text-3xs text-muted-foreground">
                          De {g.fuente} · {g.pieza.origen === 'medido' ? 'medido' : 'estimado'} ({g.pieza.fuente})
                        </p>
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">Vacío: guárdalo desde el análisis de un reel.</p>
                    )}
                  </div>
                  {g && (
                    <button
                      onClick={() => quitarPieza(tenant, k)}
                      className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                      aria-label={`Quitar ${TITULO_PIEZA[k]}`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <div className="pt-1">
            <AccionesMiEstilo tenant={tenant} estilo={estilo} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
