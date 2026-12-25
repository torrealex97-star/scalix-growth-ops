'use client'

import { useState, useEffect, useCallback, useMemo } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Checkbox } from '@/components/ui/checkbox'
import { Check, Copy, Loader2, Plus } from 'lucide-react'
import { Chips, Estado, FilaFicha, FilaVacia, MenuFila, Persona, Tabla } from '@/components/cobros/tabla'
import { Aviso, Plegado, PrimerPaso } from '@/components/marketing/graficas'
import { toast } from 'sonner'
import { cn } from '@/lib/utils'
import { PERMISSIONS, ROLE_LABELS, type AppRole } from '@/lib/auth/permissions'
import type { LinkTemplate, ResourceLink, ResourceLinkDivision } from '@/lib/types/database'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { enlaceDeRol } from '@/lib/tracking/enlaces'

type CurrentUser = {
  id: string
  role: AppRole
  tracking_code: string | null
  affiliate_code: string | null
}

// Roles a los que aplica el sistema de enlaces con UTM
const LINK_ROLES: AppRole[] = ['setter', 'closer', 'cold_caller', 'affiliate']

// Roles que pueden ver enlaces (para acotar la visibilidad de los recursos varios)
const RESOURCE_ROLES: AppRole[] = ['admin', 'director', 'manager', 'setter', 'closer', 'cold_caller', 'affiliate']

const NO_DIVISION = 'none' // valor del Select para "Sin división"

