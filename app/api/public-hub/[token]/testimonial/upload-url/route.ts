import { NextRequest, NextResponse } from 'next/server'
import { ipDe, limitar } from '@/lib/security/rate-limit'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { resolverFormacionHubPublica } from '@/lib/students/resenas-servidor'
import { BUCKET_CARRUSELES, EXT_POR_MIME, MAX_VIDEO, MIME_VIDEO, asegurarBucket } from '@/lib/carruseles/almacen'

export const runtime = 'nodejs'

const NO_ENCONTRADO = { error: 'Este enlace no está activo' }
const SIN_CACHE = { 'Cache-Control': 'no-store' }

// P5 — Subida directa del vídeo testimonio del alumno: valida tipo y tamaño y entrega una
// dirección de subida de un solo uso al almacén público (Vercel no admite cuerpos > ~4,5 MB).
// El navegador sube el archivo y luego lo registra en `/api/public-hub/[token]/testimonial`.
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const lim = limitar(`hub-video:${ipDe(req.headers)}`, 20, 10 * 60_000)
    if (!lim.ok) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Espera unos minutos.' },
        { status: 429, headers: { ...SIN_CACHE, 'Retry-After': String(lim.reintentarEnSeg) } }
      )
    }
    const { token } = await params
    const body = (await req.json().catch(() => ({}))) as { mime?: unknown; size?: unknown }
    if (typeof body.mime !== 'string' || !MIME_VIDEO.includes(body.mime)) {
      return NextResponse.json(
        { error: 'Formato no soportado (vídeo MP4, WEBM o MOV)' },
        { status: 400, headers: SIN_CACHE }
      )
    }
    const size = Number(body.size)
    if (!Number.isFinite(size) || size <= 0 || size > MAX_VIDEO) {
      return NextResponse.json(
        { error: 'El vídeo debe pesar entre 1 byte y 50 MB' },
        { status: 400, headers: SIN_CACHE }
      )
    }

    const sb = servicioFormaciones()
    const hub = await resolverFormacionHubPublica(sb, token)
    if (!hub.ok) {
      if (hub.status === 500) {
        return NextResponse.json(
          { error: 'No se pudo preparar la subida. Inténtalo de nuevo.' },
          { status: 500, headers: SIN_CACHE }
        )
      }
      return NextResponse.json(NO_ENCONTRADO, { status: 404, headers: SIN_CACHE })
    }
    const f = hub.formacion

    const fallo = await asegurarBucket(sb)
    if (fallo) {
      return NextResponse.json({ error: 'No se pudo preparar la subida' }, { status: 500, headers: SIN_CACHE })
    }
    const path = `students/${f.tenant_id}/${f.id}/${crypto.randomUUID()}.${EXT_POR_MIME[body.mime]}`
    const { data, error } = await sb.storage.from(BUCKET_CARRUSELES).createSignedUploadUrl(path)
    if (error || !data) {
      return NextResponse.json(
        { error: 'No se pudo preparar la subida. Inténtalo de nuevo.' },
        { status: 500, headers: SIN_CACHE }
      )
    }
    return NextResponse.json(
      {
        path,
        token: data.token,
        url: sb.storage.from(BUCKET_CARRUSELES).getPublicUrl(path).data.publicUrl,
      },
      { headers: SIN_CACHE }
    )
  } catch {
    return NextResponse.json(
      { error: 'No se pudo preparar la subida. Inténtalo de nuevo.' },
      { status: 500, headers: SIN_CACHE }
    )
  }
}
