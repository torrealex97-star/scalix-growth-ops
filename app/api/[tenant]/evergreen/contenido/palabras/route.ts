import { NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'
import { transcribeAudioDetallado } from '@/lib/ai/groq'
import { limpiarPalabras } from '@/lib/social/reel-style'

export const runtime = 'nodejs'
export const maxDuration = 60

const ROLES = ['admin', 'director', 'manager', 'marketing', 'editor']
/** Dos minutos de voz mono a 16 kHz son 3,8 MB; el servidor no admite más de 4,5. */
const MAX_BYTES = 4_400_000

// Un trozo de audio (WAV en el cuerpo) → cada palabra con su segundo. No guarda nada: los cortes los guarda la pieza.
export async function POST(req: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requireTenant(tenant)
  if ('error' in t) return t.error
  if (!t.role || !ROLES.includes(t.role)) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
  if (Number(req.headers.get('content-length')) > MAX_BYTES)
    return NextResponse.json({ error: 'Trozo de audio demasiado grande' }, { status: 413 })
  const buf = Buffer.from(await req.arrayBuffer())
  if (buf.byteLength > MAX_BYTES)
    return NextResponse.json({ error: 'Trozo de audio demasiado grande' }, { status: 413 })
  if (buf.byteLength <= 44 || buf.toString('latin1', 0, 4) !== 'RIFF')
    return NextResponse.json({ error: 'Falta el audio' }, { status: 400 })
  try {
    const clave = (await getTenantConfigWithFallback(t.tenantId)).GROQ_API_KEY
    const r = await transcribeAudioDetallado(buf, 'audio/wav', clave)
    return NextResponse.json({ palabras: limpiarPalabras(r.words) })
  } catch (e) {
    console.error('[contenido/palabras]', e instanceof Error ? e.message : e)
    const m = e instanceof Error ? e.message : ''
    const clave = /API Key|401|403/i.test(m)
    return NextResponse.json(
      {
        error: clave
          ? 'La clave de Groq falta o no es válida. Revísala en Configuración › Integraciones.'
          : 'No se pudo transcribir el audio. Inténtalo de nuevo en un momento.',
      },
      { status: clave ? 503 : 502 }
    )
  }
}
