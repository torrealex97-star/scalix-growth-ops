'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { createClient } from '@/lib/supabase/client'
import {
  agendasPorReel,
  aperturaDe,
  clavesDeReel,
  enComun,
  primeraFrase,
  TEXTO_APERTURA,
  veAgendasPorReel,
  vecesLoNormal,
  type ReelMedible,
} from '@/lib/social/que-funciona'
import { cn, formatNumber } from '@/lib/utils'
import { leerTodas } from '@/lib/supabase/paginate'

const CON_VIDEO = (r: ReelMedible & { media_url: string | null }) => !!r.media_url

/** Agendas de los reels mejores. `undefined` mientras carga, si falla o si el rol no las ve; `null` si ningún enlace identifica un reel. */
export function useAgendasPorReel(tenantId: string, reels: ReelMedible[], rol: string | null | undefined) {
  const [agendas, setAgendas] = useState<Map<string, number> | null | undefined>(undefined)
  const mejores = useMemo(() => {
    const ids = new Set(enComun(reels).mejores)
    return reels.filter((r) => ids.has(r.id))
  }, [reels])
  const puede = veAgendasPorReel(rol)
  const clave = mejores.map((r) => r.id).join()
  useEffect(() => {
    if (!mejores.length || !puede) return
    const ctl = new AbortController()
    ;(async () => {
      const sb = createClient()
      const o = await leerTodas(() =>
        sb
          .from('contact_attributions')
          .select('contact_id, utm_content')
          .eq('tenant_id', tenantId)
          .in('utm_content', mejores.flatMap(clavesDeReel))
          .abortSignal(ctl.signal)
          .order('id')
      )
      if (ctl.signal.aborted || o.error) return
      const origenes = (o.data ?? []) as { contact_id: string; utm_content: string | null }[]
      if (!origenes.length) return setAgendas(null)
      const a = await leerTodas(() =>
        sb
          .from('appointments')
          .select('contact_id')
          .eq('tenant_id', tenantId)
          .in('contact_id', [...new Set(origenes.map((x) => x.contact_id))])
          .abortSignal(ctl.signal)
          .order('id')
      )
      if (ctl.signal.aborted || a.error) return
      setAgendas(agendasPorReel(mejores, origenes, new Set((a.data ?? []).map((x) => x.contact_id as string))))
    })()
    return () => ctl.abort()
    // La lista se vuelve a pedir solo si cambian los reels mejores, no en cada render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tenantId, clave, puede])
  return agendas
}

/** Lo que comparten los 10 mejores y el botón para leer los que faltan. */
export function EnComunDeReels({
  tenant,
  reels,
  agendas,
  puedeAnalizar,
  soloMejores,
  onVerMejores,
  onAnalizado,
}: {
  tenant: string
  reels: (ReelMedible & { media_url: string | null })[]
  agendas: Map<string, number> | null | undefined
  puedeAnalizar: boolean
  soloMejores: boolean
  onVerMejores: () => void
  onAnalizado: () => Promise<void>
}) {
  const c = useMemo(() => enComun(reels), [reels])
  const pendientes = reels.filter((r) => c.faltan.includes(r.id) && CON_VIDEO(r))
  const [progreso, setProgreso] = useState<{ hechos: number; total: number } | null>(null)
  const vivo = useRef(true)
  useEffect(() => {
    vivo.current = true
    return () => {
      vivo.current = false
    }
  }, [])

  // Uno a uno: cada reel descarga su vídeo y usa la IA. Al salir de la pantalla no se piden más.
  const analizar = async () => {
    let fallos = 0
    let motivo = ''
    for (let i = 0; i < pendientes.length && vivo.current; i++) {
      setProgreso({ hechos: i, total: pendientes.length })
      try {
        const res = await fetch(`/api/${tenant}/evergreen/instagram/transcribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mediaId: pendientes[i].id }),
        })
        if (!res.ok) {
          fallos++
          motivo = ((await res.json().catch(() => ({}))) as { error?: string }).error ?? ''
          // Tres seguidos desde el principio es la clave o el servicio, no los reels: no se insiste.
          if (fallos === 3 && i === 2) break
        }
      } catch {
        fallos++
      }
    }
    if (!vivo.current) return
    setProgreso(null)
    if (fallos) toast.error(`${fallos} reels no se pudieron analizar`, { description: motivo })
    else toast.success('Tus mejores reels ya están analizados')
    await onAnalizado()
  }

  if (!c.mejores.length) return null
  const partes = [
    c.apertura && `${c.apertura.n} ${TEXTO_APERTURA[c.apertura.tipo].frase}`,
    c.tema && `${c.tema.n} hablan de «${c.tema.texto}»`,
  ].filter(Boolean)
  const cuantos = c.mejores.length
  return (
    <section aria-label="Qué funciona" className="dashboard-card flex flex-wrap items-center gap-4 p-4">
      <div className="min-w-64 flex-1 text-sm">
        <p className="text-muted-foreground">
          {partes.length ? (
            <>
              <strong className="font-semibold text-foreground">
                Tus {cuantos} mejores reels tienen algo en común.
              </strong>{' '}
              {partes.join(' y ')}. Leído en {c.leidos} de {cuantos}.
            </>
          ) : c.leidos ? (
            <>
              <strong className="font-semibold text-foreground">Tus {cuantos} mejores reels no repiten patrón.</strong>{' '}
              Leídos {c.leidos} de {cuantos}.
            </>
          ) : (
            <>
              <strong className="font-semibold text-foreground">
                Aún no se ha leído ninguno de tus mejores reels.
              </strong>{' '}
              Al analizarlos verás qué comparten.
            </>
          )}
        </p>
        {agendas === null && (
          <p className="mt-1 text-xs text-muted-foreground">
            Agendas por reel: sin dato. Para medirlas, el enlace de cada reel debe llevar su código en{' '}
            <code>utm_content</code>.
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" aria-pressed={soloMejores} onClick={onVerMejores}>
          {soloMejores ? 'Ver todos' : `Ver los ${cuantos}`}
        </Button>
        {puedeAnalizar && pendientes.length > 0 && (
          <Button variant="outline" size="sm" disabled={!!progreso} onClick={() => void analizar()}>
            {progreso
              ? `Analizando ${progreso.hechos + 1} de ${progreso.total}…`
              : `Analizar los ${pendientes.length} que faltan`}
          </Button>
        )}
      </div>
    </section>
  )
}

/** Junto a cada reel: cuánto supera lo normal, cómo abre y las agendas que trajo, si se saben. */
export function SenalesDeReel({
  reel,
  veces,
  agendas,
}: {
  reel: ReelMedible
  veces: ReturnType<typeof vecesLoNormal>
  agendas: Map<string, number> | null | undefined
}) {
  const x = veces.get(reel.id)
  const apertura = aperturaDe(primeraFrase(reel))
  const n = agendas?.get(reel.id)
  if (x === undefined && !apertura && n === undefined) return null
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      {x !== undefined && (
        <span
          className={cn(
            'rounded-full px-2 py-0.5 font-medium',
            x >= 1.5 ? 'bg-emerald-500/10 text-emerald-400' : 'bg-muted text-muted-foreground'
          )}
        >
          {formatNumber(x, { maximumFractionDigits: 1 })}× lo normal
        </span>
      )}
      {apertura && (
        <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
          {TEXTO_APERTURA[apertura].corto}
        </span>
      )}
      {n !== undefined && (
        <span className="text-foreground">
          {formatNumber(n)} {n === 1 ? 'agenda' : 'agendas'}
        </span>
      )}
    </div>
  )
}
