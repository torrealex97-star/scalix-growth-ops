'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { Check, ClipboardCopy, ExternalLink, Mail, MessageSquare, Phone, UserPlus, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import {
  CANALES_CONTACTO,
  CANAL_CONTACTO_LABEL,
  ESTADOS_PROSPECTO,
  ESTADO_PROSPECTO_LABEL,
  PLATAFORMA_LABEL,
  TIPO_LABEL,
  enlaceWhatsapp,
  mensajeContactoColaborador,
  type CanalContacto,
  type EstadoProspecto,
  type PlataformaColab,
  type TipoColaborador,
} from '@/lib/colaboraciones/tipos'

export type ProspectoDetalleDatos = {
  id: string
  job_id: string | null
  plataforma: PlataformaColab
  tipo: TipoColaborador
  nombre: string
  handle: string | null
  url_perfil: string | null
  email: string | null
  telefono: string | null
  seguidores: number | null
  nicho: string | null
  pais: string | null
  ciudad: string | null
  bio: string | null
  estado: EstadoProspecto
  email_origen: string | null
  fecha_contacto: string | null
  notas: string | null
  canal_contacto: CanalContacto | null
  respondido_at: string | null
  reunion_at: string | null
  alta_at: string | null
  descartado_at: string | null
  motivo_descarte: string | null
  crm_contact_id: string | null
  colaborador_id: string | null
  metadata_json: { empresa?: unknown; cargo?: unknown } | null
  created_at: string
  updated_at: string
}

type Props = {
  tenant: string
  prospecto: ProspectoDetalleDatos | null
  puedeAltaColaborador: boolean
  guardando: boolean
  onClose: () => void
  onUpdate: (cambios: Record<string, unknown>) => Promise<boolean>
  onAlCrm: () => Promise<boolean>
  onAltaColaborador: (datos: { email: string; porcentaje: string; notas: string }) => Promise<boolean>
}

const inputClass =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50'

const ESTADO_BADGE: Record<EstadoProspecto, string> = {
  nuevo: 'border-border bg-muted/40 text-foreground',
  cualificado: 'border-brand-500/40 bg-brand-500/10 text-brand-300',
  contactado: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  respondido: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  reunion: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
  ganado: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  descartado: 'border-border bg-muted/20 text-muted-foreground',
}

