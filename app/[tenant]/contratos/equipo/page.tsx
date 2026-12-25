'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { tenantUsersQuery } from '@/lib/users'
import { anexarPrivados } from '@/lib/user-private'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'
import { Estado, MenuFila, Persona, Tabla, type Tono } from '@/components/cobros/tabla'
import { Aviso, PrimerPaso } from '@/components/marketing/graficas'
import { formatDate } from '@/lib/utils'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Plus, Loader2, Copy, ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import type { CommissionRule, ContractTemplate, User, Role, Contract } from '@/lib/types/database'
import { buildDefaultTerms, type ContractTerms } from '@/lib/contracts/terms'
import { ROLE_LABELS, type AppRole } from '@/lib/auth/permissions'
import { ContractTermsEditor } from '@/components/contracts/ContractTermsEditor'
import { AttachSignedContractButton } from '@/components/contracts/AttachSignedContractButton'
import { useTenant, useTenantId } from '@/lib/tenant-context'

type UserWithRole = User & { roles: Role }
type TeamContract = Contract & { users: { full_name: string; roles: { name: string } | null } | null }

const ESTADO: Record<string, { texto: string; tono: Tono }> = {
  pendiente: { texto: 'Sin enviar', tono: 'ambar' },
  enviado: { texto: 'Esperando firma', tono: 'marca' },
  firmado: { texto: 'Firmado', tono: 'verde' },
}

