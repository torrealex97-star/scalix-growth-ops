'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  ArrowUpRight,
  Award,
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  FileText,
  Gift,
  LayoutTemplate,
  Library,
  Link2,
  LockKeyhole,
  MessageSquare,
  MonitorPlay,
  Star,
  Video,
  type LucideIcon,
} from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { BUCKET_CARRUSELES } from '@/lib/carruseles/almacen'

type RecursoHubPublico = {
  id: string
  tipo: string
  tipoEtiqueta: string
  titulo: string
  descripcion: string | null
  url: string
}

type EtapaHubPublica = {
  id: string | null
  nombre: string
  categoria: string | null
  recursos: RecursoHubPublico[]
}

type MiValoracion = { clase: number; profesor: number | null; comentario: string | null }

type ClaseHub = {
  id: string
  titulo: string
  tipo: string
  tipoEtiqueta: string
  modulo: string | null
  profesor: string | null
  fecha: string
  url: string | null
  miValoracion: MiValoracion | null
}

type InsigniaHub = { id: string; nombre: string; descripcion: string; ganada: boolean }

type MisionHub = { id: string; title: string; description: string | null; points: number; completada: boolean }

type GamificacionHubDatos = {
  puntos: number
  racha_actual: number
  racha_maxima: number
  insignias: InsigniaHub[]
  misiones: MisionHub[]
  optin: { alias: string } | null
  ranking_disponible: boolean
  ranking: {
    grupo: string
    posicion: number | null
    total: number
    filas: { alias: string; puntos: number; yo: boolean }[]
  } | null
}

type HitoHub = { clave: string; etiqueta: string; completado: boolean; achievedAt: string | null }

type SiguientePasoHub =
  | {
      tipo: 'recurso' | 'clase'
      clave: string
      titulo: string
      url: string
      id: string
      evento: 'recurso_abierto' | 'clase_abierta'
    }
  | { tipo: 'resultado'; clave: string; titulo: string; url: null; id: null; evento: null }

type DatosHub = {
  ok: true
  alumno: { nombre: string }
  formacion: {
    programa: string
    edicion: string | null
    cohorte: string | null
    fechaInicio: string | null
    plataforma: string
    enlaceAcceso: string | null
  }
  etapas: EtapaHubPublica[]
  clases: ClaseHub[]
  hitos: HitoHub[]
  siguientePaso: SiguientePasoHub | null
  gamificacion: GamificacionHubDatos | null
  resenas: { resena: ResenaHubDatos | null; video: VideoHubDatos | null }
  referido: ReferidoHubDatos | null
}

type ResenaHubDatos = {
  id: string
  status: string
  rating: number | null
  title: string | null
  body: string | null
  use_permission: boolean
  publish_landing: boolean
  submitted_at: string | null
}

type VideoHubDatos = {
  status: string
  video_url: string
  use_permission: boolean
  publish_landing: boolean
}

type ReferidoHubDatos = {
  codigo: string
  enlace: string | null
  recompensa_momento: string
  recompensa_descripcion: string | null
}

const MOMENTO_REFERIDO: Record<string, string> = {
  registro: 'Cuando tu contacto se registra',
  activo: 'Cuando tu contacto compra',
  pagado: 'Cuando se entrega la recompensa',
}

const ETIQUETA_VIDEO: Record<string, string> = {
  recibido: 'Recibido. Lo revisaremos antes de publicarlo.',
  aprobado: 'Aprobado',
  rechazado: 'No se publicará',
}

