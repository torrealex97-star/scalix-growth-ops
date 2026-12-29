'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { tenantUsersQuery } from '@/lib/users'
import { anexarPrivados, guardarPrivados } from '@/lib/user-private'

import { useCallback, useState, useEffect, type ReactNode } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { UserPlus, Loader2, Copy, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import {
  ROLE_LABELS,
  NAV_PAGES,
  paginasDePersona,
  paginasPorDefectoDeRol,
  overrideDesdeSeleccion,
  departamentosComoZonas,
  DEPARTMENT_LABELS,
  type AppRole,
} from '@/lib/auth/permissions'
import { DEPARTAMENTOS_DIRIGIBLES } from '@/lib/formacion/gestion'
import { PageAccessSelector } from '@/components/settings/PageAccessSelector'
import type { User, Role, ContractTemplate, CommissionRule } from '@/lib/types/database'
import { formatNumber, normalizeText } from '@/lib/utils'
import { Chips, Estado, FilaFicha, FilaVacia, MenuFila, Persona, Tabla, sinDecimales } from '@/components/cobros/tabla'
import { Plegado } from '@/components/marketing/graficas'
import { SearchBox } from '@/components/ui/search-box'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { generateUniqueTrackingCode } from '@/lib/tracking'
import { ROLES_SOLO_LO_SUYO } from '@/lib/auth/acceso-por-propiedad'
import { necesitaTrackingCode, presetDeRol } from '@/lib/auth/role-presets'
import { asegurarFichaColaborador } from '@/lib/collaborators/provision'
import { buildDefaultTerms, type ContractTerms } from '@/lib/contracts/terms'
import { ContractTermsEditor, CONTRACT_ROLES } from '@/components/contracts/ContractTermsEditor'
import { useTenant, useTenantId, useSesion } from '@/lib/tenant-context'

type UserWithRole = User & { roles: Role; ficha?: { id: string; porcentaje: number | null } | null }

/** % pactado con una colaboradora: manda el de su ficha y, si no lo tiene, el de su usuario (MONEY.md D11). */
const porcentajePactado = (u: UserWithRole): number | null => {
  const v = u.ficha?.porcentaje ?? u.default_affiliate_commission_percent
  return v == null ? null : Number(v)
}

// Radix no admite un valor vacío en sus opciones.
const SIN_DEPARTAMENTO = 'ninguno'

/** Cómo cobra: sueldo, porcentaje de colaborador o comisiones según las reglas. */
function comoCobra(u: UserWithRole): string {
  const partes = [
    Number(u.base_salary) > 0 && `${sinDecimales(Number(u.base_salary))} al mes`,
    (u as { pays_commissions?: boolean | null }).pays_commissions === false
      ? 'sin comisiones'
      : porcentajePactado(u) !== null
        ? `${formatNumber(porcentajePactado(u) ?? 0)} % de colaborador`
        : u.ficha
          ? 'sin % pactado'
          : null,
  ].filter(Boolean)
  return partes.length ? partes.join(' · ') : '—'
}

function Casilla({
  marcada,
  onCambio,
  titulo,
  children,
}: {
  marcada: boolean
  onCambio: (v: boolean) => void
  titulo: string
  children: ReactNode
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border p-3">
      <input
        type="checkbox"
        checked={marcada}
        onChange={(e) => onCambio(e.target.checked)}
        className="mt-0.5 h-4 w-4 accent-brand-500"
      />
      <span>
        <span className="block text-sm font-medium">{titulo}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{children}</span>
      </span>
    </label>
  )
}

export default function UsersPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const isSuperAdminSesion = !!sesion?.isSuperAdmin
  const [users, setUsers] = useState<UserWithRole[]>([])
  const [roles, setRoles] = useState<Role[]>([])
  const [loading, setLoading] = useState(true)
  const [fallo, setFallo] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [rolFiltro, setRolFiltro] = useState('todos')
  const [ver, setVer] = useState<'activos' | 'sin_acceso'>('activos')
  const [inviteDialog, setInviteDialog] = useState(false)
  const [inviteCommissionPercent, setInviteCommissionPercent] = useState('')
  const [editDialog, setEditDialog] = useState(false)
  const [editingUser, setEditingUser] = useState<UserWithRole | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [resettingId, setResettingId] = useState<string | null>(null)
  const [resetResult, setResetResult] = useState<{ name: string; password: string } | null>(null)
  const [inviteResult, setInviteResult] = useState<{
    email: string
    url: string
    emailed: boolean
    emailError: string | null
  } | null>(null)
  const [generatingSalaries, setGeneratingSalaries] = useState(false)
  const [regeneratingAll, setRegeneratingAll] = useState(false)
  const [viendoComoId, setViendoComoId] = useState<string | null>(null)

  // VER COMO (solo super admin de plataforma): abre la sesión REAL del colaborador en esta pestaña.
  // El endpoint guarda la sesión del super admin en un ticket cifrado y devuelve el enlace mágico;
  // visitarlo canjea la sesión y a partir de ahí TODO el panel es el del colaborador (RLS incluida).
  // El banner ámbar de arriba recuerda siempre en qué modo estás y cómo salir.
  async function verComo(u: UserWithRole) {
    setViendoComoId(u.id)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/admin/ver-como`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: u.id }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) {
        toast.error(j.error || 'No se pudo iniciar Ver como')
        setViendoComoId(null)
        return
      }
      window.location.href = j.url
    } catch {
      toast.error('Error de red')
      setViendoComoId(null)
    }
  }

  // Invite form
  const [inviteEmail, setInviteEmail] = useState('')
  const [invitePersonalEmail, setInvitePersonalEmail] = useState('')
  const [inviteRole, setInviteRole] = useState('')
  const [inviteFullName, setInviteFullName] = useState('')
  const [invitePageOverrides, setInvitePageOverrides] = useState<string[]>([])
  // Contrato opcional al invitar
  const [templates, setTemplates] = useState<ContractTemplate[]>([])
  const [rules, setRules] = useState<CommissionRule[]>([])
  const [sendContract, setSendContract] = useState(false)
  const [contractRoleKey, setContractRoleKey] = useState<AppRole | ''>('')
  const [contractTerms, setContractTerms] = useState<ContractTerms | null>(null)
  const [contractTemplateId, setContractTemplateId] = useState('')
  const [contractTitle, setContractTitle] = useState('')

  // Edit form
  const [editCompanyEmail, setEditCompanyEmail] = useState('')
  const [editPersonalEmail, setEditPersonalEmail] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [editRole, setEditRole] = useState('')
  const [editIsActive, setEditIsActive] = useState(true)
  const [editAffiliatePercent, setEditAffiliatePercent] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editDataScope, setEditDataScope] = useState<'own' | 'team'>('team')
  const soloLoSuyo = ROLES_SOLO_LO_SUYO.includes(roles.find((r) => r.id === editRole)?.key ?? '')
  const [editBaseSalary, setEditBaseSalary] = useState('')
  const [editFijoUnlockType, setEditFijoUnlockType] = useState<'none' | 'sales' | 'revenue'>('none')
  const [editFijoThreshold, setEditFijoThreshold] = useState('')
  const [editMonthlyGoal, setEditMonthlyGoal] = useState('')
  const [editAssignedChannel, setEditAssignedChannel] = useState('')
  const [editMemberStatus, setEditMemberStatus] = useState<'activo' | 'inactivo' | 'prueba'>('activo')
  // Socios y perfiles sin comisión (p.ej. un socio que cobra reparto de beneficio, no comisión de
  // venta): si esto está desmarcado, NUNCA se le genera comisión de closer/setter/afiliado por
  // ningún cobro (lib/commissions/calculator.ts) ni aparece en el Dashboard de Comisiones.
  const [editAffiliateCode, setEditAffiliateCode] = useState('')
  const [editPageOverrides, setEditPageOverrides] = useState<string[]>([])
  // Departamento que dirige un manager: decide qué formación puede crear y editar (ficha C-13).
  const [editDepartamento, setEditDepartamento] = useState('')
  const [editTrackingCode, setEditTrackingCode] = useState('')
  const [regeneratingCode, setRegeneratingCode] = useState(false)
  // QUIÉN COMISIONA (migración 20260923160000): socios y roles sin comisión se marcan aquí.
  // El motor y la proyección futura consultan este flag: sin filas en el ledger, la persona
  // desaparece de TODAS las métricas de comisiones a la vez.
  const [editPaysCommissions, setEditPaysCommissions] = useState(true)
  const [editAlsoCsm, setEditAlsoCsm] = useState(false)

  const fetchData = useCallback(async () => {
    const supabase = createClient()
    const [usersRes, rolesRes, tplRes, rulesRes, fichasRes] = await Promise.all([
      tenantUsersQuery(supabase, tenantId, '*, roles(*)').order('full_name'),
      supabase.from('roles').select('*').order('name'),
      supabase
        .from('contract_templates')
        .select('*')
        .eq('is_active', true)
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false }),
      supabase.from('commission_rules').select('*').eq('tenant_id', tenantId),
      supabase
        .from('collaborator_profiles')
        .select('id, user_id, default_commission_percent')
        .eq('tenant_id', tenantId),
    ])

    setFallo(usersRes.error?.message ?? rolesRes.error?.message ?? fichasRes.error?.message ?? null)
    // Sueldo, fijo, meta y correo personal viven en `user_private`: se anexan a cada fila.
    const fichas = new Map(
      (fichasRes.data ?? []).map((f) => [
        f.user_id as string,
        {
          id: f.id as string,
          porcentaje: f.default_commission_percent == null ? null : Number(f.default_commission_percent),
        },
      ])
    )
    const conFicha = ((usersRes.data ?? []) as UserWithRole[]).map((u) => ({ ...u, ficha: fichas.get(u.id) ?? null }))
    setUsers(await anexarPrivados(supabase, conFicha))
    setRoles(rolesRes.data ?? [])
    setTemplates((tplRes.data ?? []) as ContractTemplate[])
    setRules((rulesRes.data ?? []) as CommissionRule[])
    setLoading(false)
  }, [tenantId])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const openEdit = (user: UserWithRole) => {
    setEditingUser(user)
    setEditCompanyEmail(user.email ?? '')
    setEditPersonalEmail((user as { personal_email?: string | null }).personal_email ?? '')
    setEditRole(user.role_id)
    setEditIsActive(user.is_active)
    setEditAffiliatePercent(String(porcentajePactado(user) ?? ''))
    setEditPhone(user.phone ?? '')
    setEditDataScope(user.data_scope ?? 'team')
    setEditBaseSalary(user.base_salary !== null && user.base_salary !== undefined ? String(user.base_salary) : '')
    {
      const u = user as {
        fijo_unlock_type?: string | null
        fijo_min_sales?: number | null
        fijo_min_revenue?: number | null
      }
      const type = (u.fijo_unlock_type as 'sales' | 'revenue') ?? 'sales'
      const sales = Number(u.fijo_min_sales ?? 0)
      const rev = Number(u.fijo_min_revenue ?? 0)
      if (type === 'revenue' && rev > 0) {
        setEditFijoUnlockType('revenue')
        setEditFijoThreshold(String(rev))
      } else if (sales > 0) {
        setEditFijoUnlockType('sales')
        setEditFijoThreshold(String(sales))
      } else {
        setEditFijoUnlockType('none')
        setEditFijoThreshold('')
      }
    }
    setEditMonthlyGoal(user.monthly_goal !== null && user.monthly_goal !== undefined ? String(user.monthly_goal) : '')
    setEditAssignedChannel(user.assigned_channel ?? '')
    setEditMemberStatus(user.member_status ?? 'activo')
    setEditAffiliateCode(user.affiliate_code ?? '')
    setEditAlsoCsm(!!(user as { also_csm?: boolean | null }).also_csm)
    setEditPaysCommissions((user as { pays_commissions?: boolean | null }).pays_commissions !== false)
    // Páginas permitidas, YA MARCADAS: `page_overrides` si existe; si no, `dept_overrides` expandido;
    // y si no hay nada configurado, lo que su ROL ve por defecto. Antes salía vacío y el admin tenía
    // que adivinar su posición.
    const pageOv = (user as { page_overrides?: string[] | null }).page_overrides
    const rolGuardado = (roles.find((r) => r.id === user.role_id)?.key ?? null) as AppRole | null
    const deptOv = (rolGuardado && departamentosComoZonas(rolGuardado, user.dept_overrides as string[] | null)) || []
    setEditDepartamento(rolGuardado === 'manager' ? ((user.dept_overrides as string[] | null)?.[0] ?? '') : '')
    setEditPageOverrides(
      pageOv && pageOv.length
        ? rolGuardado
          ? paginasDePersona(rolGuardado, pageOv)
          : pageOv
        : deptOv.length
          ? NAV_PAGES.filter((p) => deptOv.includes(p.dept)).map((p) => p.href)
          : paginasPorDefectoDeRol(rolGuardado)
    )
    setEditTrackingCode(user.tracking_code ?? '')
    setEditDialog(true)
  }

  // Cambiar el rol cambia lo que la persona ve: la preselección arranca del rol NUEVO y el admin
  // añade o quita desde ahí. Sin esto, un admin que cambia setter→closer se queda con las páginas
  // del setter y guarda una lista que ya no corresponde a ninguna posición.
  const handleEditRoleChange = (roleId: string) => {
    setEditRole(roleId)
    const key = (roles.find((r) => r.id === roleId)?.key ?? null) as AppRole | null
    setEditPageOverrides(paginasPorDefectoDeRol(key))
  }

  // Regenera de golpe el código de tracking de TODO el equipo, sustituyéndolo por uno privado/opaco.
  // Aviso: los enlaces antiguos (con el utm_term viejo) dejan de atribuir hasta recopiar el enlace nuevo.
  const handleRegenerateAllTrackingCodes = async () => {
    const ok = window.confirm(
      'Se generará un código de tracking privado nuevo para todo el equipo.\n\n' +
        'Los enlaces YA compartidos con el código antiguo dejarán de atribuir agendas/ventas hasta que ' +
        'cada persona recopie su enlace desde la sección Enlaces.\n\n¿Continuar?'
    )
    if (!ok) return
    setRegeneratingAll(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/admin/regenerate-tracking-codes`, { method: 'POST' })
      const json = await res.json()
      if (!res.ok) throw new Error(json.error || 'Error')
      toast.success(`Códigos regenerados: ${json.updated}/${json.total}`, {
        description: 'Recuerda que el equipo debe recopiar sus enlaces desde Enlaces.',
      })
      await fetchData()
    } catch (e) {
      toast.error('No se pudieron regenerar los códigos', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setRegeneratingAll(false)
    }
  }

  const handleRegenerateTrackingCode = async () => {
    if (!editingUser) return
    setRegeneratingCode(true)
    const code = await generateUniqueTrackingCode(createClient(), editingUser.id)
    setEditTrackingCode(code)
    setRegeneratingCode(false)
  }

  // Construye/actualiza las condiciones del contrato para un rol dado. El usuario aún no existe al
  // invitar (id vacío → usa reglas de comisión genéricas del rol); el fijo se edita a mano.
  const recomputeContractTerms = (rk: AppRole) => {
    const roleLabel = ROLE_LABELS[rk] ?? rk
    setContractTerms(
      buildDefaultTerms({ id: '', base_salary: null, default_affiliate_commission_percent: null }, rk, roleLabel, rules)
    )
    setContractTitle(`Contrato ${roleLabel} — ${inviteFullName || inviteEmail || 'colaborador'}`)
    const match = templates.find((t) => t.role_key === rk) ?? templates[0]
    setContractTemplateId(match?.id ?? '')
  }

  const onToggleSendContract = (checked: boolean) => {
    setSendContract(checked)
    if (checked && !contractTerms) {
      const invitedKey = roles.find((r) => r.id === inviteRole)?.key as AppRole | undefined
      const rk: AppRole = invitedKey && CONTRACT_ROLES.includes(invitedKey) ? invitedKey : 'closer'
      setContractRoleKey(rk)
      recomputeContractTerms(rk)
    }
  }

  const onContractRoleChange = (rk: AppRole) => {
    setContractRoleKey(rk)
    recomputeContractTerms(rk)
  }

  const resetInviteForm = () => {
    setInviteEmail('')
    setInvitePersonalEmail('')
    setInviteRole('')
    setInviteFullName('')
    setInvitePageOverrides([])
    setInviteCommissionPercent('')
    setSendContract(false)
    setContractRoleKey('')
    setContractTerms(null)
    setContractTemplateId('')
    setContractTitle('')
  }

  // Mismo criterio al invitar: el rol elige la preselección; el admin ajusta después.
  const handleInviteRoleChange = (roleId: string) => {
    setInviteRole(roleId)
    const key = (roles.find((r) => r.id === roleId)?.key ?? null) as AppRole | null
    setInvitePageOverrides(paginasPorDefectoDeRol(key))
  }

  const handleInvite = async () => {
    if (!inviteEmail || !inviteRole) {
      toast.error('Completa el email y el rol')
      return
    }
    if (sendContract && (!contractTerms || !contractRoleKey)) {
      toast.error('Completa las condiciones del contrato o desactiva el envío')
      return
    }
    const res = await fetch(`/api/${tenant}/evergreen/invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: inviteEmail,
        personalEmail: invitePersonalEmail.trim() || null,
        roleId: inviteRole,
        fullName: inviteFullName,
        pageOverrides:
          overrideDesdeSeleccion(
            (roles.find((r) => r.id === inviteRole)?.key ?? null) as AppRole | null,
            invitePageOverrides
          ) ?? [],
        defaultCommissionPercent: inviteCommissionPercent.trim() || null,
      }),
    })
    const data = await res.json()
    if (!res.ok) {
      toast.error('Error al invitar', { description: data.error })
      return
    }
    if (data.emailed) toast.success(`Email de acceso enviado a ${inviteEmail}`)
    else toast.info('Usuario creado. Comparte el enlace de acceso que se muestra.')

    // Contrato opcional: se crea y envía DESPUÉS de crear la cuenta (necesita el userId del invitado).
    if (sendContract && data.userId && contractTerms) {
      const cRes = await fetch(`/api/${tenant}/evergreen/contracts/team`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: data.userId,
          templateId: contractTemplateId || null,
          title: contractTitle,
          terms: contractTerms,
          roleKey: contractRoleKey || null,
          roleLabel: contractRoleKey ? ROLE_LABELS[contractRoleKey] : null,
          personalEmail: invitePersonalEmail.trim() || null,
        }),
      })
      const cData = await cRes.json()
      if (!cRes.ok) {
        toast.error('Usuario invitado, pero el contrato falló', { description: cData.error })
      } else if (cData.emailed) {
        toast.success(`Contrato enviado por email a ${cData.memberEmail}`)
      } else {
        toast.info('Contrato creado (envío por email no disponible). Comparte el enlace desde Contratos → Equipo.')
      }
    } else if (sendContract && !data.userId) {
      toast.error('No se pudo crear el contrato: falta el ID del usuario invitado. Envíalo desde Contratos → Equipo.')
    }

    setInviteDialog(false)
    setInviteResult({
      email: inviteEmail,
      url: data.inviteUrl,
      emailed: !!data.emailed,
      emailError: data.emailError ?? null,
    })
    resetInviteForm()
    fetchData()
  }

  const handleResetPassword = async (user: UserWithRole) => {
    if (!confirm(`¿Generar una contraseña temporal para ${user.full_name}? La actual dejará de funcionar.`)) return
    setResettingId(user.id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id }),
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error('No se pudo restablecer', { description: data.error })
        return
      }
      setResetResult({ name: user.full_name, password: data.tempPassword })
    } catch {
      toast.error('No se pudo restablecer', { description: 'No hay conexión' })
    } finally {
      setResettingId(null)
    }
  }

  const generateMonthlySalaries = async (): Promise<{ ok: boolean; inserted?: number }> => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/cron/monthly`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok || !data.ok) {
        console.warn('No se pudieron actualizar los sueldos del mes', data?.error)
        return { ok: false }
      }
      return { ok: true, inserted: data.inserted }
    } catch (err) {
      console.warn('Error al llamar al cron de sueldos mensuales', err)
      return { ok: false }
    }
  }

  const handleGenerateSalariesClick = async () => {
    setGeneratingSalaries(true)
    const result = await generateMonthlySalaries()
    setGeneratingSalaries(false)
    if (result.ok) {
      toast.success(`Sueldos del mes actualizados (${result.inserted ?? 0} generados)`)
    } else {
      toast.error('No se pudieron generar los sueldos del mes')
    }
  }

  /** Sin conexión, el botón se quedaba en «Guardando…» para siempre. */
  const enviando = async (fn: () => Promise<void>) => {
    setSubmitting(true)
    try {
      await fn()
    } catch {
      toast.error('No hay conexión', { description: 'Comprueba si se ha guardado antes de repetirlo.' })
    } finally {
      setSubmitting(false)
    }
  }

  const handleEditUser = async () => {
    if (!editingUser) return
    const antes = editingUser as UserWithRole & {
      pays_commissions?: boolean | null
      fijo_unlock_type?: string | null
      fijo_min_sales?: number | null
      fijo_min_revenue?: number | null
    }
    if (
      antes.pays_commissions !== false &&
      !editPaysCommissions &&
      !confirm(
        `${editingUser.full_name} dejará de comisionar.\n\nSe borrarán sus comisiones pendientes de pagar. Las ya pagadas se quedan. ¿Seguir?`
      )
    )
      return
    const supabase = createClient()

    // Cambios de correo (empresa/personal) van por el endpoint: el de empresa
    // toca Supabase Auth (login); el personal solo el perfil.
    const newCompanyEmail = editCompanyEmail.trim().toLowerCase()
    const newPersonalEmail = editPersonalEmail.trim().toLowerCase()
    const currentPersonalEmail = (
      (editingUser as { personal_email?: string | null }).personal_email ?? ''
    ).toLowerCase()
    const companyChanged = !!newCompanyEmail && newCompanyEmail !== (editingUser.email ?? '').toLowerCase()
    const personalChanged = newPersonalEmail !== currentPersonalEmail
    if (companyChanged && !newCompanyEmail) {
      toast.error('El correo de empresa no puede quedar vacío')
      return
    }
    if (companyChanged || personalChanged) {
      const emRes = await fetch(`/api/${tenant}/evergreen/users`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: editingUser.id,
          ...(companyChanged ? { companyEmail: newCompanyEmail } : {}),
          ...(personalChanged ? { personalEmail: newPersonalEmail || null } : {}),
        }),
      })
      const emData = await emRes.json()
      if (!emRes.ok) {
        toast.error('No se pudieron actualizar los correos', { description: emData.error })
        return
      }
      if (companyChanged) {
        toast.warning('Correo de empresa cambiado', {
          description: 'Actualízalo también en Calendly/GHL (casan por email) para no perder la atribución de agendas.',
          duration: 8000,
        })
      }
    }

    const nuevoPorcentaje = editAffiliatePercent.trim() ? Number(editAffiliatePercent) : null
    if (nuevoPorcentaje !== null && !(nuevoPorcentaje >= 0 && nuevoPorcentaje <= 100)) {
      toast.error('El porcentaje debe estar entre 0 y 100')
      return
    }
    const parsedBaseSalary = editBaseSalary ? parseFloat(editBaseSalary) : null

    // Si el rol destino necesita tracking_code y aún no tiene, lo generamos.
    let trackingCode = editTrackingCode.trim() || null
    const newRoleKey = roles.find((r) => r.id === editRole)?.key as AppRole | undefined
    if (!trackingCode && necesitaTrackingCode(newRoleKey)) {
      trackingCode = await generateUniqueTrackingCode(supabase, editingUser.id)
    }

    const { data: guardado, error: errorGuardar } = await supabase
      .from('users')
      .update({
        role_id: editRole,
        is_active: editIsActive,
        phone: editPhone || null,
        default_affiliate_commission_percent: nuevoPorcentaje,
        data_scope: ROLES_SOLO_LO_SUYO.includes(newRoleKey ?? '') ? 'own' : editDataScope,
        assigned_channel: editAssignedChannel || null,
        member_status: editMemberStatus,
        pays_commissions: editPaysCommissions,
        // Solo si cambia: así guardar a cualquier otra persona no depende de que la columna exista ya.
        ...(editAlsoCsm !== !!(editingUser as { also_csm?: boolean | null }).also_csm ? { also_csm: editAlsoCsm } : {}),
        affiliate_code: editAffiliateCode || null,
        dept_overrides: newRoleKey === 'manager' && editDepartamento ? [editDepartamento] : null,
        // Igual que su rol = null: hereda y sigue los cambios del rol. Distinta = lista explícita.
        page_overrides: overrideDesdeSeleccion(newRoleKey ?? null, editPageOverrides),
        tracking_code: trackingCode,
      })
      .eq('id', editingUser.id)
      .select('id')
    // Sin permiso, la base de datos no da error: simplemente no cambia ninguna fila.
    const error =
      errorGuardar ?? (guardado?.length ? null : { message: 'No tienes permiso para editar a esta persona' })

    // Datos económicos privados: a `user_private`, no a `users` (que ve todo el equipo). SOLO los que cambian: si al
    // abrir la ficha no se pudieron leer, los campos salen vacíos y guardarlos todos borraba el sueldo y la meta.
    const minVentas = editFijoUnlockType === 'sales' && editFijoThreshold ? parseInt(editFijoThreshold, 10) : 0
    const minFacturado = editFijoUnlockType === 'revenue' && editFijoThreshold ? parseFloat(editFijoThreshold) : 0
    const meta = editMonthlyGoal ? parseFloat(editMonthlyGoal) : null
    const cambiaSueldo = parsedBaseSalary !== (antes.base_salary != null ? Number(antes.base_salary) : null)
    const cambiaFijo =
      minVentas !== (antes.fijo_unlock_type === 'revenue' ? 0 : Number(antes.fijo_min_sales ?? 0)) ||
      minFacturado !== (antes.fijo_unlock_type === 'revenue' ? Number(antes.fijo_min_revenue ?? 0) : 0)
    const { error: errorPrivados } = error
      ? { error: null }
      : await guardarPrivados(supabase, editingUser.id, {
          ...(cambiaSueldo ? { base_salary: parsedBaseSalary } : {}),
          ...(cambiaFijo
            ? {
                fijo_unlock_type: editFijoUnlockType === 'none' ? 'sales' : editFijoUnlockType,
                fijo_min_sales: minVentas,
                fijo_min_revenue: minFacturado,
              }
            : {}),
          ...(meta !== (antes.monthly_goal != null ? Number(antes.monthly_goal) : null) ? { monthly_goal: meta } : {}),
        })

    if (error || errorPrivados) {
      toast.error('Error al actualizar el usuario', { description: (error ?? errorPrivados)?.message })
      return
    }

    // El % que manda es el de la ficha: sin esto, cambiarlo aquí no tenía ningún efecto. Solo cuenta para ventas
    // nuevas; cada venta guarda el suyo.
    if (editingUser.ficha && nuevoPorcentaje !== porcentajePactado(editingUser)) {
      const res = await fetch(`/api/${tenant}/evergreen/colaboradores`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editingUser.ficha.id, defaultCommissionPercent: nuevoPorcentaje }),
      }).catch(() => null)
      if (!res?.ok) {
        toast.error('No se ha podido cambiar su comisión', { description: 'El resto se ha guardado. Prueba otra vez.' })
        fetchData()
        return
      }
    }

    // Al EXENTAR de comisiones, purgar sus comisiones pendientes ya generadas (server-side:
    // borra solo positivas no liquidadas — las liquidadas y los espejos de devolución quedan).
    if (!editPaysCommissions) {
      const purgeRes = await fetch(`/api/${tenant}/evergreen/users`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: editingUser.id, paysCommissions: false }),
      })
      const purgeData = await purgeRes.json()
      if (!purgeRes.ok) {
        toast.error('Usuario exento, pero no se pudieron purgar sus comisiones pendientes', {
          description: purgeData.error,
        })
      } else if (purgeData.purgadas > 0) {
        toast.info(`${purgeData.purgadas} comisiones pendientes eliminadas`, {
          description: 'Eran comisiones ya generadas que ya no le corresponden por estar exento.',
        })
      }
    }

    // ALTA COMO COLABORADOR DESDE EDITAR USUARIO: cambiar el rol a Colaborador (affiliate) crea su ficha
    // estándar (la que activa su dashboard) con el MISMO tracking_code como código público. Idempotente.
    if (presetDeRol(newRoleKey)?.fichaColaborador) {
      const ficha = await asegurarFichaColaborador(supabase, {
        tenantId,
        userId: editingUser.id,
        nombre: editingUser.full_name || editingUser.email,
        codigo: trackingCode ?? editAffiliateCode,
        porcentaje: editAffiliatePercent,
      })
      if (!ficha.ok) {
        toast.error('El usuario se actualizó, pero no se pudo crear su ficha de colaborador', {
          description: ficha.error,
        })
      }
    }

    toast.success('Usuario actualizado')
    setEditDialog(false)
    fetchData()

    if (cambiaSueldo && parsedBaseSalary && parsedBaseSalary > 0) {
      const result = await generateMonthlySalaries()
      if (result.ok) {
        toast.success(`Sueldos del mes actualizados (${result.inserted ?? 0} generados)`)
      }
    }
  }

  const handleDeleteUser = async (user: UserWithRole) => {
    if (
      !confirm(
        `¿Eliminar a ${user.full_name} definitivamente?\n\n` +
          `Se borrará su acceso (login) y su ficha. Esto NO se puede deshacer.\n` +
          `Si tiene ventas, agendas, comisiones o contratos asociados, se bloqueará ` +
          `y deberás desactivarlo en su lugar.`
      )
    )
      return
    setDeletingId(user.id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/users?userId=${encodeURIComponent(user.id)}`, {
        method: 'DELETE',
      })
      const data = await res.json()
      if (!res.ok) {
        toast.error('No se pudo eliminar', { description: data.error, duration: 8000 })
        return
      }
      toast.success(`${user.full_name} eliminado`)
      fetchData()
    } catch (e) {
      toast.error('No se pudo eliminar', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setDeletingId(null)
    }
  }

  const deEstado = users.filter((u) => (ver === 'activos' ? u.is_active : !u.is_active))
  const buscado = normalizeText(q.trim())
  const visibles = deEstado.filter(
    (u) =>
      (rolFiltro === 'todos' || u.role_id === rolFiltro) &&
      (!buscado || normalizeText(`${u.full_name} ${u.email} ${u.tracking_code ?? ''}`).includes(buscado))
  )
  const inactivos = users.filter((u) => !u.is_active).length
  const rolesEnUso = roles.filter((r) => users.some((u) => u.role_id === r.id))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Usuarios</h1>
          <p className="text-muted-foreground text-sm mt-1">Quién entra en la app, qué ve y cómo cobra</p>
        </div>
        <div className="flex items-center gap-2">
          <Button onClick={() => setInviteDialog(true)}>
            <UserPlus /> Invitar a alguien
          </Button>
          <MenuFila
            etiqueta="Más acciones"
            acciones={[
              {
                texto: generatingSalaries ? 'Creando sueldos…' : 'Crear los sueldos de este mes',
                onClick: () => void handleGenerateSalariesClick(),
                disabled: generatingSalaries,
              },
              {
                texto: regeneratingAll ? 'Cambiando códigos…' : 'Cambiar los códigos de todos',
                onClick: () => void handleRegenerateAllTrackingCodes(),
                disabled: regeneratingAll,
                peligro: true,
              },
            ]}
          />
        </div>
      </div>

      {loading ? (
        <Skeleton className="h-48" />
      ) : fallo ? (
        <div className="rounded-lg border border-border p-8 text-center text-sm" role="alert">
          <p>No se ha podido cargar el equipo.</p>
          <p className="mt-1 text-xs text-muted-foreground">{fallo}</p>
          <button type="button" onClick={() => void fetchData()} className="mt-3 text-brand-400 hover:underline">
            Reintentar
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <SearchBox value={q} onChange={setQ} placeholder="Nombre, correo o código…" className="w-full sm:w-72" />
            <Select value={rolFiltro} onValueChange={setRolFiltro}>
              <SelectTrigger className="h-9 w-48" aria-label="Rol">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los roles</SelectItem>
                {rolesEnUso.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {ROLE_LABELS[r.key as AppRole] ?? r.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(inactivos > 0 || ver === 'sin_acceso') && (
              <Chips
                etiqueta="Acceso"
                valor={ver}
                onCambio={setVer}
                opciones={[
                  { key: 'activos', label: 'Con acceso', n: users.length - inactivos },
                  { key: 'sin_acceso', label: 'Sin acceso', n: inactivos },
                ]}
              />
            )}
          </div>

          <Tabla columnas={['Persona', 'Rol', 'Cómo cobra', 'Código de enlaces', '']} minimo="min-w-[720px]">
            {!visibles.length && (
              <FilaVacia columnas={5}>
                {deEstado.length ? 'Nadie coincide con la búsqueda.' : 'Todavía no hay nadie en el equipo.'}
              </FilaVacia>
            )}
            {visibles.map((user) => {
              const roleKey = user.roles?.key as AppRole
              return (
                <FilaFicha key={user.id} href={null} onAbrir={() => openEdit(user)}>
                  <td className="max-w-72 p-3">
                    <Persona
                      href={null}
                      onAbrir={() => openEdit(user)}
                      nombre={user.full_name || user.email}
                      detalle={user.email}
                    />
                  </td>
                  <td className="p-3">
                    <span className="flex flex-wrap items-center gap-2">
                      {ROLE_LABELS[roleKey] || user.roles?.name || '—'}
                      {user.member_status === 'prueba' && <Estado tono="ambar">En prueba</Estado>}
                    </span>
                  </td>
                  <td className="p-3 text-muted-foreground">{comoCobra(user)}</td>
                  <td className="p-3 font-mono text-xs text-muted-foreground">{user.tracking_code || '—'}</td>
                  <td className="p-3">
                    <div className="flex justify-end">
                      <MenuFila
                        etiqueta={`Acciones de ${user.full_name}`}
                        acciones={[
                          { texto: 'Editar', onClick: () => openEdit(user) },
                          // Abre su panel exactamente como lo ve ella.
                          isSuperAdminSesion && {
                            texto: 'Ver como esta persona',
                            onClick: () => verComo(user),
                            disabled: viendoComoId === user.id,
                          },
                          {
                            texto: 'Dar contraseña nueva',
                            onClick: () => void handleResetPassword(user),
                            disabled: resettingId === user.id,
                          },
                          {
                            texto: 'Eliminar',
                            onClick: () => void handleDeleteUser(user),
                            disabled: deletingId === user.id,
                            peligro: true,
                          },
                        ]}
                      />
                    </div>
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
        </>
      )}

      {/* Invite Dialog */}
      <Dialog
        open={inviteDialog}
        onOpenChange={(o) => {
          setInviteDialog(o)
          if (!o) resetInviteForm()
        }}
      >
        <DialogContent className="bg-card border-border text-foreground max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Invitar a alguien</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label>Nombre completo</Label>
              <Input
                type="text"
                value={inviteFullName}
                onChange={(e) => setInviteFullName(e.target.value)}
                className="bg-muted border-border"
                placeholder="Nombre Apellido"
              />
            </div>
            <div className="space-y-2">
              <Label>Correo de empresa *</Label>
              <Input
                type="email"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="bg-muted border-border"
                placeholder="usuario@empresa.com"
              />
              <p className="text-xs text-muted-foreground">
                Con este entra a la app y se conectan sus calendarios (Calendly/GHL). Se usa para todo salvo el
                contrato.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Correo personal (opcional)</Label>
              <Input
                type="email"
                value={invitePersonalEmail}
                onChange={(e) => setInvitePersonalEmail(e.target.value)}
                className="bg-muted border-border"
                placeholder="nombre@ejemplo.com"
              />
              <p className="text-xs text-muted-foreground">
                Solo para el contrato: recibe copia de la firma. Puedes marcarlo ahora para que el contrato salga a
                ambos correos.
              </p>
            </div>
            <div className="space-y-2">
              <Label>Rol *</Label>
              <Select value={inviteRole} onValueChange={handleInviteRoleChange}>
                <SelectTrigger className="bg-muted border-border">
                  <SelectValue placeholder="Seleccionar rol..." />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  {roles.map((r) => (
                    <SelectItem key={r.id} value={r.id}>
                      {r.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {presetDeRol(roles.find((r) => r.id === inviteRole)?.key)?.fichaColaborador && (
              <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-3">
                <div>
                  <p className="text-sm font-medium">Alta estándar de colaboradora</p>
                  <p className="text-xs text-muted-foreground">
                    Se crea sola, sin marcar nada: su ficha de colaboradora con código de referido, el dashboard
                    estándar, visibilidad solo de sus propios datos y comisiones activas. Contrato de equipo opcional
                    abajo.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label>% de comisión (opcional)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={inviteCommissionPercent}
                    onChange={(e) => setInviteCommissionPercent(e.target.value)}
                    className="bg-muted border-border"
                    placeholder="Se puede fijar después en Colaboradores"
                  />
                </div>
              </div>
            )}

            {inviteRole && (
              <Plegado titulo="Páginas que puede ver" resumen="las de su rol">
                <PageAccessSelector value={invitePageOverrides} onChange={setInvitePageOverrides} />
                <p className="mt-2 text-xs text-muted-foreground">
                  Ya está marcado lo que ve su rol. Añade o quita páginas; si lo dejas igual, seguirá los cambios del
                  rol.
                </p>
              </Plegado>
            )}

            {/* Contrato opcional: si se activa, al invitar se crea y envía el contrato en un solo paso */}
            <div className="rounded-lg border border-border bg-muted/30 p-3 space-y-3">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendContract}
                  onChange={(e) => onToggleSendContract(e.target.checked)}
                  className="w-4 h-4 rounded border-border bg-muted accent-brand-500"
                />
                <span className="text-sm text-foreground">Enviar contrato al invitar</span>
              </label>
              {sendContract && templates.length === 0 && (
                <p className="text-xs text-amber-400">
                  No hay plantillas activas. Crea una en Contratos → Plantillas antes de enviar el contrato.
                </p>
              )}
              {sendContract && (
                <ContractTermsEditor
                  roleKey={contractRoleKey}
                  onRoleChange={onContractRoleChange}
                  terms={contractTerms}
                  onTermsChange={setContractTerms}
                  templateId={contractTemplateId}
                  onTemplateChange={setContractTemplateId}
                  templates={templates}
                  title={contractTitle}
                  onTitleChange={setContractTitle}
                />
              )}
            </div>

            <div className="flex justify-end gap-3 pt-2">
              <Button
                variant="outline"
                onClick={() => {
                  setInviteDialog(false)
                  resetInviteForm()
                }}
                disabled={submitting}
              >
                Cancelar
              </Button>
              <Button onClick={() => void enviando(handleInvite)} disabled={submitting || !inviteEmail || !inviteRole}>
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Enviando...
                  </>
                ) : sendContract ? (
                  'Invitar y enviar contrato'
                ) : (
                  'Enviar invitación'
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reset password result Dialog */}
      <Dialog open={!!resetResult} onOpenChange={(o) => !o && setResetResult(null)}>
        <DialogContent className="bg-card border-border text-foreground max-w-md">
          <DialogHeader>
            <DialogTitle>Contraseña temporal generada</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <p className="text-sm text-muted-foreground">
              Comparte esta contraseña con <span className="text-foreground">{resetResult?.name}</span> por un canal
              seguro. Debería cambiarla al entrar. No se volverá a mostrar.
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-muted border border-border rounded-lg px-3 py-2.5 text-sm font-mono select-all">
                {resetResult?.password}
              </code>
              <Button
                variant="outline"
                size="icon"
                onClick={() => {
                  if (resetResult?.password) {
                    navigator.clipboard?.writeText(resetResult.password)
                    toast.success('Copiada al portapapeles')
                  }
                }}
                title="Copiar"
              >
                <Copy className="w-4 h-4" />
              </Button>
            </div>
            <div className="flex justify-end pt-1">
              <Button onClick={() => setResetResult(null)}>Hecho</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Invite result Dialog — enlace de crear contraseña */}
      <Dialog open={!!inviteResult} onOpenChange={(o) => !o && setInviteResult(null)}>
        <DialogContent className="bg-card border-border text-foreground max-w-md">
          <DialogHeader>
            <DialogTitle>Invitación creada</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            {inviteResult?.emailed ? (
              <div className="rounded-lg border border-border p-3 text-sm">
                Correo para <b>crear contraseña</b> enviado a{' '}
                <span className="text-foreground">{inviteResult.email}</span>.
              </div>
            ) : (
              <div className="rounded-lg border border-border p-3 text-sm">
                {inviteResult?.emailError ? (
                  <>
                    No se pudo enviar el correo ({inviteResult.emailError}). Comparte este enlace de{' '}
                    <b>crear contraseña</b> con el miembro:
                  </>
                ) : (
                  <>
                    El envío de correos no está configurado. Comparte este enlace de <b>crear contraseña</b> con el
                    miembro:
                  </>
                )}
              </div>
            )}
            <p className="text-sm text-muted-foreground">
              Con este enlace crea su contraseña y entra directamente (sin pasar por &quot;he olvidado&quot;).
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-muted border border-border rounded-lg px-3 py-2.5 text-xs text-brand-300 font-mono break-all select-all">
                {inviteResult?.url}
              </code>
              <Button
                variant="outline"
                size="icon"
                onClick={() => {
                  if (inviteResult?.url) {
                    navigator.clipboard?.writeText(inviteResult.url)
                    toast.success('Enlace copiado')
                  }
                }}
                title="Copiar"
              >
                <Copy className="w-4 h-4" />
              </Button>
            </div>
            <div className="flex justify-end pt-1">
              <Button onClick={() => setInviteResult(null)}>Hecho</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={editDialog} onOpenChange={setEditDialog}>
        <DialogContent className="bg-card border-border text-foreground max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingUser?.full_name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <Tabs key={editingUser?.id} defaultValue="datos">
              <TabsList>
                <TabsTrigger value="datos">Datos</TabsTrigger>
                <TabsTrigger value="acceso">Acceso</TabsTrigger>
                <TabsTrigger value="cobra">Cómo cobra</TabsTrigger>
                <TabsTrigger value="enlaces">Enlaces</TabsTrigger>
              </TabsList>
              <TabsContent value="datos" className="mt-4 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Correo de empresa</Label>
                    <Input
                      aria-label="Correo de empresa"
                      type="email"
                      value={editCompanyEmail}
                      onChange={(e) => setEditCompanyEmail(e.target.value)}
                      className="bg-muted border-border"
                      placeholder="usuario@empresa.com"
                    />
                    <p className="text-xs text-muted-foreground">
                      Con este entra en la app. Si lo cambias, cámbialo también en su calendario o sus agendas dejarán
                      de contar.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label>Correo personal</Label>
                    <Input
                      aria-label="Correo personal"
                      type="email"
                      value={editPersonalEmail}
                      onChange={(e) => setEditPersonalEmail(e.target.value)}
                      className="bg-muted border-border"
                      placeholder="nombre@ejemplo.com"
                    />
                    <p className="text-xs text-muted-foreground">
                      Solo para el contrato (firma + copia). Déjalo vacío para no usarlo.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label>Teléfono</Label>
                    <Input
                      aria-label="Teléfono"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      className="bg-muted border-border"
                      placeholder="+34 600 000 000"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Situación</Label>
                    <Select
                      value={editMemberStatus}
                      onValueChange={(v) => setEditMemberStatus(v as 'activo' | 'inactivo' | 'prueba')}
                    >
                      <SelectTrigger aria-label="Situación" className="bg-muted border-border">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        <SelectItem value="activo">Activo</SelectItem>
                        <SelectItem value="inactivo">Inactivo</SelectItem>
                        <SelectItem value="prueba">Prueba</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </TabsContent>
              <TabsContent value="acceso" className="mt-4 space-y-4">
                <Casilla marcada={editIsActive} onCambio={setEditIsActive} titulo="Puede entrar en la app">
                  Si lo quitas pierde el acceso, pero se conserva su historial.
                </Casilla>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Rol</Label>
                    <Select value={editRole} onValueChange={handleEditRoleChange}>
                      <SelectTrigger aria-label="Rol" className="bg-muted border-border">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        {roles.map((r) => (
                          <SelectItem key={r.id} value={r.id}>
                            {r.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Visibilidad de datos</Label>
                    <Select
                      value={soloLoSuyo ? 'own' : editDataScope}
                      disabled={soloLoSuyo}
                      onValueChange={(v) => setEditDataScope(v as 'own' | 'team')}
                    >
                      <SelectTrigger aria-label="Visibilidad de datos" className="bg-muted border-border">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        <SelectItem value="team">Todo el equipo (ve ventas/agendas de todos)</SelectItem>
                        <SelectItem value="own">Solo lo suyo (sus ventas/agendas/contactos)</SelectItem>
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      {soloLoSuyo
                        ? 'Setters, closers y colaboradoras ven siempre solo sus leads.'
                        : 'Admin y director siempre ven todo. La adscripción se controla aparte.'}
                    </p>
                  </div>
                </div>
                {roles.find((r) => r.id === editRole)?.key === 'manager' && (
                  <div className="space-y-2">
                    <Label htmlFor="edit-departamento">Departamento que dirige</Label>
                    <Select
                      value={editDepartamento || SIN_DEPARTAMENTO}
                      onValueChange={(v) => setEditDepartamento(v === SIN_DEPARTAMENTO ? '' : v)}
                    >
                      <SelectTrigger id="edit-departamento" className="bg-muted border-border">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        <SelectItem value={SIN_DEPARTAMENTO}>Sin asignar</SelectItem>
                        {DEPARTAMENTOS_DIRIGIBLES.map((d) => (
                          <SelectItem key={d} value={d}>
                            {DEPARTMENT_LABELS[d]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      Podrá crear y editar la formación de los roles de este departamento.
                    </p>
                  </div>
                )}
                <Casilla marcada={editAlsoCsm} onCambio={setEditAlsoCsm} titulo="También hace seguimiento de clientes">
                  Mantiene su rol y además ve a todos los clientes y puede mover su recorrido y sus fechas.
                </Casilla>
                <Plegado titulo="Páginas que puede ver" resumen={`${formatNumber(editPageOverrides.length)} marcadas`}>
                  <PageAccessSelector value={editPageOverrides} onChange={setEditPageOverrides} />
                  <p className="mt-2 text-xs text-muted-foreground">
                    Marcado = lo que ve su rol. Añade o quita páginas; si lo dejas igual, seguirá los cambios del rol.
                  </p>
                </Plegado>
              </TabsContent>
              <TabsContent value="cobra" className="mt-4 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Sueldo base mensual (€)</Label>
                    <Input
                      aria-label="Sueldo base mensual (€)"
                      type="number"
                      min="0"
                      step="0.01"
                      value={editBaseSalary}
                      onChange={(e) => setEditBaseSalary(e.target.value)}
                      className="bg-muted border-border"
                      placeholder="1500.00"
                    />
                    <p className="text-xs text-muted-foreground">Se apunta solo cada mes en Gastos, como Sueldos.</p>
                  </div>
                  <div className="space-y-2">
                    <Label>Meta mensual</Label>
                    <Input
                      aria-label="Meta mensual"
                      type="number"
                      min="0"
                      step="0.01"
                      value={editMonthlyGoal}
                      onChange={(e) => setEditMonthlyGoal(e.target.value)}
                      className="bg-muted border-border"
                      placeholder="10000"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Condición para desbloquear el fijo</Label>
                  <div className="flex gap-2">
                    <Select
                      value={editFijoUnlockType}
                      onValueChange={(v) => setEditFijoUnlockType(v as 'none' | 'sales' | 'revenue')}
                    >
                      <SelectTrigger
                        aria-label="Condición para desbloquear el fijo"
                        className="bg-muted border-border w-44"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        <SelectItem value="none">Sin condición</SelectItem>
                        <SelectItem value="sales">Por nº de ventas</SelectItem>
                        <SelectItem value="revenue">Por facturación (€)</SelectItem>
                      </SelectContent>
                    </Select>
                    {editFijoUnlockType !== 'none' && (
                      <Input
                        type="number"
                        min="0"
                        step={editFijoUnlockType === 'revenue' ? '0.01' : '1'}
                        value={editFijoThreshold}
                        onChange={(e) => setEditFijoThreshold(e.target.value)}
                        className="bg-muted border-border flex-1"
                        placeholder={editFijoUnlockType === 'revenue' ? '5000' : '2'}
                      />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Debe alcanzar el mínimo en el mes para cobrar su fijo (lo verá como progreso en su dashboard). Una
                    reserva y su pago completado cuentan como 1 venta.
                  </p>
                </div>
                <Casilla marcada={editPaysCommissions} onCambio={setEditPaysCommissions} titulo="Cobra comisiones">
                  Quítalo para un socio u otra persona que cobra de otra manera: no se le genera comisión por ningún
                  cobro. El porcentaje de closers y setters se fija en Reglas de comisión.
                </Casilla>
                {editPaysCommissions && (
                  <>
                    {' '}
                    <div className="space-y-2">
                      <Label>Comisión de colaboradora pactada (%)</Label>
                      <Input
                        aria-label="Comisión de colaboradora pactada (%)"
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={editAffiliatePercent}
                        onChange={(e) => setEditAffiliatePercent(e.target.value)}
                        className="bg-muted border-border"
                      />
                      <p className="text-xs text-muted-foreground">
                        La que hayáis acordado con esta persona. Cuenta para sus ventas nuevas.
                      </p>
                    </div>
                  </>
                )}
              </TabsContent>
              <TabsContent value="enlaces" className="mt-4 space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Código de enlaces</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        aria-label="Código de enlaces"
                        value={editTrackingCode}
                        onChange={(e) => setEditTrackingCode(e.target.value)}
                        className="bg-muted border-border font-mono"
                        placeholder="ej. s7k2m9qp"
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        onClick={handleRegenerateTrackingCode}
                        disabled={regeneratingCode}
                        title="Generar / regenerar código"
                      >
                        {regeneratingCode ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <RefreshCw className="w-4 h-4" />
                        )}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Va dentro de sus enlaces para saber qué agendas y ventas trae. Si lo cambias, los enlaces que ya
                      compartió dejan de contar.
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label>Canal asignado</Label>
                    <Select
                      value={editAssignedChannel || '__none__'}
                      onValueChange={(v) => setEditAssignedChannel(v === '__none__' ? '' : v)}
                    >
                      <SelectTrigger aria-label="Canal asignado" className="bg-muted border-border">
                        <SelectValue placeholder="Seleccionar canal..." />
                      </SelectTrigger>
                      <SelectContent className="bg-card border-border">
                        <SelectItem value="__none__">— Sin asignar —</SelectItem>
                        <SelectItem value="Meta Ads">Meta Ads</SelectItem>
                        <SelectItem value="Google Ads">Google Ads</SelectItem>
                        <SelectItem value="Orgánico">Orgánico</SelectItem>
                        <SelectItem value="Todos">Todos</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Código de colaborador</Label>
                  <Input
                    aria-label="Código de colaborador"
                    value={editAffiliateCode}
                    onChange={(e) => setEditAffiliateCode(e.target.value)}
                    className="bg-muted border-border"
                    placeholder="ej. juan10"
                  />
                  <p className="text-xs text-muted-foreground">
                    El antiguo. El que cuenta está en su ficha de Colaboradoras.
                  </p>
                </div>
              </TabsContent>
            </Tabs>
            <div className="flex justify-end gap-3 pt-2">
              <Button variant="outline" onClick={() => setEditDialog(false)} disabled={submitting}>
                Cancelar
              </Button>
              <Button onClick={() => void enviando(handleEditUser)} disabled={submitting}>
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    Guardando...
                  </>
                ) : (
                  'Guardar'
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