function fecha(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('es-ES', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function seguidores(n: number | null): string {
  if (n === null) return '—'
  return new Intl.NumberFormat('es-ES', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
}

export function ProspectoDetalle({
  tenant,
  prospecto,
  puedeAltaColaborador,
  guardando,
  onClose,
  onUpdate,
  onAlCrm,
  onAltaColaborador,
}: Props) {
  // El padre monta este componente con `key={prospecto.id}`: al abrir otra ficha se inicializa
  // con sus datos y, si cambia el estado, no se pisan las notas o el email que se están editando.
  const [notas, setNotas] = useState(() => prospecto?.notas ?? '')
  const [email, setEmail] = useState(() => prospecto?.email ?? '')
  const [telefono, setTelefono] = useState(() => prospecto?.telefono ?? '')
  const [canal, setCanal] = useState<CanalContacto | ''>(() => prospecto?.canal_contacto ?? '')
  const [motivo, setMotivo] = useState(() => prospecto?.motivo_descarte ?? '')
  const [mensaje, setMensaje] = useState(() => (prospecto ? mensajeContactoColaborador(prospecto) : ''))
  const [copiado, setCopiado] = useState(false)
  const [altaEmail, setAltaEmail] = useState(() => prospecto?.email ?? '')
  const [altaPorcentaje, setAltaPorcentaje] = useState('')
  const [altaNotas, setAltaNotas] = useState('')
  const [abrirAlta, setAbrirAlta] = useState(false)

  const whatsapp = useMemo(() => enlaceWhatsapp(telefono || prospecto?.telefono), [telefono, prospecto?.telefono])
  const emailAsunto = prospecto ? encodeURIComponent(`Colaboración con ${prospecto.nombre}`) : ''
  const emailBody = encodeURIComponent(mensaje)
  const emailEfectivo = email.trim() || prospecto?.email || ''
  const mailto = emailEfectivo ? `mailto:${emailEfectivo}?subject=${emailAsunto}&body=${emailBody}` : null
  const empresa = typeof prospecto?.metadata_json?.empresa === 'string' ? prospecto.metadata_json.empresa : null
  const cargo = typeof prospecto?.metadata_json?.cargo === 'string' ? prospecto.metadata_json.cargo : null

  const copiarMensaje = async () => {
    try {
      await navigator.clipboard.writeText(mensaje)
      setCopiado(true)
      toast.success('Mensaje copiado')
      setTimeout(() => setCopiado(false), 1800)
    } catch {
      toast.error('No se pudo copiar el mensaje')
    }
  }

  const guardarDatos = async () => {
    const cambios: Record<string, unknown> = {}
    if (prospecto) {
      if (notas.trim() !== (prospecto.notas ?? '')) cambios.notas = notas.trim()
      if (email.trim().toLowerCase() !== (prospecto.email ?? '')) cambios.email = email.trim()
      if (telefono.trim() !== (prospecto.telefono ?? '')) cambios.telefono = telefono.trim()
      if ((canal || '') !== (prospecto.canal_contacto ?? '')) cambios.canal_contacto = canal || null
      if (prospecto.estado === 'descartado' && motivo.trim() !== (prospecto.motivo_descarte ?? '')) {
        cambios.motivo_descarte = motivo.trim()
      }
    }
    if (!Object.keys(cambios).length) {
      toast.info('No hay cambios que guardar')
      return
    }
    const ok = await onUpdate(cambios)
    if (ok) toast.success('Prospecto actualizado')
  }

  if (!prospecto) return null

  return (
    <Sheet open={!!prospecto} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-xl">
        <div className="space-y-6 p-5 sm:p-6">
          <SheetHeader className="pr-8">
            <div className="flex flex-wrap items-center gap-2">
              <SheetTitle className="text-xl">{prospecto.nombre}</SheetTitle>
              <span
                className={`rounded-full border px-2 py-0.5 text-2xs font-medium ${ESTADO_BADGE[prospecto.estado]}`}
              >
                {ESTADO_PROSPECTO_LABEL[prospecto.estado]}
              </span>
            </div>
            <SheetDescription className="space-y-1">
              <span className="block">
                {PLATAFORMA_LABEL[prospecto.plataforma]} · {TIPO_LABEL[prospecto.tipo]}
                {prospecto.handle ? ` · @${prospecto.handle}` : ''}
              </span>
              <span className="block">
                {prospecto.nicho || 'Sin nicho'} · {seguidores(prospecto.seguidores)} seguidores
                {prospecto.pais ? ` · ${prospecto.pais}` : ''}
                {prospecto.ciudad ? ` · ${prospecto.ciudad}` : ''}
              </span>
            </SheetDescription>
          </SheetHeader>

          {(prospecto.bio || empresa || cargo) && (
            <div className="rounded-lg border border-border bg-muted/20 p-3 text-sm text-muted-foreground">
              {empresa && <p className="font-medium text-foreground">{empresa}</p>}
              {cargo && <p className="text-xs">{cargo}</p>}
              {prospecto.bio && <p className="mt-1 whitespace-pre-line text-xs">{prospecto.bio}</p>}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {prospecto.url_perfil && (
              <a
                href={prospecto.url_perfil}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
              >
                Abrir perfil
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            )}
            {prospecto.email && (
              <a
                href={`mailto:${prospecto.email}`}
                title={prospecto.email}
                className="inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
              >
                <Mail className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="min-w-0 break-all">{prospecto.email}</span>
              </a>
            )}
            {prospecto.telefono && (
              <a
                href={`tel:${prospecto.telefono}`}
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
              >
                <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                {prospecto.telefono}
              </a>
            )}
            {whatsapp && (
              <a
                href={whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
              >
                WhatsApp
              </a>
            )}
          </div>

          <section className="space-y-3 rounded-lg border border-border p-4" aria-labelledby="contacto-titulo">
            <h3 id="contacto-titulo" className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <MessageSquare className="h-4 w-4 text-brand-400" aria-hidden="true" />
              Contacto
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Sin email"
                  className={inputClass}
                />
                <span className="text-2xs text-muted-foreground">
                  {prospecto.email_origen === 'bio'
                    ? 'Encontrado en la bio'
                    : prospecto.email_origen === 'web'
                      ? 'Añadido manualmente'
                      : prospecto.email
                        ? 'En el perfil'
                        : 'Sin email'}
                </span>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">Teléfono</span>
                <input
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="Sin teléfono"
                  className={inputClass}
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">Canal de contacto</span>
                <select
                  value={canal}
                  onChange={(e) => setCanal(e.target.value as CanalContacto | '')}
                  className={inputClass}
                >
                  <option value="">Sin definir</option>
                  {CANALES_CONTACTO.map((c) => (
                    <option key={c} value={c}>
                      {CANAL_CONTACTO_LABEL[c]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">Estado del pipeline</span>
                <select
                  value={prospecto.estado}
                  onChange={(e) => void onUpdate({ estado: e.target.value as EstadoProspecto })}
                  className={inputClass}
                >
                  {ESTADOS_PROSPECTO.map((est) => (
                    <option key={est} value={est}>
                      {ESTADO_PROSPECTO_LABEL[est]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {prospecto.estado === 'descartado' && (
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">Motivo de descarte</span>
                <input
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder="Ej.: no encaja, sin presupuesto, no responde"
                  className={inputClass}
                />
              </label>
            )}

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void onUpdate({ estado: 'contactado', canal_contacto: canal || undefined })}
                disabled={guardando}
                className="inline-flex min-h-9 items-center rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
              >
                Marcar contactado
              </button>
              <button
                type="button"
                onClick={() => void onUpdate({ estado: 'respondido' })}
                disabled={guardando}
                className="inline-flex min-h-9 items-center rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/20 disabled:opacity-50"
              >
                Respondió
              </button>
              <button
                type="button"
                onClick={() => void onUpdate({ estado: 'reunion' })}
                disabled={guardando}
                className="inline-flex min-h-9 items-center rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 py-1.5 text-xs font-medium text-violet-300 hover:bg-violet-500/20 disabled:opacity-50"
              >
                Reunión agendada
              </button>
              <button
                type="button"
                onClick={() => void onUpdate({ estado: 'descartado' })}
                disabled={guardando}
                className="inline-flex min-h-9 items-center rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
              >
                Descartar
              </button>
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">Mensaje base (editable)</span>
                <textarea
                  value={mensaje}
                  onChange={(e) => setMensaje(e.target.value)}
                  rows={5}
                  className={inputClass}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void copiarMensaje()}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/40"
                >
                  {copiado ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Copiar mensaje
                </button>
                {mailto && (
                  <a
                    href={mailto}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                  >
                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                    Abrir email
                  </a>
                )}
                {whatsapp && (
                  <a
                    href={`${whatsapp}?text=${encodeURIComponent(mensaje)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                  >
                    Enviar por WhatsApp
                  </a>
                )}
                {prospecto.url_perfil && !prospecto.email && (
                  <a
                    href={prospecto.url_perfil}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/40"
                  >
                    Abrir perfil para DM
                  </a>
                )}
              </div>
            </div>
          </section>

          <section className="space-y-3 rounded-lg border border-border p-4" aria-labelledby="crm-titulo">
            <h3 id="crm-titulo" className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Users className="h-4 w-4 text-brand-400" aria-hidden="true" />
              CRM y alta como colaborador
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {prospecto.crm_contact_id ? (
                <Link
                  href={`/${tenant}/crm/contactos/${prospecto.crm_contact_id}`}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-brand-500/40 bg-brand-500/10 px-3 py-1.5 text-xs font-medium text-brand-300 hover:bg-brand-500/20"
                >
                  Abrir contacto en CRM
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => void onAlCrm()}
                  disabled={guardando}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/40 disabled:opacity-50"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Crear contacto en CRM
                </button>
              )}
              {prospecto.colaborador_id ? (
                <Link
                  href={`/${tenant}/marketing/afiliados/afiliados`}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                >
                  Ver colaboradores
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              ) : puedeAltaColaborador ? (
                <button
                  type="button"
                  onClick={() => {
                    setAbrirAlta((v) => {
                      if (!v) setAltaEmail(email.trim() || prospecto.email || '')
                      return !v
                    })
                  }}
                  className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
                >
                  <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Dar de alta como colaborador
                </button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Solo administración puede dar de alta como colaborador.
                </span>
              )}
            </div>

            {abrirAlta && !prospecto.colaborador_id && puedeAltaColaborador && (
              <div className="space-y-3 rounded-lg border border-border bg-muted/20 p-3">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-foreground">Email de invitación</span>
                  <input
                    type="email"
                    value={altaEmail}
                    onChange={(e) => setAltaEmail(e.target.value)}
                    placeholder="necesario para invitar"
                    className={inputClass}
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-foreground">Comisión acordada (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      value={altaPorcentaje}
                      onChange={(e) => setAltaPorcentaje(e.target.value)}
                      placeholder="Ej.: 10"
                      className={inputClass}
                    />
                  </label>
                  <label className="flex flex-col gap-1.5">
                    <span className="text-xs font-medium text-foreground">Notas del alta (opcional)</span>
                    <input
                      value={altaNotas}
                      onChange={(e) => setAltaNotas(e.target.value)}
                      placeholder="Condiciones acordadas"
                      className={inputClass}
                    />
                  </label>
                </div>
                <button
                  type="button"
                  disabled={guardando || !altaEmail.trim() || !altaPorcentaje}
                  onClick={() =>
                    void onAltaColaborador({
                      email: altaEmail.trim(),
                      porcentaje: altaPorcentaje,
                      notas: altaNotas.trim(),
                    })
                  }
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  Invitar y marcar como ganado
                </button>
                <p className="text-2xs text-muted-foreground">
                  Usa el alta estándar de Colaboradores: crea la invitación y envía el contrato con esa comisión.
                </p>
              </div>
            )}
          </section>

          <section className="space-y-3 rounded-lg border border-border p-4" aria-labelledby="notas-titulo">
            <h3 id="notas-titulo" className="text-sm font-semibold text-foreground">
              Notas y seguimiento
            </h3>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Notas</span>
              <textarea
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                rows={3}
                placeholder="Qué se habló, próximos pasos, condiciones…"
                className={inputClass}
              />
            </label>
            <button
              type="button"
              onClick={() => void guardarDatos()}
              disabled={guardando}
              className="inline-flex min-h-10 items-center rounded-lg bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              Guardar cambios
            </button>

            <dl className="grid grid-cols-2 gap-2 border-t border-border pt-3 text-xs">
              <div>
                <dt className="text-muted-foreground">Contactado</dt>
                <dd className="text-foreground">{fecha(prospecto.fecha_contacto)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Respondió</dt>
                <dd className="text-foreground">{fecha(prospecto.respondido_at)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Reunión</dt>
                <dd className="text-foreground">{fecha(prospecto.reunion_at)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Alta colaborador</dt>
                <dd className="text-foreground">{fecha(prospecto.alta_at)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Descartado</dt>
                <dd className="text-foreground">{fecha(prospecto.descartado_at)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Canal</dt>
                <dd className="text-foreground">
                  {prospecto.canal_contacto ? CANAL_CONTACTO_LABEL[prospecto.canal_contacto] : '—'}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  )
}
