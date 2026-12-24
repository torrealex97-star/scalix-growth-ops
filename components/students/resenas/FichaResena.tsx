'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import { Estado } from '@/components/cobros/tabla'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { ETIQUETAS_ESTADO_RESENA, ETIQUETAS_ESTADO_VIDEO, fechaCorta } from '@/lib/students/resenas'
import { Estrellas } from './Estrellas'
import { TONO_VIDEO, type AccionesResenas, type FilaResena } from './tipos'

const Bloque = ({ titulo, extra, children }: { titulo: string; extra?: ReactNode; children: ReactNode }) => (
  <section className="mt-6 border-t border-border pt-4">
    <div className="flex items-center justify-between gap-3">
      <h3 className="text-sm font-semibold text-foreground">{titulo}</h3>
      {extra}
    </div>
    {children}
  </section>
)

/** Aprobar, rechazar y publicar: lo mismo para una reseña que para un vídeo. */
function Moderar({
  aprobada,
  rechazada,
  permiso,
  publicada,
  ocupado,
  onAprobar,
  onRechazar,
  onPublicar,
}: {
  aprobada: boolean
  rechazada: boolean
  permiso: boolean
  publicada: boolean
  ocupado: boolean
  onAprobar: () => void
  onRechazar: () => void
  onPublicar: (v: boolean) => void
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {!aprobada && (
        <Button size="sm" className="min-h-11 sm:min-h-9" onClick={onAprobar} disabled={ocupado}>
          Aprobar
        </Button>
      )}
      {!rechazada && (
        <Button
          size="sm"
          variant="outline"
          className="min-h-11 text-red-400 sm:min-h-9"
          onClick={onRechazar}
          disabled={ocupado}
        >
          Rechazar
        </Button>
      )}
      {aprobada && (
        <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9">
          <input
            type="checkbox"
            checked={publicada}
            disabled={!permiso || ocupado}
            onChange={(e) => onPublicar(e.target.checked)}
            className="h-4 w-4 accent-brand-600"
          />
          <span className={permiso ? 'text-foreground' : 'text-muted-foreground'}>
            Publicar en tu página{!permiso && ' (falta su permiso)'}
          </span>
        </label>
      )}
    </div>
  )
}

/** Todo lo de un alumno: lo que ha escrito, sus vídeos y su enlace para traer gente. */
export function FichaResena({
  fila,
  origen,
  enlace,
  contacto,
  acciones,
  onCerrar,
}: {
  fila: FilaResena | null
  origen: string
  /** Enlace completo para recomendar, o `null` si falta la dirección o el código. */
  enlace: string | null
  contacto: string | null
  acciones: AccionesResenas
  onCerrar: () => void
}) {
  const r = fila?.resena
  const a = fila?.alumno
  return (
    <Sheet open={!!fila} onOpenChange={(o) => !o && onCerrar()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {fila && a && (
          <>
            <SheetHeader>
              <SheetTitle>{a.alumno}</SheetTitle>
              <SheetDescription>{[a.programa, a.cohorte].filter(Boolean).join(' · ')}</SheetDescription>
            </SheetHeader>
            {contacto && (
              <Link href={contacto} className="mt-2 inline-block text-sm text-brand-400 hover:underline">
                Ver su ficha completa
              </Link>
            )}

            <Bloque
              titulo="Reseñas escritas"
              extra={r && r.rating !== null ? <Estrellas nota={r.rating} /> : undefined}
            >
              {!r ? (
                <>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Aún no se la has pedido. Le aparecerá en su hub: no se le envía ningún mensaje.
                  </p>
                  <Button
                    size="sm"
                    className="mt-3 min-h-11 sm:min-h-9"
                    onClick={() => acciones.pedirResena(a)}
                    disabled={acciones.ocupado === `pedir:${a.formation_id}`}
                  >
                    Pedir reseña
                  </Button>
                </>
              ) : r.status === 'solicitada' ? (
                <>
                  <p className="mt-2 text-sm text-muted-foreground">
                    Pedida el {fechaCorta(r.requested_at)}
                    {r.milestone === 'manual' ? ', a mano' : ', sola al lograr su primer resultado'}. Si tarda, mándale
                    tú el enlace.
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-3 min-h-11 sm:min-h-9"
                    onClick={() => acciones.copiar(`${origen}/hub/${a.hub_token}`, 'Enlace del hub copiado')}
                  >
                    Copiar enlace del hub
                  </Button>
                </>
              ) : (
                <>
                  {r.title && <p className="mt-3 text-sm font-medium text-foreground">{r.title}</p>}
                  {r.body && <p className="mt-1 whitespace-pre-line text-sm text-foreground/90">{r.body}</p>}
                  <p className="mt-2 text-xs text-muted-foreground">
                    {ETIQUETAS_ESTADO_RESENA[r.status]}
                    {r.submitted_at ? ` · la envió el ${fechaCorta(r.submitted_at)}` : ''}
                    {r.use_permission ? ' · con permiso de uso' : ' · sin permiso de uso'}
                  </p>
                  <Moderar
                    aprobada={r.status === 'aprobada'}
                    rechazada={r.status === 'rechazada'}
                    permiso={r.use_permission}
                    publicada={r.publish_landing}
                    ocupado={acciones.ocupado === `resena:${r.id}`}
                    onAprobar={() => acciones.moderarResena(r, 'aprobada')}
                    onRechazar={() => acciones.moderarResena(r, 'rechazada')}
                    onPublicar={(v) => acciones.moderarResena(r, 'aprobada', v)}
                  />
                </>
              )}
            </Bloque>

            <Bloque titulo="Vídeos testimoniales">
              {fila.videos.length === 0 && <p className="mt-2 text-sm text-muted-foreground">No ha enviado ninguno.</p>}
              {fila.videos.map((v) => (
                <div key={v.id} className="mt-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <a
                      href={v.video_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-1.5 text-sm text-brand-400 hover:underline sm:min-h-9"
                    >
                      Abrir vídeo <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                    </a>
                    <Estado tono={TONO_VIDEO[v.status]}>{ETIQUETAS_ESTADO_VIDEO[v.status]}</Estado>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Enviado el {fechaCorta(v.submitted_at)}
                    {v.use_permission ? ' · con permiso de uso' : ' · sin permiso de uso'}
                  </p>
                  <Moderar
                    aprobada={v.status === 'aprobado'}
                    rechazada={v.status === 'rechazado'}
                    permiso={v.use_permission}
                    publicada={v.publish_landing}
                    ocupado={acciones.ocupado === `video:${v.id}`}
                    onAprobar={() => acciones.moderarVideo(v, 'aprobado')}
                    onRechazar={() => acciones.moderarVideo(v, 'rechazado')}
                    onPublicar={(p) => acciones.moderarVideo(v, 'aprobado', p)}
                  />
                </div>
              ))}
            </Bloque>

            <Bloque titulo="Su enlace para traer gente">
              <p className="mt-2 break-all font-mono text-xs text-muted-foreground">
                {enlace ?? (a.referral_code ? `Código ${a.referral_code}` : 'Sin código')}
              </p>
              {enlace ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-3 min-h-11 sm:min-h-9"
                  onClick={() => acciones.copiar(enlace, 'Enlace copiado')}
                >
                  Copiar enlace
                </Button>
              ) : (
                a.referral_code && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Para tener el enlace completo, pon la dirección en «Recompensa por traer a alguien».
                  </p>
                )
              )}
            </Bloque>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}