export default function ContratosEquipoPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const [users, setUsers] = useState<UserWithRole[]>([])
  const [rules, setRules] = useState<CommissionRule[]>([])
  const [templates, setTemplates] = useState<ContractTemplate[]>([])
  const [contracts, setContracts] = useState<TeamContract[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const router = useRouter()

  const [openingPdfId, setOpeningPdfId] = useState<string | null>(null)

  const [dialog, setDialog] = useState(false)
  const [userId, setUserId] = useState('')
  const [roleKey, setRoleKey] = useState<AppRole | ''>('')
  const [templateId, setTemplateId] = useState('')
  const [title, setTitle] = useState('')
  const [terms, setTerms] = useState<ContractTerms | null>(null)
  const [personalEmail, setPersonalEmail] = useState('')
  const [generating, setGenerating] = useState(false)
  const [result, setResult] = useState<{
    name: string
    url: string
    emailed: boolean
    emailError: string | null
    email: string | null
    personalEmail: string | null
  } | null>(null)

  const load = useCallback(async () => {
    const sb = createClient()
    const [u, r, t, c] = await Promise.all([
      tenantUsersQuery(sb, tenantId, '*, roles(*)').eq('is_active', true).order('full_name'),
      sb.from('commission_rules').select('*').eq('tenant_id', tenantId),
      sb
        .from('contract_templates')
        .select('*')
        .eq('is_active', true)
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false }),
      sb
        .from('contracts')
        .select('*, users:user_id(full_name, roles(name))')
        .eq('kind', 'equipo')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false }),
    ])
    setUsers(await anexarPrivados(sb, (u.data ?? []) as UserWithRole[]))
    setRules((r.data ?? []) as CommissionRule[])
    setTemplates((t.data ?? []) as ContractTemplate[])
    setError(!!c.error)
    if (!c.error) setContracts((c.data ?? []) as TeamContract[])
    setLoading(false)
  }, [tenantId])
  useEffect(() => {
    load()
  }, [load])

  const selectedUser = useMemo(() => users.find((u) => u.id === userId), [users, userId])

  // Recalcula condiciones + título + plantilla para un miembro y un rol dados.
  const recompute = (u: UserWithRole, rk: AppRole) => {
    const roleLabel = ROLE_LABELS[rk] ?? rk
    setTerms(buildDefaultTerms(u, rk, roleLabel, rules))
    setTitle(`Contrato ${roleLabel} — ${u.full_name}`)
    const match = templates.find((t) => t.role_key === rk) ?? templates[0]
    setTemplateId(match?.id ?? '')
  }

  // Al elegir miembro: rol por defecto = su rol real; carga sus condiciones.
  const onSelectUser = (id: string) => {
    setUserId(id)
    const u = users.find((x) => x.id === id)
    if (!u) {
      setTerms(null)
      setPersonalEmail('')
      return
    }
    setPersonalEmail(u.personal_email ?? '')
    const rk = (u.roles?.key as AppRole) ?? 'closer'
    setRoleKey(rk)
    recompute(u, rk)
  }

  // Al cambiar el rol del contrato: recalcula condiciones según ese rol.
  const onSelectRole = (rk: AppRole) => {
    setRoleKey(rk)
    const u = users.find((x) => x.id === userId)
    if (u) recompute(u, rk)
  }

  const generate = async () => {
    if (!userId || !terms) {
      toast.error('Selecciona un miembro')
      return
    }
    setGenerating(true)
    const res = await fetch(`/api/${tenant}/evergreen/contracts/team`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId,
        templateId: templateId || null,
        title,
        terms,
        roleKey,
        roleLabel: roleKey ? ROLE_LABELS[roleKey] : null,
        personalEmail: personalEmail.trim() || null,
      }),
    })
    const d = await res.json()
    setGenerating(false)
    if (!res.ok) {
      toast.error('No se pudo generar', { description: d.error })
      return
    }
    setDialog(false)
    setResult({
      name: selectedUser?.full_name ?? 'el colaborador',
      url: d.signUrl,
      emailed: !!d.emailed,
      emailError: d.emailError ?? null,
      email: d.memberEmail ?? null,
      personalEmail: d.personalEmail ?? null,
    })
    setUserId('')
    setRoleKey('')
    setTerms(null)
    setTitle('')
    setTemplateId('')
    setPersonalEmail('')
    load()
  }

  const abrirPdf = async (c: TeamContract) => {
    setOpeningPdfId(c.id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/contracts/pdf-url?contractId=${c.id}`)
      const d = await res.json().catch(() => ({}))
      if (res.ok && d.url) window.open(d.url, '_blank', 'noopener,noreferrer')
      else toast.error('No se pudo abrir el PDF', { description: d?.error })
    } catch {
      toast.error('No se pudo abrir el PDF')
    } finally {
      setOpeningPdfId(null)
    }
  }

  // La persona lo firmó fuera de la app: se da por firmado y se le deja acceder.
  const firmadoFuera = async (c: TeamContract) => {
    if (!window.confirm('¿Dar este contrato por firmado fuera de la app? Se le dejará acceder al panel.')) return
    try {
      const res = await fetch(`/api/${tenant}/evergreen/contracts/mark-external`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contractId: c.id }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error('No se pudo marcar', { description: d?.error })
        return
      }
      toast.success('Contrato marcado como firmado fuera de la app')
      void load()
    } catch {
      toast.error('No se pudo marcar', { description: 'Revisa la conexión e inténtalo de nuevo.' })
    }
  }

  const copyLink = (url: string) => {
    navigator.clipboard?.writeText(url)
    toast.success('Enlace copiado')
  }

  const del = async (c: TeamContract) => {
    const firmado = c.status === 'firmado' ? ' Está firmado: perderás el documento.' : ''
    if (!confirm(`¿Eliminar el contrato de ${c.users?.full_name ?? c.title}?${firmado}`)) return
    const sb = createClient()
    const { data, error } = await sb.from('contracts').delete().eq('id', c.id).eq('tenant_id', tenantId).select('id')
    if (error || !data?.length) {
      toast.error('No se ha podido eliminar', { description: error?.message })
      return
    }
    load()
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Contratos de equipo</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Quién ha firmado sus condiciones: sueldo fijo y comisiones
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => router.push(`/${tenant}/contratos/plantillas`)}>
            Plantillas
          </Button>
          <Button onClick={() => setDialog(true)}>
            <Plus /> Nuevo contrato
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert">
          <Aviso
            titulo="No se han podido cargar los contratos"
            accion={
              <Button variant="outline" onClick={() => void load()}>
                Reintentar
              </Button>
            }
          >
            {contracts.length ? 'Ves lo último que se cargó.' : 'Puede haber contratos aunque no salgan aquí.'}
          </Aviso>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-48" />
      ) : contracts.length === 0 ? (
        !error && (
          <PrimerPaso
            titulo="Nadie del equipo tiene contrato todavía"
            accion={
              <Button onClick={() => setDialog(true)}>
                <Plus /> Nuevo contrato
              </Button>
            }
          >
            Elige a la persona y la app rellena su rol, su fijo y sus comisiones. Le llega un enlace para firmarlo.
          </PrimerPaso>
        )
      ) : (
        <Tabla columnas={['Persona', 'Estado', 'Creado', 'Firmado', '']} minimo="min-w-[720px]">
          {contracts.map((c) => {
            const estado = ESTADO[c.status] ?? { texto: c.status, tono: 'gris' as const }
            const firmado = c.status === 'firmado'
            return (
              <tr key={c.id} className="border-b border-border/50 last:border-0">
                <td className="max-w-80 p-3">
                  <Persona href={null} nombre={c.users?.full_name ?? c.title} detalle={c.title} />
                </td>
                <td className="p-3">
                  <Estado tono={estado.tono}>{estado.texto}</Estado>
                </td>
                <td className="whitespace-nowrap p-3 text-muted-foreground">{formatDate(c.created_at)}</td>
                <td className="whitespace-nowrap p-3 text-muted-foreground">
                  {firmado && c.signed_at ? formatDate(c.signed_at) : '—'}
                </td>
                <td className="p-3">
                  <div className="flex items-center justify-end gap-2">
                    {!firmado && c.signing_token && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => copyLink(`${window.location.origin}/firmar/${c.signing_token}`)}
                      >
                        <Copy /> Copiar enlace
                      </Button>
                    )}
                    {!firmado && <AttachSignedContractButton tenant={tenant} contractId={c.id} onDone={load} />}
                    {c.signed_pdf_url && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={openingPdfId === c.id}
                        onClick={() => void abrirPdf(c)}
                      >
                        <ExternalLink /> {openingPdfId === c.id ? 'Abriendo…' : 'Ver contrato'}
                      </Button>
                    )}
                    <MenuFila
                      etiqueta={`Acciones del contrato de ${c.users?.full_name ?? c.title}`}
                      acciones={[
                        !firmado && { texto: 'Lo firmó fuera de la app', onClick: () => void firmadoFuera(c) },
                        { texto: 'Eliminar', peligro: true, onClick: () => void del(c) },
                      ]}
                    />
                  </div>
                </td>
              </tr>
            )
          })}
        </Tabla>
      )}

      {/* Dialog generar */}
      <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent className="bg-card border-border text-foreground max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Nuevo contrato de equipo</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label>Miembro del equipo</Label>
              <Select value={userId} onValueChange={onSelectUser}>
                <SelectTrigger className="bg-muted border-border">
                  <SelectValue placeholder="Seleccionar miembro…" />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  {users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.full_name} · {u.roles?.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {userId && (
              <>
                <ContractTermsEditor
                  roleKey={roleKey}
                  onRoleChange={onSelectRole}
                  terms={terms}
                  onTermsChange={setTerms}
                  templateId={templateId}
                  onTemplateChange={setTemplateId}
                  templates={templates}
                  title={title}
                  onTitleChange={setTitle}
                />

                <div className="space-y-2">
                  <Label>Correo personal (opcional)</Label>
                  <Input
                    type="email"
                    value={personalEmail}
                    onChange={(e) => setPersonalEmail(e.target.value)}
                    className="bg-muted border-border"
                    placeholder="nombre@ejemplo.com"
                  />
                  <p className="text-xs text-muted-foreground">
                    Se añade al contrato como variable{' '}
                    <code className="text-muted-foreground">{'{{email_personal}}'}</code> y recibe una copia. El
                    contrato se envía a{' '}
                    <span className="text-foreground">{selectedUser?.email || 'su correo de empresa'}</span> y, si lo
                    indicas, con copia al personal.
                  </p>
                </div>
              </>
            )}

            <div className="flex justify-end gap-3 pt-2">
              <Button variant="outline" onClick={() => setDialog(false)} disabled={generating}>
                Cancelar
              </Button>
              <Button onClick={generate} disabled={generating || !userId || !terms}>
                {generating ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Generando…
                  </>
                ) : (
                  'Generar y obtener enlace'
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Resultado: enlace de firma */}
      <Dialog open={!!result} onOpenChange={(o) => !o && setResult(null)}>
        <DialogContent className="bg-card border-border text-foreground max-w-md">
          <DialogHeader>
            <DialogTitle>Contrato listo para firmar</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            {result?.emailed ? (
              <div className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
                Correo enviado a <span className="text-foreground">{result.email ?? result.personalEmail}</span>
                {result.personalEmail && result.email && (
                  <>
                    {' '}
                    con copia a <span className="text-foreground">{result.personalEmail}</span>
                  </>
                )}
                . También puedes compartir el enlace manualmente:
              </div>
            ) : (
              <div className="rounded-lg border border-border p-3 text-sm text-muted-foreground">
                {result?.emailError ? (
                  <>No se pudo enviar el email automático ({result.emailError}). Comparte el enlace manualmente:</>
                ) : (
                  <>
                    Envío por email no configurado. Comparte este enlace con{' '}
                    <span className="text-foreground">{result?.name}</span> (WhatsApp, email…):
                  </>
                )}
              </div>
            )}
            <p className="text-sm text-muted-foreground">
              Al firmarlo, el PDF se guarda automáticamente aquí y se puede descargar.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-muted border border-border rounded-lg px-3 py-2.5 text-xs text-foreground font-mono break-all select-all">
                {result?.url}
              </code>
              <Button variant="outline" size="icon" onClick={() => result && copyLink(result.url)} title="Copiar">
                <Copy className="w-4 h-4" />
              </Button>
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setResult(null)}>Hecho</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
