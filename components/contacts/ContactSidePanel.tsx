'use client'

import { Pencil } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Contact, ContactAttribution } from '@/lib/types/database'
import type { Qualification } from '@/lib/qualification'
import { SIN_CANAL } from '@/lib/contacts/canal-alias'
import { formatDate } from '@/lib/utils'

const RESPUESTAS_A_LA_VISTA = 6

function Grupo({ titulo, extra, children }: { titulo: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{titulo}</h3>
        {extra}
      </div>
      {children}
    </section>
  )
}

/** Solo lo que hay: un campo vacío no ocupa sitio (todos siguen en «Información»). */
function Datos({ filas }: { filas: [string, string | null | undefined][] }) {
  return (
    <dl className="space-y-2">
      {filas
        .filter(([, v]) => v)
        .map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 text-sm">
            <dt className="shrink-0 text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words text-right font-medium text-foreground">{v}</dd>
          </div>
        ))}
    </dl>
  )
}

/** Lo que hay que saber de la persona mientras se mira o se escribe su actividad. */
export function ContactSidePanel({
  contact,
  atribucion,
  onEditar,
  onVerRespuestas,
}: {
  contact: Contact
  atribucion: ContactAttribution | null
  onEditar: (() => void) | null
  onVerRespuestas: () => void
}) {
  const respuestas = ((contact.qualification as Qualification | null)?.respuestas ?? []).filter((r) => r.a)
  const origen: [string, string | null | undefined][] = [
    ['Canal', contact.lead_channel || atribucion?.source || atribucion?.utm_source || SIN_CANAL],
    ['Campaña', atribucion?.utm_campaign],
    ['Anuncio', atribucion?.utm_content],
    ['Vídeo', contact.vsl_watch_pct != null ? `${Number(contact.vsl_watch_pct)} % visto` : null],
    ['Entró', contact.created_at ? formatDate(contact.created_at) : null],
  ]
  return (
    <aside aria-label="Datos del contacto" className="dashboard-card divide-y divide-border">
      <Grupo
        titulo="Contacto"
        extra={
          onEditar && (
            <button
              type="button"
              onClick={onEditar}
              aria-label="Editar los datos del contacto"
              className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )
        }
      >
        <Datos
          filas={[
            ['Teléfono', contact.phone],
            ['Email', contact.email],
            ['Instagram', contact.instagram],
            ['País', contact.country],
            ['Empresa', contact.company_name],
          ]}
        />
      </Grupo>
      {respuestas.length > 0 && (
        <Grupo
          titulo="Lo que respondió"
          extra={
            contact.qualification_updated_at && (
              <span className="text-xs text-muted-foreground">{formatDate(contact.qualification_updated_at)}</span>
            )
          }
        >
          {/* La pregunta entera encima: son frases largas y resumirlas cambiaría lo que se preguntó. */}
          <dl className="space-y-2.5">
            {respuestas.slice(0, RESPUESTAS_A_LA_VISTA).map((r, i) => (
              <div key={i}>
                <dt className="text-xs text-muted-foreground">{r.q}</dt>
                <dd className="whitespace-pre-wrap break-words text-sm font-medium text-foreground">{r.a}</dd>
              </div>
            ))}
          </dl>
          {respuestas.length > RESPUESTAS_A_LA_VISTA && (
            <button
              type="button"
              onClick={onVerRespuestas}
              className="mt-3 rounded-sm text-xs font-medium text-brand-400 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              Ver las {respuestas.length} respuestas
            </button>
          )}
        </Grupo>
      )}
      <Grupo titulo="De dónde viene">
        <Datos filas={origen} />
      </Grupo>
    </aside>
  )
}
