'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { pedirPalabras } from '@/components/content/pedirPalabras'
import { leerTranscripcion, segmentosDePalabras, TIPOS_CLIP, type Clip, type Segmento } from '@/lib/content/clips'
import { minutoSegundo } from '@/lib/content/cortes'
import { createClient } from '@/lib/supabase/client'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import type { VideoCanal } from '@/lib/youtube/long-form'

/** De un vídeo largo salen piezas cortas: los momentos que se entienden solos, con su minuto. */
export function SacarClips({ video, onCerrar }: { video: VideoCanal; onCerrar: () => void }) {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const [texto, setTexto] = useState('')
  const [estado, setEstado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [clips, setClips] = useState<Clip[] | null>(null)
  const [creadas, setCreadas] = useState<Record<number, string>>({})
  const [creando, setCreando] = useState<number | null>(null)
  const archivo = useRef<HTMLInputElement>(null)

  const buscar = async (segmentos: Segmento[], duracion: number) => {
    setEstado('Buscando momentos que se entiendan solos…')
    const r = await fetch(`/api/${tenant}/evergreen/contenido/clips`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ segmentos, duracion }),
    })
    const j = (await r.json().catch(() => ({}))) as { clips?: Clip[]; error?: string }
    if (!r.ok || !j.clips) throw new Error(j.error || 'No se pudieron buscar los clips.')
    setCreadas({})
    setClips(j.clips)
  }
  const intentar = async (tarea: () => Promise<void>) => {
    setError(null)
    try {
      await tarea()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron buscar los clips.')
    } finally {
      setEstado(null)
    }
  }
  const conTexto = () =>
    intentar(async () => {
      const segs = leerTranscripcion(texto)
      if (segs.length < 3) throw new Error('No se ven los minutos. Copia la transcripción con su marca de tiempo.')
      await buscar(segs, video.duracionSeg)
    })
  const conArchivo = (f: File) =>
    intentar(async () => {
      const { palabras, duracion } = await pedirPalabras(tenant, f, setEstado)
      await buscar(segmentosDePalabras(palabras), duracion)
    })

  const crear = async (c: Clip, i: number) => {
    setCreando(i)
    const { data, error } = await createClient()
      .from('content_items')
      .insert({
        tenant_id: tenantId,
        title: c.frase,
        content_type: 'short',
        // Ya está dicho y grabado: lo que falta es cortarlo.
        status: 'grabado',
        script: c.texto,
        notes: `Clip de «${video.titulo}», ${minutoSegundo(c.desde)}–${minutoSegundo(c.hasta)}`,
        reference_reel_url: `https://www.youtube.com/watch?v=${video.id}&t=${Math.floor(c.desde)}s`,
        created_by: sesion?.userId ?? null,
        // El editor solo ve las piezas a su nombre.
        assigned_to: sesion?.rol === 'editor' ? sesion.userId : null,
      })
      .select('id')
      .single()
    setCreando(null)
    if (error || !data) return void toast.error('No se pudo crear la pieza', { description: error?.message })
    setCreadas((p) => ({ ...p, [i]: data.id as string }))
  }

  return (
    <Dialog open onOpenChange={(o) => !o && !estado && onCerrar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogTitle className="pr-6">Sacar clips</DialogTitle>
        <DialogDescription>{video.titulo}</DialogDescription>
        {clips ? (
          <div>
            <p className="text-sm font-semibold text-foreground">
              {clips.length === 0
                ? 'Ningún momento se entiende sin el resto del vídeo.'
                : clips.length === 1
                  ? '1 clip que se entiende solo'
                  : `${clips.length} clips que se entienden solos`}
            </p>
            <ul className="mt-2 divide-y divide-border border-t border-border">
              {clips.map((c, i) => (
                <li key={c.desde} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm">
                  <a
                    href={`https://www.youtube.com/watch?v=${video.id}&t=${Math.floor(c.desde)}s`}
                    target="_blank"
                    rel="noreferrer"
                    title="Verlo en YouTube"
                    className="w-24 shrink-0 tabular-nums text-muted-foreground underline-offset-2 hover:underline"
                  >
                    {minutoSegundo(c.desde)}–{minutoSegundo(c.hasta)}
                  </a>
                  <div className="min-w-48 flex-1">
                    <p className="text-foreground">«{c.frase}»</p>
                    <p className="text-xs text-muted-foreground">{TIPOS_CLIP[c.tipo]}</p>
                  </div>
                  {creadas[i] ? (
                    <Link
                      href={`/${tenant}/marketing/contenido?pieza=${creadas[i]}`}
                      className="text-sm font-medium text-emerald-700 underline-offset-2 hover:underline dark:text-emerald-400"
                    >
                      Ver la pieza
                    </Link>
                  ) : (
                    <Button variant="outline" size="sm" disabled={creando !== null} onClick={() => void crear(c, i)}>
                      Crear pieza
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => setClips(null)}>
              Volver a buscar
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <label htmlFor="transcripcion-larga" className="block text-sm text-muted-foreground">
              Pega la transcripción con sus minutos. En YouTube: abre la descripción del vídeo y pulsa «Mostrar
              transcripción».
            </label>
            <textarea
              id="transcripcion-larga"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={8}
              placeholder={'0:00 Hoy te cuento…\n0:12 El problema es…'}
              className="w-full rounded-lg border border-border bg-background p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/40"
            />
            <input
              ref={archivo}
              type="file"
              accept="video/*,audio/*"
              className="hidden"
              aria-label="Archivo del vídeo largo"
              onChange={(e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) void conArchivo(f)
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={!!estado || !texto.trim()} onClick={() => void conTexto()}>
                Buscar clips
              </Button>
              <Button size="sm" variant="outline" disabled={!!estado} onClick={() => archivo.current?.click()}>
                Usar el archivo del vídeo
              </Button>
            </div>
          </div>
        )}
        {estado && (
          <p role="status" className="text-sm text-muted-foreground">
            {estado}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  )
}