export default function EnlacesPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  // Sesión ya resuelta por el layout: evita repetir auth.getUser() + from('users') aquí.
  const sesion = useSesion()
  const [user, setUser] = useState<CurrentUser | null>(null)
  const [templates, setTemplates] = useState<LinkTemplate[]>([])
  const [allTemplates, setAllTemplates] = useState<LinkTemplate[]>([])
  // Afiliados: enlaces por campaña asignada (no plantillas de rol)
  const [affiliateCampaigns, setAffiliateCampaigns] = useState<{ id: string; name: string; base_url: string }[]>([])
  // Enlaces varios (recursos) + divisiones/carpetas
  const [resources, setResources] = useState<ResourceLink[]>([])
  const [divisions, setDivisions] = useState<ResourceLinkDivision[]>([])
  const [resourceTableMissing, setResourceTableMissing] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [carpeta, setCarpeta] = useState<string>('todas')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Admin management (plantillas UTM)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [appliesTo, setAppliesTo] = useState<AppRole[]>([])
  const [isActive, setIsActive] = useState(true)

  // Admin management (recursos varios)
  const [resDialogOpen, setResDialogOpen] = useState(false)
  const [resSubmitting, setResSubmitting] = useState(false)
  const [resEditingId, setResEditingId] = useState<string | null>(null)
  const [resDivisionId, setResDivisionId] = useState<string>(NO_DIVISION)
  const [resName, setResName] = useState('')
  const [resUrl, setResUrl] = useState('')
  const [resDescription, setResDescription] = useState('')
  const [resAppliesTo, setResAppliesTo] = useState<AppRole[]>([])
  const [resActive, setResActive] = useState(true)
  const [migrating, setMigrating] = useState(false)

  // Divisiones (crear / renombrar)
  const [newDivisionName, setNewDivisionName] = useState('')
  const [savingDivision, setSavingDivision] = useState(false)
  const [editingDivisionId, setEditingDivisionId] = useState<string | null>(null)
  const [editingDivisionName, setEditingDivisionName] = useState('')

  const canManage = user ? PERMISSIONS.canManageLinkTemplates(user.role) : false
  // Solo los roles que generan enlaces UTM propios ven el bloque de enlaces personales con tracking.
  const isTrackedRole = user ? LINK_ROLES.includes(user.role) : false

  const fetchAll = useCallback(async () => {
    const supabase = createClient()
    // DOS VIAJES DE RED MENOS, en serie. El `select('*')` del layout ya trae `tracking_code` y
    // `affiliate_code`, así que no hay que volver a la tabla para leerlos.
    if (!sesion) {
      setLoading(false)
      return
    }
    const profile = sesion.user as {
      tracking_code?: string | null
      affiliate_code?: string | null
      roles?: { key?: string } | null
    }

    const role = profile.roles?.key as AppRole
    const current: CurrentUser = {
      id: sesion.userId,
      role,
      tracking_code: (profile as unknown as { tracking_code: string | null }).tracking_code,
      affiliate_code: (profile as unknown as { affiliate_code: string | null }).affiliate_code,
    }
    setUser(current)

    let fallo = false
    const isManager = PERMISSIONS.canManageLinkTemplates(role)

    if (isManager) {
      const { data, error } = await supabase
        .from('link_templates')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
      if (error) fallo = true
      else setAllTemplates((data as LinkTemplate[]) ?? [])
    }

    // Divisiones (carpetas) + enlaces varios. RLS filtra por applies_to; admin/director ven todo.
    // Solo tratamos como "tabla ausente" el error REAL: 42P01 (undefined_table) o PGRST205 (schema cache).
    // El banner de migración debe salir si falta CUALQUIERA de las dos tablas → acumulamos en una var local
    // y fijamos el estado una sola vez (evita que el éxito de una consulta borre el fallo de la otra).
    {
      const isMissing = (e: { code?: string } | null) => !!e && (e.code === '42P01' || e.code === 'PGRST205')
      let tableMissing = false

      const { data: divData, error: divErr } = await supabase
        .from('resource_link_divisions')
        .select('*')
        .eq('tenant_id', tenantId)
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true })
      if (divErr) {
        if (isMissing(divErr)) tableMissing = true
        else fallo = true
      } else {
        setDivisions((divData as ResourceLinkDivision[]) ?? [])
      }

      let query = supabase.from('resource_links').select('*').eq('tenant_id', tenantId)
      if (!isManager) query = query.eq('is_active', true)
      const { data: resData, error: resErr } = await query
        .order('sort_order', { ascending: true })
        .order('name', { ascending: true })
      if (resErr) {
        if (isMissing(resErr)) tableMissing = true
        else fallo = true
      } else {
        setResources((resData as ResourceLink[]) ?? [])
      }

      setResourceTableMissing(tableMissing)
    }

    // Afiliados: sus enlaces salen de las campañas de afiliados asignadas, no de las plantillas de rol.
    if (role === 'affiliate') {
      const { data: memberRows, error: campErr } = await supabase
        .from('affiliate_campaign_members')
        .select('affiliate_campaigns(id, name, base_url, is_active)')
        .eq('affiliate_id', current.id)
        .eq('tenant_id', tenantId)
      if (campErr) {
        fallo = true
      } else {
        const camps = (
          (memberRows as unknown as {
            affiliate_campaigns: { id: string; name: string; base_url: string; is_active: boolean } | null
          }[]) ?? []
        )
          .map((r) => r.affiliate_campaigns)
          .filter((c): c is { id: string; name: string; base_url: string; is_active: boolean } => !!c && c.is_active)
          .sort((a, b) => a.name.localeCompare(b.name))
        setAffiliateCampaigns(camps.map(({ id, name, base_url }) => ({ id, name, base_url })))
      }
      setError(fallo)
      setLoading(false)
      return
    }

    const { data: activeTemplates, error: templatesError } = await supabase
      .from('link_templates')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('is_active', true)
      .contains('applies_to', [role])
      .order('name')

    if (templatesError) {
      fallo = true
    } else {
      setTemplates((activeTemplates as LinkTemplate[]) ?? [])
    }
    setError(fallo)

    setLoading(false)
    // `sesion` entra en las dependencias: sin ella, la carga se quedaría con el valor capturado en el
    // primer render. Está memorizada en el layout, así que no provoca bucle.
  }, [tenantId, sesion])

  useEffect(() => {
    fetchAll()
  }, [fetchAll])

  const userCode = useMemo(() => {
    if (!user) return null
    if (user.role === 'affiliate') return user.tracking_code || user.affiliate_code || null
    return user.tracking_code || null
  }, [user])

  const generatedLinks = useMemo(() => {
    if (!user || !userCode) return []
    if (user.role === 'affiliate') {
      return affiliateCampaigns.map((c) => ({
        id: c.id,
        name: c.name,
        url: enlaceDeRol(c.base_url, user.role, userCode),
      }))
    }
    return templates.map((t) => ({
      id: t.id,
      name: t.name,
      url: enlaceDeRol(t.base_url, user.role, userCode),
    }))
  }, [templates, affiliateCampaigns, user, userCode])

  const divisionName = useCallback(
    (id: string | null) => divisions.find((d) => d.id === id)?.name ?? 'Sin carpeta',
    [divisions]
  )

  const handleCopy = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url)
      setCopiedId(id)
      toast.success('Enlace copiado')
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000)
    } catch {
      toast.error('No se pudo copiar el enlace')
    }
  }

  // ---- Admin CRUD: plantillas UTM ----
  const resetForm = () => {
    setName('')
    setBaseUrl('')
    setAppliesTo([])
    setIsActive(true)
    setEditingId(null)
  }

  const openCreate = () => {
    resetForm()
    setDialogOpen(true)
  }

  const openEdit = (template: LinkTemplate) => {
    setEditingId(template.id)
    setName(template.name)
    setBaseUrl(template.base_url)
    setAppliesTo((template.applies_to ?? []) as AppRole[])
    setIsActive(template.is_active)
    setDialogOpen(true)
  }

  const toggleAppliesTo = (role: AppRole) => {
    setAppliesTo((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]))
  }

  const handleSubmit = async () => {
    if (!name || !baseUrl || appliesTo.length === 0) {
      toast.error('Completa nombre, dirección y al menos un rol')
      return
    }

    let normalizedUrl = baseUrl.trim()
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`
    }

    setSubmitting(true)
    const supabase = createClient()
    const payload = {
      name,
      base_url: normalizedUrl,
      applies_to: appliesTo,
      is_active: isActive,
      created_by: sesion?.userId ?? null,
    }

    const { data, error } = editingId
      ? await supabase.from('link_templates').update(payload).eq('id', editingId).eq('tenant_id', tenantId).select('id')
      : await supabase
          .from('link_templates')
          .insert({ ...payload, tenant_id: tenantId })
          .select('id')

    setSubmitting(false)
    if (error || !data?.length) {
      toast.error(editingId ? 'Error al actualizar la página' : 'Error al crear la página', {
        description: error?.message,
      })
      return
    }

    toast.success(editingId ? 'Página actualizada' : 'Página creada')
    setDialogOpen(false)
    resetForm()
    fetchAll()
  }

  const handleDelete = async (template: LinkTemplate) => {
    if (!confirm(`¿Eliminar la página "${template.name}"?`)) return
    const supabase = createClient()
    const { data, error } = await supabase
      .from('link_templates')
      .delete()
      .eq('id', template.id)
      .eq('tenant_id', tenantId)
      .select('id')
    if (error || !data?.length) {
      toast.error('Error al eliminar la página', { description: error?.message })
      return
    }
    toast.success('Página eliminada')
    fetchAll()
  }

  const toggleActive = async (template: LinkTemplate) => {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('link_templates')
      .update({ is_active: !template.is_active })
      .eq('id', template.id)
      .eq('tenant_id', tenantId)
      .select('id')
    if (error || !data?.length) {
      toast.error('Error al actualizar la página')
      return
    }
    fetchAll()
  }

  // ---- Admin CRUD: divisiones ----
  const createDivision = async () => {
    const nm = newDivisionName.trim()
    if (!nm) return
    setSavingDivision(true)
    const supabase = createClient()
    const { error } = await supabase.from('resource_link_divisions').insert({
      tenant_id: tenantId,
      name: nm,
      sort_order: divisions.length,
      created_by: sesion?.userId ?? null,
    })
    setSavingDivision(false)
    if (error) {
      toast.error('No se ha podido crear la carpeta', { description: error?.message })
      return
    }
    toast.success('Carpeta creada')
    setNewDivisionName('')
    fetchAll()
  }

  const saveDivisionName = async (id: string) => {
    const nm = editingDivisionName.trim()
    if (!nm) return
    const supabase = createClient()
    const { data, error } = await supabase
      .from('resource_link_divisions')
      .update({ name: nm })
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .select('id')
    if (error || !data?.length) {
      toast.error('Error al renombrar', { description: error?.message })
      return
    }
    setEditingDivisionId(null)
    setEditingDivisionName('')
    fetchAll()
  }

  const deleteDivision = async (d: ResourceLinkDivision) => {
    const count = resources.filter((r) => r.division_id === d.id).length
    const msg =
      count > 0
        ? `¿Eliminar la carpeta "${d.name}"? Sus enlaces no se borran: quedan sin carpeta.`
        : `¿Eliminar la carpeta "${d.name}"?`
    if (!confirm(msg)) return
    const supabase = createClient()
    const { data, error } = await supabase
      .from('resource_link_divisions')
      .delete()
      .eq('id', d.id)
      .eq('tenant_id', tenantId)
      .select('id')
    if (error || !data?.length) {
      toast.error('No se ha podido eliminar la carpeta', { description: error?.message })
      return
    }
    toast.success('Carpeta eliminada')
    fetchAll()
  }

  // ---- Admin CRUD: recursos varios ----
  const resetResForm = () => {
    setResDivisionId(NO_DIVISION)
    setResName('')
    setResUrl('')
    setResDescription('')
    setResAppliesTo([])
    setResActive(true)
    setResEditingId(null)
  }

  const openResCreate = (presetDivisionId?: string | null) => {
    resetResForm()
    if (presetDivisionId) setResDivisionId(presetDivisionId)
    setResDialogOpen(true)
  }

  const openResEdit = (r: ResourceLink) => {
    setResEditingId(r.id)
    setResDivisionId(r.division_id ?? NO_DIVISION)
    setResName(r.name)
    setResUrl(r.url)
    setResDescription(r.description ?? '')
    setResAppliesTo((r.applies_to ?? []) as AppRole[])
    setResActive(r.is_active)
    setResDialogOpen(true)
  }

  const toggleResAppliesTo = (role: AppRole) => {
    setResAppliesTo((prev) => (prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role]))
  }

  const handleResSubmit = async () => {
    if (!resName || !resUrl) {
      toast.error('Completa nombre y dirección')
      return
    }
    let normalizedUrl = resUrl.trim()
    if (!/^https?:\/\//i.test(normalizedUrl)) {
      normalizedUrl = `https://${normalizedUrl}`
    }

    const divId = resDivisionId === NO_DIVISION ? null : resDivisionId

    setResSubmitting(true)
    const supabase = createClient()
    const payload = {
      tenant_id: tenantId,
      division_id: divId,
      category: divId ? divisionName(divId) : 'General', // respaldo/legacy
      name: resName.trim(),
      url: normalizedUrl,
      description: resDescription.trim() || null,
      applies_to: resAppliesTo,
      is_active: resActive,
      created_by: sesion?.userId ?? null,
    }

    const { data, error } = resEditingId
      ? await supabase
          .from('resource_links')
          .update(payload)
          .eq('id', resEditingId)
          .eq('tenant_id', tenantId)
          .select('id')
      : await supabase.from('resource_links').insert(payload).select('id')

    setResSubmitting(false)
    if (error || !data?.length) {
      toast.error(resEditingId ? 'Error al actualizar el enlace' : 'Error al crear el enlace', {
        description: error?.message,
      })
      return
    }
    toast.success(resEditingId ? 'Enlace actualizado' : 'Enlace creado')
    setResDialogOpen(false)
    resetResForm()
    fetchAll()
  }

  const handleResDelete = async (r: ResourceLink) => {
    if (!confirm(`¿Eliminar el enlace "${r.name}"?`)) return
    const supabase = createClient()
    const { data, error } = await supabase
      .from('resource_links')
      .delete()
      .eq('id', r.id)
      .eq('tenant_id', tenantId)
      .select('id')
    if (error || !data?.length) {
      toast.error('Error al eliminar el enlace', { description: error?.message })
      return
    }
    toast.success('Enlace eliminado')
    fetchAll()
  }

  const toggleResActive = async (r: ResourceLink) => {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('resource_links')
      .update({ is_active: !r.is_active })
      .eq('id', r.id)
      .eq('tenant_id', tenantId)
      .select('id')
    if (error || !data?.length) {
      toast.error('Error al actualizar el enlace')
      return
    }
    fetchAll()
  }

  const runResourceMigration = async () => {
    setMigrating(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/admin/migrate-resource-links`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok || !data.ok) {
        toast.error('Error en la migración', { description: JSON.stringify(data.report ?? data.error) })
      } else {
        toast.success('Migración aplicada', { description: 'Tablas de recursos creadas.' })
        setResourceTableMissing(false)
        fetchAll()
      }
    } catch (e) {
      toast.error('Error al ejecutar la migración', { description: String(e) })
    }
    setMigrating(false)
  }

  if (loading) {
    return <Skeleton className="h-48" />
  }

  const recursos = canManage ? resources : resources.filter((r) => r.is_active)
  const visibles = recursos
    .filter((r) => carpeta === 'todas' || (r.division_id ?? NO_DIVISION) === carpeta)
    .sort((a, b) => divisionName(a.division_id).localeCompare(divisionName(b.division_id)))
  const carpetas = [
    { key: 'todas', label: 'Todas', n: recursos.length },
    ...divisions.map((d) => ({
      key: d.id,
      label: d.name,
      n: recursos.filter((r) => r.division_id === d.id).length,
    })),
    { key: NO_DIVISION, label: 'Sin carpeta', n: recursos.filter((r) => !r.division_id).length },
  ].filter((c) => c.key === 'todas' || c.n > 0)
  const roles = (lista: readonly string[] | null | undefined) =>
    lista?.length ? lista.map((r) => ROLE_LABELS[r as AppRole] ?? r).join(', ') : 'Todos'

  const botonCopiar = (id: string, url: string, nombre: string) => (
    <Button size="sm" variant="outline" onClick={() => void handleCopy(id, url)} aria-label={`Copiar ${nombre}`}>
      {copiedId === id ? <Check /> : <Copy />} {copiedId === id ? 'Copiado' : 'Copiar'}
    </Button>
  )

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Enlaces</h1>
        <p className="mt-1 text-sm text-muted-foreground">Copia el enlace que necesitas y compártelo</p>
      </div>

      {error && (
        <div role="alert">
          <Aviso
            titulo="No se han podido cargar todos los enlaces"
            accion={
              <Button variant="outline" onClick={() => void fetchAll()}>
                Reintentar
              </Button>
            }
          >
            Puede haber enlaces aunque no salgan aquí.
          </Aviso>
        </div>
      )}

      {/* Enlaces propios: cada venta o agenda que entre por ellos se apunta a quien los comparte. */}
      {isTrackedRole &&
        (!userCode ? (
          <Aviso titulo="Aún no tienes tus enlaces personales">Pídele a tu responsable que te genere el código.</Aviso>
        ) : (
          (generatedLinks.length > 0 || !error) && (
            <section className="space-y-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">Tus enlaces</h2>
                <p className="text-sm text-muted-foreground">Lo que entre por ellos se apunta a tu nombre</p>
              </div>
              {generatedLinks.length === 0 ? (
                <PrimerPaso
                  titulo={
                    user?.role === 'affiliate' ? 'Aún no tienes campañas asignadas' : 'Aún no hay enlaces para ti'
                  }
                >
                  {user?.role === 'affiliate'
                    ? 'Cuando te asignen a una campaña, tus enlaces aparecerán aquí.'
                    : 'Cuando dirección los prepare, aparecerán aquí con tu código puesto.'}
                </PrimerPaso>
              ) : (
                <Tabla columnas={['Enlace', '']} minimo="min-w-0 table-fixed">
                  {generatedLinks.map(({ id, name, url }) => (
                    <tr key={id} className="border-b border-border/50 last:border-0">
                      <td className="p-3">
                        <Persona href={null} nombre={name} detalle={<span title={url}>{url}</span>} />
                      </td>
                      <td className="p-3 text-right">{botonCopiar(id, url, name)}</td>
                    </tr>
                  ))}
                </Tabla>
              )}
            </section>
          )
        ))}

      {/* Una sola lista: quien gestiona ve además a quién le sale y las acciones. */}
      {resourceTableMissing && canManage ? (
        <Aviso
          titulo="Falta preparar esta sección"
          accion={
            <Button variant="outline" onClick={() => void runResourceMigration()} disabled={migrating}>
              {migrating && <Loader2 className="animate-spin" />} Prepararla
            </Button>
          }
        >
          Hay que crear el espacio donde se guardan los enlaces del equipo.
        </Aviso>
      ) : (
        (canManage || recursos.length > 0) && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">Enlaces del equipo</h2>
                <p className="text-sm text-muted-foreground">Páginas de pago, documentos y accesos</p>
              </div>
              {canManage && (
                <Button onClick={() => openResCreate(carpeta !== 'todas' && carpeta !== NO_DIVISION ? carpeta : null)}>
                  <Plus /> Añadir enlace
                </Button>
              )}
            </div>
            {carpetas.length > 2 && (
              <Chips etiqueta="Filtrar por carpeta" opciones={carpetas} valor={carpeta} onCambio={setCarpeta} />
            )}
            {recursos.length === 0 ? (
              !error && (
                <PrimerPaso titulo="Aún no hay enlaces del equipo">
                  Añade los que se piden a menudo y dejaréis de buscarlos por los chats.
                </PrimerPaso>
              )
            ) : (
              <Tabla
                columnas={canManage ? ['Enlace', '', 'Carpeta', 'Quién lo ve', ''] : ['Enlace', '']}
                minimo={canManage ? 'min-w-[720px]' : 'min-w-0'}
              >
                {!visibles.length && (
                  <FilaVacia columnas={canManage ? 5 : 2}>No queda ningún enlace en esta carpeta.</FilaVacia>
                )}
                {visibles.map((r) => (
                  <tr key={r.id} className="border-b border-border/50 last:border-0">
                    <td className="max-w-44 p-3 sm:max-w-80">
                      <a
                        href={r.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate font-medium text-foreground hover:text-brand-400"
                      >
                        {r.name}
                      </a>
                      <p className="truncate text-xs text-muted-foreground" title={r.url}>
                        {r.description || r.url}
                      </p>
                    </td>
                    <td className={cn('p-3', !canManage && 'text-right')}>{botonCopiar(r.id, r.url, r.name)}</td>
                    {canManage && (
                      <td className="p-3 text-muted-foreground">{r.division_id ? divisionName(r.division_id) : '—'}</td>
                    )}
                    {canManage && (
                      <td className="max-w-56 p-3">
                        {r.is_active ? (
                          <p className="line-clamp-2 text-muted-foreground">{roles(r.applies_to)}</p>
                        ) : (
                          <Estado tono="gris">Apagado</Estado>
                        )}
                      </td>
                    )}
                    {canManage && (
                      <td className="p-3">
                        <div className="flex justify-end">
                          <MenuFila
                            etiqueta={`Acciones de ${r.name}`}
                            acciones={[
                              { texto: 'Editar', onClick: () => openResEdit(r) },
                              { texto: r.is_active ? 'Apagar' : 'Encender', onClick: () => void toggleResActive(r) },
                              { texto: 'Eliminar', peligro: true, onClick: () => void handleResDelete(r) },
                            ]}
                          />
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </Tabla>
            )}
            {canManage && (
              <Plegado
                titulo="Carpetas"
                resumen={divisions.length ? `${divisions.length} para ordenar los enlaces` : 'Para ordenar los enlaces'}
              >
                <div className="space-y-3">
                  <div className="flex max-w-lg items-center gap-2">
                    <Input
                      value={newDivisionName}
                      onChange={(e) => setNewDivisionName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') void createDivision()
                      }}
                      aria-label="Nombre de la carpeta nueva"
                      placeholder="Ej.: Enlaces de pago"
                    />
                    <Button
                      variant="outline"
                      onClick={() => void createDivision()}
                      disabled={savingDivision || !newDivisionName.trim()}
                    >
                      Crear carpeta
                    </Button>
                  </div>
                  {divisions.length > 0 && (
                    <ul className="divide-y divide-border/50">
                      {divisions.map((d) => (
                        <li key={d.id} className="flex min-h-12 items-center justify-between gap-3 text-sm">
                          {editingDivisionId === d.id ? (
                            <div className="flex w-full max-w-lg items-center gap-2 py-1.5">
                              <Input
                                value={editingDivisionName}
                                onChange={(e) => setEditingDivisionName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') void saveDivisionName(d.id)
                                  if (e.key === 'Escape') setEditingDivisionId(null)
                                }}
                                aria-label={`Nombre de la carpeta ${d.name}`}
                                autoFocus
                              />
                              <Button size="sm" onClick={() => void saveDivisionName(d.id)}>
                                Guardar
                              </Button>
                              <Button size="sm" variant="ghost" onClick={() => setEditingDivisionId(null)}>
                                Cancelar
                              </Button>
                            </div>
                          ) : (
                            <>
                              <span className="min-w-0 truncate">{d.name}</span>
                              <MenuFila
                                etiqueta={`Acciones de la carpeta ${d.name}`}
                                acciones={[
                                  {
                                    texto: 'Cambiar el nombre',
                                    onClick: () => {
                                      setEditingDivisionId(d.id)
                                      setEditingDivisionName(d.name)
                                    },
                                  },
                                  { texto: 'Eliminar', peligro: true, onClick: () => void deleteDivision(d) },
                                ]}
                              />
                            </>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </Plegado>
            )}
          </section>
        )
      )}

      {canManage && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-foreground">Enlaces personales</h2>
              <p className="text-sm text-muted-foreground">
                Pones la página una vez y cada persona recibe su enlace con su código
              </p>
            </div>
            <Button variant="outline" onClick={openCreate}>
              <Plus /> Añadir página
            </Button>
          </div>
          {allTemplates.length === 0 ? (
            !error && (
              <PrimerPaso titulo="Aún no hay páginas con enlace personal">
                Con la primera, cada setter y cada colaborador tendrá su enlace y sabrás qué trae cada uno.
              </PrimerPaso>
            )
          ) : (
            <Tabla columnas={['Página', 'Para quién', 'Estado', '']} minimo="min-w-[680px]">
              {allTemplates.map((t) => (
                <FilaFicha key={t.id} href={null} onAbrir={() => openEdit(t)}>
                  <td className="max-w-80 p-3">
                    <Persona href={null} onAbrir={() => openEdit(t)} nombre={t.name} detalle={t.base_url} />
                  </td>
                  <td className="max-w-56 p-3 text-muted-foreground">
                    {t.applies_to?.length ? roles(t.applies_to) : 'Nadie'}
                  </td>
                  <td className="p-3">
                    <Estado tono={t.is_active ? 'marca' : 'gris'}>{t.is_active ? 'Activa' : 'Apagada'}</Estado>
                  </td>
                  <td className="p-3">
                    <div className="flex justify-end">
                      <MenuFila
                        etiqueta={`Acciones de ${t.name}`}
                        acciones={[
                          { texto: 'Editar', onClick: () => openEdit(t) },
                          { texto: t.is_active ? 'Apagar' : 'Encender', onClick: () => void toggleActive(t) },
                          { texto: 'Eliminar', peligro: true, onClick: () => void handleDelete(t) },
                        ]}
                      />
                    </div>
                  </td>
                </FilaFicha>
              ))}
            </Tabla>
          )}
        </section>
      )}

      {/* Dialog: plantilla UTM */}
      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) resetForm()
        }}
      >
        <DialogContent className="bg-card border-border text-foreground max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? 'Editar página' : 'Añadir página'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label>Nombre *</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="bg-muted border-border"
                placeholder="Ej: Landing VSL"
              />
            </div>

            <div className="space-y-2">
              <Label>Dirección de la página *</Label>
              <Input
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                className="bg-muted border-border"
                placeholder="https://tudominio.com/landing"
              />
              <p className="text-xs text-muted-foreground">A cada persona le sale con su código ya puesto.</p>
            </div>

            <div className="space-y-2">
              <Label>Para quién *</Label>
              <div className="grid grid-cols-2 gap-2">
                {LINK_ROLES.map((role) => (
                  <label
                    key={role}
                    className="flex items-center gap-2 text-sm text-foreground bg-muted/60 border border-border rounded-md px-3 py-2 cursor-pointer hover:bg-muted"
                  >
                    <Checkbox checked={appliesTo.includes(role)} onCheckedChange={() => toggleAppliesTo(role)} />
                    {ROLE_LABELS[role]}
                  </label>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
              <Checkbox
                id="template-active"
                checked={isActive}
                onCheckedChange={(checked) => setIsActive(checked === true)}
              />
              <Label htmlFor="template-active" className="cursor-pointer">
                Activa
              </Label>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={submitting}>
                Cancelar
              </Button>
              <Button onClick={handleSubmit} disabled={submitting || !name || !baseUrl || appliesTo.length === 0}>
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Guardando...
                  </>
                ) : editingId ? (
                  'Guardar cambios'
                ) : (
                  'Añadir página'
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Dialog: recurso vario */}
      <Dialog
        open={resDialogOpen}
        onOpenChange={(open) => {
          setResDialogOpen(open)
          if (!open) resetResForm()
        }}
      >
        <DialogContent className="bg-card border-border text-foreground max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{resEditingId ? 'Editar enlace' : 'Añadir enlace'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label>Carpeta</Label>
              <Select value={resDivisionId} onValueChange={setResDivisionId}>
                <SelectTrigger className="bg-muted border-border">
                  <SelectValue placeholder="Elige una carpeta" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NO_DIVISION}>Sin carpeta</SelectItem>
                  {divisions.map((d) => (
                    <SelectItem key={d.id} value={d.id}>
                      {d.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {divisions.length === 0 && (
                <p className="text-xs text-muted-foreground">
                  Aún no hay carpetas. Se crean en «Carpetas», debajo de la lista.
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label>Nombre *</Label>
              <Input
                value={resName}
                onChange={(e) => setResName(e.target.value)}
                className="bg-muted border-border"
                placeholder="Ej: Pago Programa Élite"
              />
            </div>

            <div className="space-y-2">
              <Label>Dirección *</Label>
              <Input
                value={resUrl}
                onChange={(e) => setResUrl(e.target.value)}
                className="bg-muted border-border"
                placeholder="https://..."
              />
            </div>

            <div className="space-y-2">
              <Label>Para qué sirve</Label>
              <Textarea
                value={resDescription}
                onChange={(e) => setResDescription(e.target.value)}
                className="bg-muted border-border"
                rows={2}
                placeholder="Breve nota sobre para qué es este enlace"
              />
            </div>

            <div className="space-y-2">
              <Label>Visible para</Label>
              <p className="text-xs text-muted-foreground -mt-1">
                Si no marcas ninguno, lo verán todos los que acceden a Enlaces.
              </p>
              <div className="grid grid-cols-2 gap-2">
                {RESOURCE_ROLES.map((role) => (
                  <label
                    key={role}
                    className="flex items-center gap-2 text-sm text-foreground bg-muted/60 border border-border rounded-md px-3 py-2 cursor-pointer hover:bg-muted"
                  >
                    <Checkbox checked={resAppliesTo.includes(role)} onCheckedChange={() => toggleResAppliesTo(role)} />
                    {ROLE_LABELS[role]}
                  </label>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-border px-3 py-2">
              <Checkbox
                id="resource-active"
                checked={resActive}
                onCheckedChange={(checked) => setResActive(checked === true)}
              />
              <Label htmlFor="resource-active" className="cursor-pointer">
                Enlace activo
              </Label>
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button variant="outline" onClick={() => setResDialogOpen(false)} disabled={resSubmitting}>
                Cancelar
              </Button>
              <Button onClick={handleResSubmit} disabled={resSubmitting || !resName || !resUrl}>
                {resSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Guardando...
                  </>
                ) : resEditingId ? (
                  'Guardar cambios'
                ) : (
                  'Crear enlace'
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
