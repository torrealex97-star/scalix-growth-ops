'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { X } from 'lucide-react'
import { frasesParaLeer, segundosDeGuion } from '@/lib/content/pasos'
import { cn } from '@/lib/utils'

const VELOCIDADES = [
  { nombre: 'Lenta', factor: 1.35 },
  { nombre: 'Normal', factor: 1 },
  { nombre: 'Rápida', factor: 0.75 },
]
const LETRAS = [
  { nombre: 'Normal', clase: 'text-2xl' },
  { nombre: 'Grande', clase: 'text-4xl' },
  { nombre: 'Enorme', clase: 'text-5xl' },
]

function Ajuste({
  nombre,
  opciones,
  valor,
  onCambio,
}: {
  nombre: string
  opciones: { nombre: string }[]
  valor: number
  onCambio: (n: number) => void
}) {
  const boton = 'min-h-11 min-w-8 text-lg text-white/70 disabled:opacity-30'
  return (
    <div className="flex items-center gap-1 text-sm">
      <span className="text-white/70">{nombre}</span>
      <button
        className={boton}
        disabled={valor === 0}
        aria-label={`${nombre}: menos`}
        onClick={() => onCambio(valor - 1)}
      >
        −
      </button>
      <span className="font-semibold text-white" aria-live="polite">
        {opciones[valor].nombre}
      </span>
      <button
        className={boton}
        disabled={valor === opciones.length - 1}
        aria-label={`${nombre}: más`}
        onClick={() => onCambio(valor + 1)}
      >
        +
      </button>
    </div>
  )
}

/** El guion a pantalla completa para leerlo mientras se graba. Siempre negro: refleja menos y cansa menos la vista. */
export function LeerGuion({ guion, onCerrar }: { guion: string; onCerrar: () => void }) {
  const frases = useMemo(() => frasesParaLeer(guion), [guion])
  const [actual, setActual] = useState(0)
  const [leyendo, setLeyendo] = useState(false)
  const [velocidad, setVelocidad] = useState(1)
  const [letra, setLetra] = useState(1)
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const ultima = actual >= frases.length - 1

  useEffect(() => {
    if (!leyendo) return
    const t = setTimeout(
      () => (ultima ? setLeyendo(false) : setActual((n) => n + 1)),
      frases[actual].segundos * VELOCIDADES[velocidad].factor * 1000
    )
    return () => clearTimeout(t)
  }, [leyendo, actual, ultima, velocidad, frases])

  useEffect(() => {
    const quieto = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    refs.current[actual]?.scrollIntoView({ block: 'center', behavior: quieto ? 'auto' : 'smooth' })
  }, [actual, letra])

  // Que el móvil no se apague a media toma. Donde no se admite, no pasa nada.
  useEffect(() => {
    if (!leyendo) return
    let bloqueo: { release: () => Promise<void> } | null = null
    let vigente = true
    navigator.wakeLock
      ?.request('screen')
      .then((b) => {
        if (vigente) bloqueo = b
        else void b.release()
      })
      .catch(() => {})
    return () => {
      vigente = false
      void bloqueo?.release().catch(() => {})
    }
  }, [leyendo])

  const segundos = segundosDeGuion(guion)
  return (
    <DialogPrimitive.Root open onOpenChange={(o) => !o && onCerrar()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[60] flex flex-col bg-black text-white outline-none"
        >
          <header className="flex items-center justify-between px-5 pt-[max(1rem,env(safe-area-inset-top))] text-sm text-white/70">
            <DialogPrimitive.Close className="flex min-h-11 items-center gap-2">
              <X className="h-4 w-4" aria-hidden /> Salir
            </DialogPrimitive.Close>
            <DialogPrimitive.Title className="text-sm font-normal">
              {segundos ? `Unos ${Math.round(segundos * VELOCIDADES[velocidad].factor)} segundos` : 'Guion'}
            </DialogPrimitive.Title>
          </header>
          <div className="mx-auto min-h-0 w-full max-w-3xl flex-1 overflow-y-auto px-5 py-[30vh]">
            {frases.map((f, i) => (
              <button
                key={i}
                ref={(el) => {
                  refs.current[i] = el
                }}
                onClick={() => setActual(i)}
                aria-current={i === actual || undefined}
                className={cn(
                  'mb-10 block w-full text-left font-semibold leading-snug text-white transition-opacity motion-reduce:transition-none',
                  LETRAS[letra].clase,
                  i === actual ? 'opacity-100' : 'opacity-40'
                )}
              >
                {f.texto}
              </button>
            ))}
          </div>
          <footer className="shrink-0 border-t border-white/10 bg-neutral-900 px-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-2">
            <div className="mx-auto max-w-3xl space-y-2">
              <div className="flex flex-wrap justify-between gap-x-4">
                <Ajuste nombre="Velocidad" opciones={VELOCIDADES} valor={velocidad} onCambio={setVelocidad} />
                <Ajuste nombre="Letra" opciones={LETRAS} valor={letra} onCambio={setLetra} />
              </div>
              <button
                className="min-h-12 w-full rounded-xl bg-white font-semibold text-black"
                onClick={() => {
                  if (!leyendo && ultima) setActual(0)
                  setLeyendo((v) => !v)
                }}
              >
                {leyendo ? 'Pausar' : ultima && actual > 0 ? 'Volver a empezar' : actual ? 'Seguir' : 'Empezar'}
              </button>
            </div>
          </footer>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
