import { audioEnTrozos } from '@/components/content/audioDeVideo'
import { unirTrozos } from '@/lib/content/cortes'
import type { Palabra } from '@/lib/social/reel-style'

/** Vídeo local → cada palabra con su segundo. Solo sale del navegador la voz. */
export async function pedirPalabras(
  tenant: string,
  file: File,
  avisar: (texto: string) => void
): Promise<{ duracion: number; palabras: Palabra[] }> {
  avisar('Escuchando el vídeo…')
  const { duracion, trozos } = await audioEnTrozos(file)
  const medidos: { desde: number; palabras: Palabra[] }[] = []
  for (const [i, t] of trozos.entries()) {
    if (trozos.length > 1) avisar(`Escuchando el vídeo: parte ${i + 1} de ${trozos.length}…`)
    const r = await fetch(`/api/${tenant}/evergreen/contenido/palabras`, {
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
      body: t.wav,
    })
    const j = (await r.json().catch(() => ({}))) as { palabras?: Palabra[]; error?: string }
    if (!r.ok || !j.palabras) throw new Error(j.error || 'No se pudo transcribir el audio.')
    medidos.push({ desde: t.desde, palabras: j.palabras })
  }
  const palabras = unirTrozos(medidos)
  if (!palabras.length) throw new Error('No se oye a nadie hablando en este vídeo.')
  return { duracion, palabras }
}
