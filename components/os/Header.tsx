'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  Menu,
  Bell,
  AlertTriangle,
  ChevronDown,
  ChevronsUpDown,
  Check,
  X,
  CalendarClock,
  PhoneCall,
  Loader2,
  Activity,
  Eye,
  LogOut,
  ShieldCheck,
  UserRound,
  Bot,
  Building2,
  Settings2,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ROLE_LABELS, ROLE_COLORS, isLeadership, type AppRole } from '@/lib/auth/permissions'
import { createClient } from '@/lib/supabase/client'
import { getInitials, cn, formatDateTime } from '@/lib/utils'
import { FeedbackDialog } from '@/components/os/FeedbackDialog'
import { GlobalSearch } from '@/components/os/GlobalSearch'
import { useTenant, useTenantId } from '@/lib/tenant-context'
import type { TenantBranding } from '@/lib/tenant-branding'
import type { AppointmentStatus, User } from '@/lib/types/database'
import type { Alerta } from '@/lib/metrics/alertas'
import { ETAPAS_TERMINADAS, textoCuando } from '@/lib/agenda/cuando-volver'
import { businessEndOfDay, businessToday } from '@/lib/dates/business'
import { esFalloVisible, pedir } from '@/lib/ui/pedir'
import { toast } from 'sonner'
import { canViewPaymentInbox } from '@/lib/sales/payment-inbox-access'
import { PaymentInbox } from '@/components/sales/PaymentInbox'
import { loadPaymentInbox } from '@/lib/sales/payment-inbox-client'
import { performLogout } from '@/lib/auth/logout'

interface HeaderProps {
  user: User & { roles: { key: string; name: string } }
  onMenuClick: () => void
  menuOpen?: boolean
  title?: string
  isSuperAdmin?: boolean
  branding: TenantBranding
}

type MissingLinkAppt = { id: string; appointment_datetime: string; contacts: { full_name: string | null } | null }
type PendingAttendance = MissingLinkAppt
type SeguimientoHoy = { id: string; followup_at: string; contacts: { full_name: string | null } | null }
type TenantOption = { slug: string; name: string }
const UNRESOLVED_STATUSES: AppointmentStatus[] = ['scheduled', 'confirmed', 'rescheduled']

const TOPE_SIN_ENLACE = 30
const TOPE_ASISTENCIA = 20
const TOPE_SEGUIMIENTOS = 20
/** La lectura está limitada: al llegar al tope hay esas o más, y se dice. */
const conTope = (n: number, tope: number) => (n >= tope ? `${tope}+` : String(n))

/** Un asunto por renglón; se despliega para resolverlo uno a uno. */
function GrupoAvisos({
  icono: Icono,
  total,
  titulo,
  children,
}: {
  icono: React.ElementType
  total: string
  titulo: string
  children: React.ReactNode
}) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/10 text-amber-400">
          <Icono className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 text-sm font-medium text-foreground">{titulo}</span>
        <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-amber-400">
          {total}
        </span>
        <ChevronDown
          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      {children}
    </details>
  )
}

