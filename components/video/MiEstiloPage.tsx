'use client'

// «Mi estilo» a página completa: las 6 piezas a la vista (llenas o por llenar), con sus reglas, y las
// mismas acciones que el diálogo. Lo que se guarda vive en el navegador (lib/social/mi-estilo-store).

import Link from 'next/link'
import { Plus, Sparkles, X } from 'lucide-react'
import { useTenant } from '@/lib/tenant-context'
import { ORDEN_PIEZAS, TITULO_PIEZA } from '@/lib/social/reel-style'
import { quitarPieza, useMiEstilo } from '@/lib/social/mi-estilo-store'
import { AccionesMiEstilo } from '@/components/social/MiEstiloBar'
import { CabeceraPagina, ComoFunciona } from '@/components/video/SeccionVideo'

const PISTA: Record<(typeof ORDEN_PIEZAS)[number], string> = {
  hook: 'Lo que se dice en los 3 primeros segundos y cuándo entra la voz.',
  habla: 'Palabras por minuto, pausas y dónde cae el CTA.',
  estructura: 'Los bloques del guion con sus segundos.',
  montaje: 'Cada cuánto cambia el plano y cuántos cortes hay en el hook.',
  transiciones: 'Cortes secos, flashes o fundidos.',
  color: 'Clave, contraste, saturación y paleta.',
}

export function MiEstiloPage() {
  const tenant = useTenant()
  const estilo = useMiEstilo(tenant)
  const llenas = ORDEN_PIEZAS.filter((k) => estilo[k]).length
  const fuentes = new Set(ORDEN_PIEZAS.map((k) => estilo[k]?.fuente).filter(Boolean)).size
  return (
    <div className="space-y-6">
      <CabeceraPagina
        icon={Sparkles}
        titulo="Mi estilo"
        subtitulo={
          llenas
            ? `${llenas} de ${ORDEN_PIEZAS.length} piezas, sacadas de ${fuentes} ${fuentes === 1 ? 'vídeo' : 'vídeos'}. Se guardan en este navegador: para compartirlas, copia la guía.`
            : 'Tu guía de estilo, montada con lo mejor de cada vídeo que analices.'
        }
        acciones={llenas ? <AccionesMiEstilo tenant={tenant} estilo={estilo} /> : undefined}
      />
      <ComoFunciona
        pasos={[
          'En Rendimiento, pulsa «Analizar» en un vídeo que te haya funcionado y abre «Ver estilo».',
          'Guarda las piezas que quieras repetir: gancho, ritmo, montaje, color…',
          'Copia la guía para tu editor o úsala en los guiones que genera la app.',
        ]}
      />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {ORDEN_PIEZAS.map((k) => {
          const g = estilo[k]
          if (!g)
            return (
              <Link
                key={k}
                href={`/${tenant}/videos-cortos`}
                className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border p-4 text-center hover:border-brand-500/50 hover:bg-brand-500/5"
              >
                <Plus className="h-5 w-5 text-muted-foreground" />
                <p className="text-sm font-medium text-foreground">{TITULO_PIEZA[k]}</p>
                <p className="text-xs text-muted-foreground">{PISTA[k]}</p>
                <p className="text-3xs text-brand-400">Elegir de un vídeo →</p>
              </Link>
            )
          return (
            <div key={k} className="flex flex-col rounded-xl border border-border bg-card/60 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-3xs uppercase tracking-wide text-muted-foreground">{TITULO_PIEZA[k]}</p>
                  <p className="text-3xs text-muted-foreground">
                    De {g.fuente} · {g.pieza.origen === 'medido' ? 'medido' : 'estimado'} ({g.pieza.fuente})
                  </p>
                </div>
                <button
                  onClick={() => quitarPieza(tenant, k)}
                  className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label={`Quitar ${TITULO_PIEZA[k]}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-2 text-sm font-semibold text-foreground">{g.pieza.titular}</p>
              <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-muted-foreground">
                {g.pieza.reglas.map((r) => (
                  <li key={r}>{r}</li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>
    </div>
  )
}