function TuOpinion({
  token,
  resena,
  video,
  onChanged,
}: {
  token: string
  resena: ResenaHubDatos | null
  video: VideoHubDatos | null
  onChanged: () => void
}) {
  const [rating, setRating] = useState(0)
  const [titulo, setTitulo] = useState('')
  const [texto, setTexto] = useState('')
  const [permiso, setPermiso] = useState(false)
  const [publicar, setPublicar] = useState(false)
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [enlace, setEnlace] = useState('')
  const [archivo, setArchivo] = useState<File | null>(null)
  const [videoPermiso, setVideoPermiso] = useState(false)
  const [videoPublicar, setVideoPublicar] = useState(false)
  const [videoError, setVideoError] = useState('')
  const [videoGuardando, setVideoGuardando] = useState(false)

  const enviarResena = async () => {
    setError('')
    if (rating < 1) {
      setError('Elige una nota de 1 a 5.')
      return
    }
    if (texto.trim().length < 10) {
      setError('Escribe al menos 10 caracteres en tu reseña.')
      return
    }
    setGuardando(true)
    try {
      const res = await fetch(`/api/public-hub/${encodeURIComponent(token)}/reviews`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating,
          title: titulo.trim() || null,
          body: texto.trim(),
          usePermission: permiso,
          publishLanding: permiso && publicar,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(j.error || 'No se pudo guardar tu reseña.')
        return
      }
      onChanged()
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  const enviarVideo = async () => {
    setVideoError('')
    if (!archivo && !enlace.trim()) {
      setVideoError('Elige un vídeo o pega un enlace.')
      return
    }
    if (!videoPermiso) {
      setVideoError('Marca el permiso de uso para enviar tu vídeo.')
      return
    }
    setVideoGuardando(true)
    try {
      let url = enlace.trim()
      if (archivo) {
        if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(archivo.type)) {
          setVideoError('Formato no soportado (vídeo MP4, WEBM o MOV).')
          return
        }
        if (archivo.size > 50 * 1024 * 1024) {
          setVideoError('El vídeo pesa más de 50 MB.')
          return
        }
        const r1 = await fetch(`/api/public-hub/${encodeURIComponent(token)}/testimonial/upload-url`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mime: archivo.type, size: archivo.size }),
        })
        const j1 = await r1.json().catch(() => ({}))
        if (!r1.ok) {
          setVideoError(j1.error || 'No se pudo preparar la subida.')
          return
        }
        const sb = createClient()
        const { error: upErr } = await sb.storage
          .from(BUCKET_CARRUSELES)
          .uploadToSignedUrl(j1.path, j1.token, archivo, { contentType: archivo.type })
        if (upErr) {
          setVideoError('No se pudo subir el vídeo. Inténtalo de nuevo.')
          return
        }
        url = j1.url
      }
      const res = await fetch(`/api/public-hub/${encodeURIComponent(token)}/testimonial`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          videoUrl: url,
          usePermission: videoPermiso,
          publishLanding: videoPermiso && videoPublicar,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setVideoError(j.error || 'No se pudo guardar tu vídeo.')
        return
      }
      setArchivo(null)
      setEnlace('')
      onChanged()
    } catch {
      setVideoError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setVideoGuardando(false)
    }
  }

  const quitarVideo = async () => {
    setVideoError('')
    setVideoGuardando(true)
    try {
      const res = await fetch(`/api/public-hub/${encodeURIComponent(token)}/testimonial`, { method: 'DELETE' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setVideoError(j.error || 'No se pudo quitar tu vídeo.')
        return
      }
      onChanged()
    } catch {
      setVideoError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setVideoGuardando(false)
    }
  }

  const puedeResponder = resena?.status === 'solicitada'
  const respondida = resena && !puedeResponder ? resena : null

  return (
    <section aria-labelledby="opinion-hub" className="rounded-2xl border border-border bg-card p-5 sm:p-7">
      <h2 id="opinion-hub" className="flex items-center gap-2 text-base font-semibold text-foreground">
        <MessageSquare className="h-5 w-5 text-brand-400" aria-hidden="true" /> Tu opinión
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Tu reseña escrita y tu vídeo testimonio se guardan por separado. Nada se publica sin tu permiso.
      </p>

      {puedeResponder && resena && (
        <div className="mt-4 rounded-lg border border-border bg-background p-4">
          <h3 className="text-sm font-semibold text-foreground">Cuéntanos cómo te fue</h3>
          <div className="mt-3 flex items-center gap-1" role="group" aria-label="Nota de 1 a 5">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setRating(n)}
                aria-label={`${n} de 5`}
                aria-pressed={rating === n}
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 sm:min-h-9 sm:min-w-9"
              >
                <Star
                  className={`h-5 w-5 ${n <= rating ? 'fill-brand-400 text-brand-400' : 'text-muted-foreground'}`}
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
          <label className="mt-3 block text-sm">
            <span className="text-xs text-muted-foreground">Título (opcional)</span>
            <input
              value={titulo}
              onChange={(e) => setTitulo(e.target.value)}
              maxLength={120}
              className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:text-sm"
            />
          </label>
          <label className="mt-3 block text-sm">
            <span className="text-xs text-muted-foreground">Tu reseña</span>
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              rows={4}
              maxLength={1500}
              className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:text-sm"
            />
          </label>
          <label className="mt-3 flex items-start gap-2 text-sm text-foreground">
            <input
              type="checkbox"
              checked={permiso}
              onChange={(e) => {
                setPermiso(e.target.checked)
                if (!e.target.checked) setPublicar(false)
              }}
              className="mt-0.5 h-4 w-4 accent-brand-600"
            />
            Doy permiso para usar mi reseña.
          </label>
          <label
            className={`mt-2 flex items-start gap-2 text-sm ${permiso ? 'text-foreground' : 'text-muted-foreground'}`}
          >
            <input
              type="checkbox"
              checked={publicar}
              disabled={!permiso}
              onChange={(e) => setPublicar(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand-600"
            />
            Se puede publicar en la página de la formación.
          </label>
          {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
          <button
            type="button"
            onClick={enviarResena}
            disabled={guardando}
            className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50"
          >
            {guardando ? 'Enviando…' : 'Enviar reseña'}
          </button>
        </div>
      )}

      {respondida && (
        <div className="mt-4 rounded-lg border border-border bg-background p-4">
          <p className="text-sm font-medium text-foreground">
            {respondida.status === 'recibida' && 'Gracias. Tu reseña está recibida y la revisaremos.'}
            {respondida.status === 'aprobada' && 'Tu reseña está aprobada.'}
            {respondida.status === 'rechazada' && 'Tu reseña no se publicará.'}
          </p>
          {respondida.rating !== null && (
            <p className="mt-1 text-xs text-muted-foreground">Nota: {respondida.rating} de 5</p>
          )}
          {respondida.body && (
            <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{respondida.body}</p>
          )}
        </div>
      )}

      <div className="mt-5 border-t border-border pt-5">
        <h3 className="text-sm font-semibold text-foreground">Vídeo testimonio</h3>
        {video ? (
          <div className="mt-2 rounded-lg border border-border bg-background p-4">
            <p className="text-sm font-medium text-foreground">{ETIQUETA_VIDEO[video.status] ?? video.status}</p>
            <a
              href={video.video_url}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-sm text-brand-400 hover:underline"
            >
              Ver mi vídeo <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            </a>
            <div>
              <button
                type="button"
                onClick={quitarVideo}
                disabled={videoGuardando}
                className="mt-1 inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-3 text-xs text-foreground sm:min-h-9"
              >
                {videoGuardando ? 'Quitando…' : 'Quitar mi vídeo'}
              </button>
            </div>
            {videoError && <p className="mt-2 text-xs text-red-400">{videoError}</p>}
          </div>
        ) : (
          <div className="mt-2">
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Sube un vídeo (MP4, WEBM o MOV · máx. 50 MB)</span>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
                className="mt-1 block min-h-11 w-full rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-xs file:text-primary-foreground"
              />
            </label>
            <label className="mt-3 block text-sm">
              <span className="text-xs text-muted-foreground">O pega un enlace https al vídeo</span>
              <input
                value={enlace}
                onChange={(e) => setEnlace(e.target.value)}
                placeholder="https://…"
                className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:text-sm"
              />
            </label>
            <label className="mt-3 flex items-start gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={videoPermiso}
                onChange={(e) => {
                  setVideoPermiso(e.target.checked)
                  if (!e.target.checked) setVideoPublicar(false)
                }}
                className="mt-0.5 h-4 w-4 accent-brand-600"
              />
              Doy permiso para usar mi vídeo.
            </label>
            <label
              className={`mt-2 flex items-start gap-2 text-sm ${videoPermiso ? 'text-foreground' : 'text-muted-foreground'}`}
            >
              <input
                type="checkbox"
                checked={videoPublicar}
                disabled={!videoPermiso}
                onChange={(e) => setVideoPublicar(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-brand-600"
              />
              Se puede publicar en la página de la formación.
            </label>
            {videoError && <p className="mt-2 text-xs text-red-400">{videoError}</p>}
            <button
              type="button"
              onClick={enviarVideo}
              disabled={videoGuardando}
              className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:opacity-50 sm:min-h-9"
            >
              {videoGuardando ? 'Enviando…' : 'Enviar vídeo'}
            </button>
          </div>
        )}
      </div>
    </section>
  )
}

function RecomiendaYGana({ referido }: { referido: ReferidoHubDatos }) {
  const [copiado, setCopiado] = useState(false)
  const copiar = async () => {
    if (!referido.enlace) return
    try {
      await navigator.clipboard.writeText(referido.enlace)
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2000)
    } catch {
      setCopiado(false)
    }
  }
  return (
    <section aria-labelledby="referido-hub" className="rounded-2xl border border-border bg-card p-5 sm:p-7">
      <h2 id="referido-hub" className="flex items-center gap-2 text-base font-semibold text-foreground">
        <Gift className="h-5 w-5 text-brand-400" aria-hidden="true" /> Recomienda y gana
      </h2>
      {referido.recompensa_descripcion && (
        <p className="mt-1 text-sm text-muted-foreground">{referido.recompensa_descripcion}</p>
      )}
      <p className="mt-1 text-xs text-muted-foreground">
        {MOMENTO_REFERIDO[referido.recompensa_momento] ?? 'Cuando tu contacto aprovecha la formación'}.
      </p>
      {referido.enlace ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-0 flex-1 text-sm">
            <span className="text-xs text-muted-foreground">Tu enlace</span>
            <input
              readOnly
              value={referido.enlace}
              onFocus={(e) => e.currentTarget.select()}
              className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground"
            />
          </label>
          <button
            type="button"
            onClick={copiar}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 sm:min-h-9"
          >
            {copiado ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            {copiado ? 'Copiado' : 'Copiar enlace'}
          </button>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          Tu código de referido es <span className="font-mono text-foreground">{referido.codigo}</span>. El equipo aún
          no ha configurado el enlace.
        </p>
      )}
    </section>
  )
}

function RankingGamificacion({
  token,
  g,
  onChanged,
}: {
  token: string
  g: GamificacionHubDatos
  onChanged: () => void
}) {
  const aliasGuardado = g.optin?.alias ?? ''
  const [alias, setAlias] = useState(aliasGuardado)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')

  // Mantiene el campo alineado con lo guardado (alias recortado tras guardar, vacío al salir).
  useEffect(() => {
    setAlias(aliasGuardado)
  }, [aliasGuardado])

  const enviar = async (optIn: boolean) => {
    setError('')
    if (optIn && !alias.trim()) {
      setError('Escribe un alias para el ranking.')
      return
    }
    setGuardando(true)
    try {
      const res = await fetch(`/api/public-hub/${encodeURIComponent(token)}/gamification`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optIn, alias: optIn ? alias.trim() : null }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(j.error || 'No se pudo guardar tu preferencia.')
        return
      }
      onChanged()
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  if (!g.ranking_disponible) return null

  return (
    <div className="mt-5 border-t border-border pt-5">
      <h3 className="text-sm font-semibold text-foreground">Ranking de tu cohorte (opcional)</h3>
      <p className="mt-1 text-xs text-muted-foreground">
        Participar es voluntario. Si entras, los demás solo verán tu alias; nunca tu nombre ni tu correo.
      </p>
      {g.optin && g.ranking && (
        <div className="mt-3">
          <p className="text-xs text-muted-foreground">
            {g.ranking.grupo}
            {g.ranking.posicion !== null ? ` · puesto ${g.ranking.posicion} de ${g.ranking.total}` : ''}
          </p>
          <div className="mt-2 overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <th className="px-3 py-2 font-medium">#</th>
                  <th className="px-3 py-2 font-medium">Alias</th>
                  <th className="px-3 py-2 text-right font-medium">Puntos</th>
                </tr>
              </thead>
              <tbody>
                {g.ranking.filas.map((f, i) => (
                  <tr key={`${f.alias}-${i}`} className={f.yo ? 'bg-brand-500/10' : ''}>
                    <td className="px-3 py-2 tabular-nums text-muted-foreground">{i + 1}</td>
                    <td className="px-3 py-2 text-foreground">
                      {f.alias}
                      {f.yo && <span className="ml-2 text-2xs text-brand-400">Tú</span>}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-foreground">{f.puntos}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="block text-sm">
          <span className="text-xs text-muted-foreground">Alias visible</span>
          <input
            value={alias}
            onChange={(e) => setAlias(e.target.value)}
            maxLength={40}
            placeholder="Tu alias"
            className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:w-56"
          />
        </label>
        <button
          type="button"
          onClick={() => enviar(true)}
          disabled={guardando}
          className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50 sm:min-h-9"
        >
          {guardando ? 'Guardando…' : g.optin ? 'Actualizar alias' : 'Entrar en el ranking'}
        </button>
        {g.optin && (
          <button
            type="button"
            onClick={() => enviar(false)}
            disabled={guardando}
            className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm text-foreground sm:min-h-9"
          >
            Salir del ranking
          </button>
        )}
      </div>
      {error && <p className="mt-2 text-xs text-red-400">{error}</p>}
    </div>
  )
}

function ValorarClase({
  token,
  clase,
  onGuardada,
}: {
  token: string
  clase: ClaseHub
  onGuardada: (id: string, valoracion: MiValoracion) => void
}) {
  const [abierta, setAbierta] = useState(false)
  const [claseNota, setClaseNota] = useState(String(clase.miValoracion?.clase ?? ''))
  const [profesorNota, setProfesorNota] = useState(
    clase.miValoracion?.profesor ? String(clase.miValoracion.profesor) : ''
  )
  const [comentario, setComentario] = useState(clase.miValoracion?.comentario ?? '')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState('')
  const [guardada, setGuardada] = useState(Boolean(clase.miValoracion))

  const enviar = async () => {
    setError('')
    const nota = Number(claseNota)
    if (!Number.isInteger(nota) || nota < 1 || nota > 5) {
      setError('Elige una nota para la clase.')
      return
    }
    setGuardando(true)
    try {
      const res = await fetch(`/api/public-hub/${encodeURIComponent(token)}/ratings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: clase.id,
          classRating: nota,
          teacherRating: profesorNota ? Number(profesorNota) : null,
          comment: comentario.trim() || null,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(j.error || 'No se pudo guardar la valoración.')
        return
      }
      const mia = j.miValoracion as MiValoracion
      onGuardada(clase.id, mia)
      setGuardada(true)
      setAbierta(false)
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <div className="mt-3 border-t border-border pt-3">
      {clase.miValoracion ? (
        <p className="text-xs text-muted-foreground">
          Tu valoración: clase {clase.miValoracion.clase}/5
          {clase.miValoracion.profesor ? ` · profesor ${clase.miValoracion.profesor}/5` : ''}
          {clase.miValoracion.comentario ? ` · «${clase.miValoracion.comentario}»` : ''}
        </p>
      ) : guardada ? (
        <p className="text-xs text-emerald-400">Valoración guardada. Gracias.</p>
      ) : null}
      {!abierta ? (
        <button
          type="button"
          onClick={() => setAbierta(true)}
          className="mt-2 inline-flex min-h-11 items-center rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9"
        >
          {clase.miValoracion ? 'Cambiar valoración' : 'Valorar clase'}
        </button>
      ) : (
        <div className="mt-2 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="text-xs text-muted-foreground">Nota de la clase (1-5)</span>
              <select
                value={claseNota}
                onChange={(e) => setClaseNota(e.target.value)}
                className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
              >
                <option value="">Elige nota</option>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n} / 5
                  </option>
                ))}
              </select>
            </label>
            {clase.profesor && (
              <label className="block text-sm">
                <span className="text-xs text-muted-foreground">Nota del profesor (opcional)</span>
                <select
                  value={profesorNota}
                  onChange={(e) => setProfesorNota(e.target.value)}
                  className="mt-1 min-h-11 w-full rounded-lg border border-border bg-card px-3 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
                >
                  <option value="">Sin puntuar</option>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} / 5
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          <label className="block text-sm">
            <span className="text-xs text-muted-foreground">Comentario (opcional)</span>
            <textarea
              value={comentario}
              onChange={(e) => setComentario(e.target.value)}
              maxLength={1000}
              rows={2}
              className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-base text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500"
            />
          </label>
          {error && <p className="text-xs text-red-400">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={enviar}
              disabled={guardando}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:opacity-50 sm:min-h-9"
            >
              {guardando ? 'Guardando…' : 'Guardar valoración'}
            </button>
            <button
              type="button"
              onClick={() => setAbierta(false)}
              className="inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm text-foreground sm:min-h-9"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

const ICONOS: Record<string, LucideIcon> = {
  plataforma: MonitorPlay,
  grabacion: Video,
  documento: FileText,
  plantilla: LayoutTemplate,
  biblioteca: Library,
  enlace: Link2,
}

function formatearFecha(fecha: string | null): string | null {
  if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null
  const d = new Date(`${fecha}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(
    d
  )
}

function SkeletonHub() {
  return (
    <div className="animate-pulse motion-reduce:animate-none space-y-6" aria-label="Cargando tus recursos">
      <div className="rounded-2xl border border-border bg-card p-5 sm:p-7">
        <div className="h-4 w-24 rounded bg-muted" />
        <div className="mt-3 h-8 w-56 max-w-full rounded bg-muted" />
        <div className="mt-3 h-4 w-72 max-w-full rounded bg-muted" />
        <div className="mt-5 h-11 w-52 rounded-lg bg-muted" />
      </div>
      <div className="space-y-3">
        <div className="h-4 w-32 rounded bg-muted" />
        <div className="h-20 rounded-xl border border-border bg-card" />
        <div className="h-20 rounded-xl border border-border bg-card" />
      </div>
    </div>
  )
}

export function HubAlumnoPublico({ token }: { token: string }) {
  const [datos, setDatos] = useState<DatosHub | null>(null)
  const [cargando, setCargando] = useState(true)
  const [noActivo, setNoActivo] = useState(false)
  const [error, setError] = useState(false)
  const [reintento, setReintento] = useState(0)

  const cargar = useCallback(
    async (signal?: AbortSignal) => {
      setCargando(true)
      setError(false)
      setNoActivo(false)
      try {
        const res = await fetch(`/api/public-hub/${encodeURIComponent(token)}`, { signal, cache: 'no-store' })
        if (res.status === 404) {
          setNoActivo(true)
          setDatos(null)
          return
        }
        if (!res.ok) throw new Error('error')
        const json = (await res.json()) as DatosHub
        setDatos(json)
      } catch (e) {
        if ((e as Error).name === 'AbortError') return
        setError(true)
      } finally {
        if (!signal?.aborted) setCargando(false)
      }
    },
    [token]
  )

  useEffect(() => {
    const ac = new AbortController()
    void cargar(ac.signal)
    return () => ac.abort()
  }, [cargar, reintento])

  // Avance automático: abrir un recurso o una clase marca su hito en el servidor (idempotente).
  const registrarAvance = (evento: 'recurso_abierto' | 'clase_abierta', id: string) => {
    void fetch(`/api/public-hub/${encodeURIComponent(token)}/progreso`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ evento, id }),
      keepalive: true,
    }).catch(() => {})
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
        {cargando ? (
          <SkeletonHub />
        ) : noActivo ? (
          <section className="rounded-2xl border border-border bg-card p-6 text-center sm:p-10">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
              <LockKeyhole className="h-5 w-5" aria-hidden="true" />
            </span>
            <h1 className="mt-4 text-xl font-semibold tracking-tight sm:text-2xl">Este enlace no está activo</h1>
            <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
              Puede que el acceso haya cambiado o que el enlace se haya renovado. Pide a tu equipo un enlace nuevo si
              crees que es un error.
            </p>
          </section>
        ) : error || !datos ? (
          <section role="alert" className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 sm:p-8">
            <h1 className="text-lg font-semibold">No se pudo cargar el hub</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Comprueba tu conexión y vuelve a intentarlo. No se ha mostrado nada a medias.
            </p>
            <button
              type="button"
              onClick={() => setReintento((n) => n + 1)}
              className="mt-4 inline-flex min-h-11 items-center justify-center rounded-lg border border-border bg-card px-4 text-sm font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              Reintentar
            </button>
          </section>
        ) : (
          <div className="space-y-8">
            <header className="rounded-2xl border border-border bg-card p-5 sm:p-7">
              <p className="text-xs font-medium uppercase tracking-wide text-brand-400">Hub privado</p>
              <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
                {datos.alumno.nombre}
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {datos.formacion.programa}
                {datos.formacion.edicion ? ` · ${datos.formacion.edicion}` : ''}
                {datos.formacion.cohorte ? ` · ${datos.formacion.cohorte}` : ''}
              </p>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                <span>Plataforma: {datos.formacion.plataforma}</span>
                {formatearFecha(datos.formacion.fechaInicio) && (
                  <span>Inicio: {formatearFecha(datos.formacion.fechaInicio)}</span>
                )}
              </div>
              {datos.formacion.enlaceAcceso && (
                <a
                  href={datos.formacion.enlaceAcceso}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 focus-visible:ring-offset-2 focus-visible:ring-offset-card sm:w-auto"
                >
                  Entrar a la plataforma <ExternalLink className="h-4 w-4" aria-hidden="true" />
                </a>
              )}
            </header>

            {datos.siguientePaso &&
              (() => {
                const paso = datos.siguientePaso
                return (
                  <section
                    aria-labelledby="siguiente-paso"
                    className="rounded-2xl border border-brand-500/40 bg-brand-500/10 p-5 sm:p-6"
                  >
                    <p className="text-xs font-medium uppercase tracking-wide text-brand-400">Tu siguiente paso</p>
                    <h2 id="siguiente-paso" className="mt-1 text-lg font-semibold text-foreground">
                      {paso.tipo === 'recurso'
                        ? `Abre «${paso.titulo}»`
                        : paso.tipo === 'clase'
                          ? `Entra en «${paso.titulo}»`
                          : 'Consigue tu primer resultado'}
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {paso.tipo === 'recurso'
                        ? 'Es el primer paso de tu formación. Al abrirlo queda registrado tu avance.'
                        : paso.tipo === 'clase'
                          ? 'Abre una clase para empezar a avanzar. Tu equipo verá que ya has entrado.'
                          : 'Cuando lo consigas, tu equipo lo marcará y lo verás aquí.'}
                    </p>
                    {paso.url && paso.id && paso.evento && (
                      <a
                        href={paso.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => registrarAvance(paso.evento, paso.id)}
                        className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 sm:w-auto"
                      >
                        Empezar ahora <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      </a>
                    )}
                  </section>
                )
              })()}

            {datos.etapas.length === 0 ? (
              <section className="rounded-2xl border border-dashed border-border bg-card/60 p-6 text-center sm:p-10">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-border bg-muted text-muted-foreground">
                  <BookOpen className="h-5 w-5" aria-hidden="true" />
                </span>
                <h2 className="mt-4 text-base font-semibold">Aún no hay recursos publicados</h2>
                <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
                  Tu equipo está preparando los materiales de tu formación. Aparecerán aquí en cuanto los publique.
                </p>
              </section>
            ) : (
              datos.etapas.map((etapa) => (
                <section key={etapa.id ?? 'general'} aria-labelledby={`etapa-${etapa.id ?? 'general'}`}>
                  <div className="mb-3 flex items-baseline justify-between gap-3">
                    <div>
                      <h2 id={`etapa-${etapa.id ?? 'general'}`} className="text-base font-semibold text-foreground">
                        {etapa.nombre}
                      </h2>
                      {etapa.categoria && <p className="mt-0.5 text-xs text-muted-foreground">{etapa.categoria}</p>}
                    </div>
                    <span className="shrink-0 text-2xs text-muted-foreground">
                      {etapa.recursos.length} {etapa.recursos.length === 1 ? 'recurso' : 'recursos'}
                    </span>
                  </div>
                  <ul className="space-y-3">
                    {etapa.recursos.map((recurso) => {
                      const Icono = ICONOS[recurso.tipo] ?? Link2
                      return (
                        <li key={recurso.id}>
                          <a
                            href={recurso.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => registrarAvance('recurso_abierto', recurso.id)}
                            className="group flex min-h-11 items-start gap-3 rounded-xl border border-border bg-card p-4 transition-colors hover:border-brand-500/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:items-center"
                          >
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-border bg-muted text-brand-400">
                              <Icono className="h-5 w-5" aria-hidden="true" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-medium text-foreground">{recurso.titulo}</span>
                                <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-3xs text-muted-foreground">
                                  {recurso.tipoEtiqueta}
                                </span>
                              </span>
                              {recurso.descripcion && (
                                <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">
                                  {recurso.descripcion}
                                </span>
                              )}
                            </span>
                            <ArrowUpRight
                              className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-brand-400 sm:mt-0"
                              aria-hidden="true"
                            />
                          </a>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              ))
            )}

            {datos.clases.length > 0 && (
              <section aria-labelledby="clases-hub">
                <div className="mb-3">
                  <h2 id="clases-hub" className="text-base font-semibold text-foreground">
                    Tus clases
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Valora cada clase y a su profesor. Tu nota ayuda a mejorar la formación.
                  </p>
                </div>
                <ul className="space-y-3">
                  {datos.clases.map((clase) => (
                    <li key={clase.id} className="rounded-xl border border-border bg-card p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-medium text-foreground">{clase.titulo}</span>
                            <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-3xs text-muted-foreground">
                              {clase.tipoEtiqueta}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {[clase.modulo, clase.profesor, formatearFecha(clase.fecha)].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        {clase.url && (
                          <a
                            href={clase.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => registrarAvance('clase_abierta', clase.id)}
                            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 sm:min-h-9"
                          >
                            Abrir clase <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                          </a>
                        )}
                      </div>
                      <ValorarClase
                        token={token}
                        clase={clase}
                        onGuardada={(id, valoracion) =>
                          setDatos((d) =>
                            d
                              ? {
                                  ...d,
                                  clases: d.clases.map((c) => (c.id === id ? { ...c, miValoracion: valoracion } : c)),
                                }
                              : d
                          )
                        }
                      />
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {datos.gamificacion && (
              <section aria-labelledby="puntos-hub" className="rounded-2xl border border-border bg-card p-5 sm:p-7">
                <h2 id="puntos-hub" className="flex items-center gap-2 text-base font-semibold text-foreground">
                  <Award className="h-5 w-5 text-brand-400" aria-hidden="true" /> Tus puntos
                </h2>
                <div className="mt-4 grid grid-cols-3 gap-3">
                  <div className="rounded-lg border border-border bg-background p-3">
                    <p className="text-2xs text-muted-foreground">Puntos</p>
                    <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">
                      {datos.gamificacion.puntos}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background p-3">
                    <p className="text-2xs text-muted-foreground">Racha actual</p>
                    <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">
                      {datos.gamificacion.racha_actual} {datos.gamificacion.racha_actual === 1 ? 'día' : 'días'}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-background p-3">
                    <p className="text-2xs text-muted-foreground">Mejor racha</p>
                    <p className="mt-0.5 text-xl font-semibold tabular-nums text-foreground">
                      {datos.gamificacion.racha_maxima} {datos.gamificacion.racha_maxima === 1 ? 'día' : 'días'}
                    </p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {datos.gamificacion.insignias.map((i) => (
                    <span
                      key={i.id}
                      title={i.descripcion}
                      className={`rounded-full border px-2.5 py-1 text-xs ${
                        i.ganada
                          ? 'border-brand-500/40 bg-brand-500/10 text-brand-300'
                          : 'border-border bg-muted text-muted-foreground'
                      }`}
                    >
                      {i.nombre}
                      {i.ganada ? '' : ' · pendiente'}
                    </span>
                  ))}
                </div>
                {datos.gamificacion.misiones.length > 0 && (
                  <div className="mt-5">
                    <h3 className="text-sm font-semibold text-foreground">Misiones</h3>
                    <ul className="mt-2 space-y-2">
                      {datos.gamificacion.misiones.map((m) => (
                        <li
                          key={m.id}
                          className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-border bg-background p-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-foreground">{m.title}</p>
                            {m.description && <p className="mt-0.5 text-xs text-muted-foreground">{m.description}</p>}
                          </div>
                          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                            +{m.points} pts · {m.completada ? 'Completada' : 'Pendiente'}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <RankingGamificacion
                  token={token}
                  g={datos.gamificacion}
                  onChanged={() => setReintento((n) => n + 1)}
                />
              </section>
            )}

            {(datos.resenas.resena || datos.resenas.video || datos.referido) && (
              <div className="grid gap-4 lg:grid-cols-2">
                {(datos.resenas.resena || datos.resenas.video) && (
                  <TuOpinion
                    token={token}
                    resena={datos.resenas.resena}
                    video={datos.resenas.video}
                    onChanged={() => setReintento((n) => n + 1)}
                  />
                )}
                {datos.referido && <RecomiendaYGana referido={datos.referido} />}
              </div>
            )}

            <footer className="flex items-center gap-2 border-t border-border pt-5 text-xs text-muted-foreground">
              <LockKeyhole className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              Enlace privado. No lo compartas con otras personas.
            </footer>
          </div>
        )}
      </div>
    </main>
  )
}