export function Header({ user, onMenuClick, menuOpen = false, title, isSuperAdmin, branding }: HeaderProps) {
  const [logoFailed, setLogoFailed] = useState(false)
  const role = user.roles.key as AppRole
  const tenant = useTenant()
  const tenantId = useTenantId()
  const tenantBrandName = branding.name
  useEffect(() => setLogoFailed(false), [branding.logoUrl])
  const router = useRouter()
  const [paymentCount, setPaymentCount] = useState(0)
  const [missing, setMissing] = useState<MissingLinkAppt[]>([])
  const [pendingAttendance, setPendingAttendance] = useState<PendingAttendance[]>([])
  const [seguimientos, setSeguimientos] = useState<SeguimientoHoy[]>([])
  const [updatingAttendance, setUpdatingAttendance] = useState<string | null>(null)
  const [tenants, setTenants] = useState<TenantOption[]>([])
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [metricAlerts, setMetricAlerts] = useState<Alerta[]>([])
  const [metricAlertsLoaded, setMetricAlertsLoaded] = useState(false)
  const [metricAlertsLoading, setMetricAlertsLoading] = useState(false)
  const [metricAlertsError, setMetricAlertsError] = useState<string | null>(null)
  const [metricAlertsRetry, setMetricAlertsRetry] = useState(0)
  const [loggingOut, setLoggingOut] = useState(false)

  // Receipts become visible tasks before the notification popover is opened.
  useEffect(() => {
    setPaymentCount(0)
    if (!canViewPaymentInbox(role, isSuperAdmin)) return
    const controller = new AbortController()
    const refreshPayments = async () => {
      try {
        const body = await loadPaymentInbox({ tenant, userId: user.id, role, isSuperAdmin: !!isSuperAdmin })
        if (!controller.signal.aborted) setPaymentCount(body.total)
      } catch {
        /* The opened inbox displays read failures and a retry action. */
      }
    }
    void refreshPayments()
    const onFocus = () => {
      void refreshPayments()
    }
    window.addEventListener('focus', onFocus)
    window.addEventListener('growthops:payment-inbox-changed', onFocus)
    return () => {
      controller.abort()
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('growthops:payment-inbox-changed', onFocus)
    }
  }, [tenant, user.id, role, isSuperAdmin])

  // Alerta de obligación: agendas ASISTIDAS (show) SIN enlace de llamada (recording_url). El closer
  // debe añadirlo. Liderazgo ve todas; el resto solo las suyas (además la RLS por scope las acota).
  useEffect(() => {
    let active = true
    ;(async () => {
      const sb = createClient()
      let q = sb
        .from('appointments')
        .select('id, appointment_datetime, contacts(full_name)')
        .eq('tenant_id', tenantId)
        .eq('status', 'show')
        .is('recording_url', null)
        .order('appointment_datetime', { ascending: false })
        .limit(TOPE_SIN_ENLACE)
      if (!isLeadership(role)) q = q.eq('closer_id', user.id)
      const { data } = await q
      if (active) setMissing((data as unknown as MissingLinkAppt[]) ?? [])
    })()
    return () => {
      active = false
    }
  }, [role, user.id, tenantId])

  useEffect(() => {
    let active = true
    ;(async () => {
      const sb = createClient()
      let q = sb
        .from('appointments')
        .select('id, appointment_datetime, contacts(full_name)')
        .eq('tenant_id', tenantId)
        .in('status', UNRESOLVED_STATUSES)
        .lt('appointment_datetime', new Date().toISOString())
        .order('appointment_datetime', { ascending: false })
        .limit(TOPE_ASISTENCIA)
      if (!isLeadership(role)) q = q.or(`setter_id.eq.${user.id},closer_id.eq.${user.id}`)
      const { data } = await q
      if (active) setPendingAttendance((data as unknown as PendingAttendance[]) ?? [])
    })()
    return () => {
      active = false
    }
  }, [role, tenantId, user.id])

  // Con quién tocaba volver a hablar hoy o antes. Cada uno los suyos; liderazgo, los del equipo.
  useEffect(() => {
    let active = true
    const leer = async () => {
      let q = createClient()
        .from('appointments')
        .select('id, followup_at, contacts(full_name)')
        .eq('tenant_id', tenantId)
        .lte('followup_at', (businessEndOfDay(businessToday()) ?? new Date()).toISOString())
        .or(`followup_stage.is.null,followup_stage.not.in.(${ETAPAS_TERMINADAS.join(',')})`)
        .order('followup_at')
        .limit(TOPE_SEGUIMIENTOS)
      if (!isLeadership(role)) q = q.or(`setter_id.eq.${user.id},closer_id.eq.${user.id}`)
      const { data } = await q
      if (active) setSeguimientos((data as unknown as SeguimientoHoy[]) ?? [])
    }
    void leer()
    const alCambiar = () => void leer()
    window.addEventListener('growthops:seguimiento-cambiado', alCambiar)
    return () => {
      active = false
      window.removeEventListener('growthops:seguimiento-cambiado', alCambiar)
    }
  }, [role, tenantId, user.id])

  const markAttendance = async (id: string, status: AppointmentStatus) => {
    setUpdatingAttendance(id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId: id, status }),
      })
      if (!res.ok) throw new Error('No se pudo actualizar la asistencia')
      setPendingAttendance((current) => current.filter((item) => item.id !== id))
      toast.success(status === 'show' ? 'Asistencia confirmada' : 'No se presentó')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la asistencia')
    } finally {
      setUpdatingAttendance(null)
    }
  }

  // Tenant switcher: solo para super_admin. RLS en `tenants` devuelve todas
  // las subcuentas cuando is_super_admin() es true. Las ARCHIVADAS no se
  // listan: navegar a su URL acabaría en 404 (el layout las bloquea) y en el
  // selector solo confundirían; se administran desde Configuración › Subcuentas.
  useEffect(() => {
    if (!isSuperAdmin) return
    let active = true
    ;(async () => {
      const sb = createClient()
      const { data } = await sb.from('tenants').select('slug, name').neq('status', 'archived').order('name')
      if (active) setTenants((data as TenantOption[]) ?? [])
    })()
    return () => {
      active = false
    }
  }, [isSuperAdmin])

  // El brief necesita varias lecturas paginadas. Cargarlo en cada pantalla solo para rellenar la
  // campana multiplicaría consultas y CPU; se trae una vez, al abrir Notificaciones, con timeout y
  // cancelación. Así las alertas existen donde se esperan sin convertir el Header en polling global.
  useEffect(() => {
    if (!notificationsOpen || metricAlertsLoaded) return
    const ac = new AbortController()
    let active = true
    setMetricAlertsLoading(true)
    setMetricAlertsError(null)
    ;(async () => {
      const res = await pedir<{ brief: { alertas: Alerta[] } }>(`/api/${tenant}/evergreen/metricas/brief`, {
        signal: ac.signal,
      })
      if (!active) return
      if (res.ok) {
        setMetricAlerts(res.data.brief.alertas)
        setMetricAlertsLoaded(true)
      } else if (esFalloVisible(res)) {
        setMetricAlertsError(res.mensaje)
      }
      setMetricAlertsLoading(false)
    })()
    return () => {
      active = false
      ac.abort()
    }
  }, [metricAlertsLoaded, metricAlertsRetry, notificationsOpen, tenant])

  useEffect(() => {
    setMetricAlerts([])
    setMetricAlertsLoaded(false)
    setMetricAlertsLoading(false)
    setMetricAlertsError(null)
  }, [tenant])

  // Cuenta asuntos, no filas: 30 citas sin marcar son un solo aviso (ficha I-04).
  const count =
    [missing, pendingAttendance, seguimientos, metricAlerts].filter((g) => g.length > 0).length +
    (paymentCount > 0 ? 1 : 0)

  const handleLogout = async () => {
    if (loggingOut) return
    setLoggingOut(true)
    await performLogout(`/${tenant}/login`)
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 items-center border-b border-border bg-background/95 backdrop-blur-xl px-4 lg:px-7">
      <Button
        variant="ghost"
        size="icon"
        className="lg:hidden mr-2 text-muted-foreground"
        aria-label="Abrir menú de navegación"
        aria-controls="mobile-navigation"
        aria-expanded={menuOpen}
        onClick={onMenuClick}
      >
        <Menu className="w-5 h-5" />
      </Button>

      <div className="flex-1 min-w-0 flex items-center gap-3">
        {title && <h1 className="text-sm font-medium text-muted-foreground truncate">{title}</h1>}
        {isSuperAdmin && (
          <Popover>
            <PopoverTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="gap-1.5 text-muted-foreground hover:text-foreground min-w-0 max-w-full"
              >
                <span className="text-xs shrink-0 hidden sm:inline">Subcuenta:</span>
                <span className="text-sm font-medium text-foreground truncate">{tenant}</span>
                <ChevronsUpDown className="w-3.5 h-3.5 shrink-0" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 bg-card border-border p-1">
              {tenants.map((t) => (
                <button
                  key={t.slug}
                  onClick={() => router.push(`/${t.slug}/dashboard`)}
                  className="w-full flex items-center justify-between px-3 py-2 rounded-md text-sm hover:bg-muted/60 transition-colors text-left"
                >
                  <span className="text-foreground">{t.name}</span>
                  {t.slug === tenant && <Check className="w-3.5 h-3.5 text-brand-400" />}
                </button>
              ))}
            </PopoverContent>
          </Popover>
        )}
      </div>

      <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
        <GlobalSearch user={user} isSuperAdmin={isSuperAdmin} />
        <FeedbackDialog />
        <Popover open={notificationsOpen} onOpenChange={setNotificationsOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="relative text-muted-foreground hover:text-foreground"
              aria-label={
                count > 0
                  ? `Notificaciones: ${count} ${count === 1 ? 'asunto pendiente' : 'asuntos pendientes'}`
                  : 'Notificaciones'
              }
            >
              <Bell className="w-4 h-4" />
              {count > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-red-500 text-white text-3xs font-semibold flex items-center justify-center">
                  {count}
                </span>
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 bg-card border-border p-0">
            <div className="px-4 py-3 border-b border-border">
              <p className="text-sm font-semibold text-foreground">Notificaciones</p>
            </div>
            <PaymentInbox compact onCount={setPaymentCount} />
            {count === 0 && metricAlertsLoaded ? (
              <p className="px-4 py-6 text-sm text-muted-foreground text-center">Sin otras tareas pendientes.</p>
            ) : (
              <div className="max-h-80 overflow-y-auto divide-y divide-border">
                {metricAlertsLoading && (
                  <div className="flex items-center justify-center gap-2 px-4 py-5 text-xs text-muted-foreground">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    Revisando métricas…
                  </div>
                )}
                {metricAlertsError && (
                  <div className="px-4 py-3 text-xs text-muted-foreground">
                    <p>{metricAlertsError}</p>
                    <button
                      type="button"
                      className="mt-2 font-medium text-foreground underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setMetricAlertsRetry((actual) => actual + 1)}
                    >
                      Reintentar
                    </button>
                  </div>
                )}
                {metricAlerts.length > 0 && (
                  <GrupoAvisos
                    icono={Activity}
                    total={String(metricAlerts.length)}
                    titulo={metricAlerts.length === 1 ? 'Alerta del negocio' : 'Alertas del negocio'}
                  >
                    {metricAlerts.map((alerta) => (
                      <Link
                        key={alerta.id}
                        href={`/${tenant}/unit-economics`}
                        className="block border-t border-border px-4 py-2.5 transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                      >
                        <p className="text-sm font-medium text-foreground">{alerta.titulo}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-muted-foreground">{alerta.detalle}</p>
                      </Link>
                    ))}
                  </GrupoAvisos>
                )}
                {seguimientos.length > 0 && (
                  <GrupoAvisos
                    icono={PhoneCall}
                    total={conTope(seguimientos.length, TOPE_SEGUIMIENTOS)}
                    titulo={
                      seguimientos.length === 1
                        ? 'Persona a la que volver a llamar'
                        : 'Personas a las que volver a llamar'
                    }
                  >
                    {seguimientos.map((s) => (
                      <Link
                        key={s.id}
                        href={`/${tenant}/crm/seguimiento?view=kanban`}
                        className="block border-t border-border px-4 py-2.5 transition-colors hover:bg-muted/60"
                      >
                        <p className="truncate text-sm text-foreground">{s.contacts?.full_name || 'Contacto'}</p>
                        <p className="text-xs text-muted-foreground">{textoCuando(s.followup_at)}</p>
                      </Link>
                    ))}
                  </GrupoAvisos>
                )}
                {pendingAttendance.length > 0 && (
                  <GrupoAvisos
                    icono={CalendarClock}
                    total={conTope(pendingAttendance.length, TOPE_ASISTENCIA)}
                    titulo={pendingAttendance.length === 1 ? 'Cita sin marcar' : 'Citas sin marcar'}
                  >
                    {pendingAttendance.map((appointment) => (
                      <div key={appointment.id} className="border-t border-border px-4 py-2.5">
                        <p className="truncate text-sm text-foreground">
                          {appointment.contacts?.full_name || 'Contacto'}
                        </p>
                        <p className="mb-2 text-xs text-muted-foreground">
                          {formatDateTime(appointment.appointment_datetime)}
                        </p>
                        <div className="flex gap-2">
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs text-emerald-400"
                            disabled={updatingAttendance === appointment.id}
                            onClick={() => void markAttendance(appointment.id, 'show')}
                          >
                            <Check className="mr-1 h-3 w-3" /> Asistió
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs text-red-400"
                            disabled={updatingAttendance === appointment.id}
                            onClick={() => void markAttendance(appointment.id, 'no_show')}
                          >
                            <X className="mr-1 h-3 w-3" /> No asistió
                          </Button>
                        </div>
                      </div>
                    ))}
                  </GrupoAvisos>
                )}
                {missing.length > 0 && (
                  <GrupoAvisos
                    icono={AlertTriangle}
                    total={conTope(missing.length, TOPE_SIN_ENLACE)}
                    titulo={missing.length === 1 ? 'Llamada sin enlace' : 'Llamadas sin enlace'}
                  >
                    {missing.map((a) => (
                      <Link
                        key={a.id}
                        href={`/${tenant}/crm/agendas`}
                        className="block px-4 py-2.5 hover:bg-muted/60 transition-colors"
                      >
                        <p className="text-sm text-foreground truncate">{a.contacts?.full_name || 'Contacto'}</p>
                        <p className="text-xs text-muted-foreground">
                          {formatDateTime(a.appointment_datetime)} · Falta enlace de la llamada
                        </p>
                      </Link>
                    ))}
                  </GrupoAvisos>
                )}
              </div>
            )}
          </PopoverContent>
        </Popover>

        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              aria-label={`Abrir cuenta de ${user.full_name}`}
            >
              <Avatar className="w-7 h-7">
                <AvatarFallback className="text-xs">{getInitials(user.full_name)}</AvatarFallback>
              </Avatar>
              <div className="hidden sm:block">
                <span className="text-sm text-foreground font-medium">{user.full_name}</span>
                <Badge className={cn('ml-2 text-xs px-1.5 py-0 border', ROLE_COLORS[role])}>{ROLE_LABELS[role]}</Badge>
              </div>
              <ChevronsUpDown className="hidden h-3.5 w-3.5 text-muted-foreground sm:block" aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-80 border-border bg-card p-1.5">
            <div className="px-2.5 py-2">
              <p className="truncate text-sm font-semibold text-foreground">{user.full_name}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{ROLE_LABELS[role]} en esta subcuenta</p>
              {isSuperAdmin && (
                <p className="mt-2 flex items-start gap-1.5 text-xs leading-5 text-muted-foreground">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-400" aria-hidden="true" />
                  Superadministrador: gestiona la plataforma completa y comprueba la experiencia de cualquier usuario.
                </p>
              )}
            </div>
            <div className="my-1 h-px bg-border" />
            <Link
              href={`/${tenant}/perfil`}
              className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <UserRound className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              Mi perfil y contraseña
            </Link>
            {isSuperAdmin && (
              <>
                <div className="my-1 h-px bg-border" />
                <p className="px-2.5 pb-1 pt-1.5 text-2xs font-semibold text-muted-foreground">Plataforma · global</p>
                <Link
                  href={`/${tenant}/settings/platform`}
                  className="flex items-center gap-2 rounded-md border border-brand-500/20 bg-brand-500/5 px-2.5 py-2 text-sm font-medium text-foreground transition-colors hover:bg-brand-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Settings2 className="h-4 w-4 text-brand-400" aria-hidden="true" />
                  <span className="flex-1">Control de plataforma</span>
                  <span className="rounded bg-brand-500/10 px-1.5 py-0.5 text-3xs font-semibold text-brand-400">
                    Global
                  </span>
                </Link>
                <Link
                  href={`/${tenant}/settings/subcuentas`}
                  className="mt-1 flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Building2 className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  Subcuentas
                </Link>
                <Link
                  href={`/${tenant}/settings/mcp`}
                  className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Bot className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  Conexiones IA (MCP)
                </Link>
                <p className="px-2.5 pb-1 pt-2 text-2xs font-semibold text-muted-foreground">Tenant actual</p>
                <Link
                  href={`/${tenant}/settings/users`}
                  className="flex items-center gap-2 rounded-md px-2.5 py-2 text-sm text-foreground transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Eye className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  Ver como otro usuario
                </Link>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-sm text-red-400 transition-colors hover:bg-red-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              {loggingOut ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <LogOut className="h-4 w-4" aria-hidden="true" />
              )}
              Cerrar sesión
            </button>
          </PopoverContent>
        </Popover>
        <div className="hidden md:flex items-center gap-2 pl-3 ml-1 border-l border-border">
          {branding.logoUrl && !logoFailed ? (
            // URL del Storage configurable de cada instalación; next/image exigiría fijar todos los hosts.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={branding.logoUrl}
              alt=""
              className="h-8 w-8 shrink-0 rounded-md object-contain bg-muted"
              onError={() => setLogoFailed(true)}
            />
          ) : (
            <span
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-500/15 text-sm font-semibold text-brand-400"
              aria-hidden="true"
            >
              {tenantBrandName.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="min-w-0 leading-tight text-right">
            <p className="truncate max-w-[160px] text-sm font-semibold text-foreground">{tenantBrandName}</p>
            <p className="text-2xs uppercase tracking-wide text-muted-foreground">Scalix Systems App</p>
          </div>
        </div>
      </div>
    </header>
  )
}
