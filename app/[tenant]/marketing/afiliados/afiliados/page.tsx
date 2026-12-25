'use client'

import { Skeleton } from '@/components/ui/skeleton'

// VISTA ADMIN DE COLABORADORES (§45-46) — la gestión sobre la ENTIDAD ESTRUCTURADA.
//
// Antes este ranking vivía de textos (users.affiliate_code + utm_content); ahora lista
// collaborator_profiles y calcula SUS KPIs por la misma vía que todo el sistema:
//   · contactos      ← contact_attributions.collaborator_id (FK estructurada, §43)
//   · ventas/facturación ← isActiveSale sobre las ventas de SUS contactos
//   · cash           ← collections 'collected' de esas ventas (canón del motor)
//   · comisiones     ← el LEDGER real (commissions por user_id, lane 'collaborator')
// Nada de fórmulas nuevas: mismas definiciones canónicas que dashboard/comisiones.
//
// §46 filtros: periodo global (PeriodFilterBar), estado del perfil y búsqueda.
// §46 detalle: al pulsar una fila, KPIs del colaborador + sus ventas y contactos
// ENLAZADOS a las vistas existentes (contacto → CRM, venta → registro, ledger →
// Comisiones, origen → Atribución) — sin duplicar ninguna de ellas.
//
// El rol 'affiliate' (el propio colaborador) solo ve SU ficha; para admins/directores
// además permite cambiar estado vía PATCH de la ruta API ya auditada (§76).

import { fetchAllRows } from '@/lib/supabase/paginate'
import { canonicalizeAppointments } from '@/lib/canonical/dedup'
import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { TrendingUp, Search, ArrowLeft, Copy, Check, ArrowRight } from 'lucide-react'
import { metodoDePlan } from '@/lib/metrics/agregados'
import { cuentaComoVenta } from '@/lib/analytics'
import { summarizeAttendance } from '@/lib/appointments/status'
import { formatCurrency, formatDate, formatNumber, formatPercent } from '@/lib/utils'
import {
  Chips,
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  Tabla,
  sinDecimales,
  type Tono,
} from '@/components/cobros/tabla'
import { BarraFila, EmbudoCinta, Plegado, QuienTraeDinero, Tarjeta } from '@/components/marketing/graficas'
import { pasoEtapa } from '@/lib/marketing/retorno'
import { enlaceDeColaborador, enlaceDeRol } from '@/lib/tracking/enlaces'
import { PeriodFilterBar } from '@/components/os/PeriodFilterBar'
import { DEFAULT_PERIOD, getPeriodRange, inPeriod, PERIOD_LABELS, type PeriodPreset } from '@/lib/filters/period'
import { fechaDeImputacion } from '@/lib/commissions/imputacion'
import { useTenant, useTenantId, useSesion } from '@/lib/tenant-context'
import { toast } from 'sonner'
import { ROLE_LABELS, type AppRole } from '@/lib/auth/permissions'

// --- Tipos (columnas reales de la BD, ver lib/types/database-generated.ts) ---
type PerfilColaborador = {
  id: string
  user_id: string | null
  code: string | null
  name: string | null
  status: string | null
  default_commission_percent: number | string | null
  notes: string | null
  created_at: string | null
  users?:
    { full_name: string | null; email: string | null }[] | { full_name: string | null; email: string | null } | null
}
// El embed de users llega como objeto u array según cómo resuelva PostgREST la FK;
// normalizar una sola vez evita condicionales repartidas por toda la vista.
function filaDeUser(p: PerfilColaborador): { full_name: string | null; email: string | null } | null {
  const u = p.users
  if (!u) return null
  return Array.isArray(u) ? (u[0] ?? null) : u
}
const nombreDe = (p: PerfilColaborador) => filaDeUser(p)?.full_name ?? p.name ?? 'Sin nombre'
type VentaRow = {
  payment_plan_method?: string | null
  reservation_completed_at?: string | null
  id: string
  contact_id: string | null
  sale_date: string | null
  gross_amount: number | string | null
  status: string | null
}
type CobroRow = {
  id: string
  sale_id: string | null
  gross_amount: number | string | null
  status: string | null
  collected_at: string | null
}
type ComisionRow = {
  id: string
  user_id: string | null
  participant_type: string | null
  percent: number | string | null
  direction?: string | null
  commission_amount: number | string | null
  status: string | null
  created_at: string | null
  liquidation_month?: string | null
  collection_id: string | null
}
type ContactoRow = { id: string; full_name: string | null; lead_status: string | null; created_at: string | null }
type CitaRow = { id: string; contact_id: string | null; appointment_datetime: string | null; status: string | null }
type PersonaComisionable = {
  id: string
  full_name: string | null
  email: string | null
  tracking_code: string | null
  affiliate_code: string | null
  pays_commissions: boolean
  is_active: boolean
  roles?: { key: string; name: string | null } | { key: string; name: string | null }[] | null
}
type PlantillaEnlace = { id: string; name: string; base_url: string; applies_to: string[] | null }

function rolDePersona(persona: PersonaComisionable): string {
  const role = Array.isArray(persona.roles) ? persona.roles[0] : persona.roles
  return role?.key ?? ''
}

type KpiColaborador = {
  contactos: number
  citas: number
  asistidas: number
  noPresentadas: number
  canceladas: number
  ventas: number
  gross: number
  cash: number
  comisiones: number
}

const num = (x: number | string | null | undefined) => Number(x ?? 0)

// Vocabulario canónico de collaborator_profiles.status (migración 20260918150000).
const ESTADO_LABELS: Record<string, string> = {
  invited: 'Invitada',
  pending_contract: 'Contrato pendiente',
  active: 'Activa',
  suspended: 'Suspendida',
  inactive: 'Inactiva',
}
const TONO_ESTADO: Record<string, Tono> = {
  invited: 'ambar',
  pending_contract: 'ambar',
  active: 'verde',
  suspended: 'rojo',
  inactive: 'gris',
}
const ESTADOS_FILTRO = [
  { key: 'all', label: 'Todas' },
  { key: 'active', label: 'Activas' },
  { key: 'invited', label: 'Invitadas' },
  { key: 'pending_contract', label: 'Pendientes de contrato' },
  { key: 'suspended', label: 'Suspendidas' },
  { key: 'inactive', label: 'Inactivas' },
]

const COMISION_STATUS_LABELS: Record<string, string> = {
  pending: 'Pendiente',
  approved: 'Aprobada',
  liquidated: 'Liquidada',
  cancelled: 'Cancelada',
}

// Desglose de la COMISIÓN COMPLETA de un colaborador por el MES DEL CASH que la
// generó: el enlace canónico es commissions.collection_id → collections.collected_at
// (cada fila del ledger nace de un cobro del motor). Una fila sin collection vigente
// (cuota futura aún sin cobrar, clawback por devolución o ajuste manual) va a su
// bucket propio: nunca se cuelga de un mes de cash que no se puede saber.
type DesgloseComisiones = {
  total: number
  cashEsteMes: number
  cashMesesAnteriores: number
  sinCashVinculado: number
}

export default function AfiliadosPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  // Sesión ya resuelta por el layout: evita repetir auth.getUser() + from('users') aquí.
  const sesion = useSesion()
  const [kpiError, setKpiError] = useState(false)
  const [loading, setLoading] = useState(true)

  const [perfiles, setPerfiles] = useState<PerfilColaborador[]>([])
  const [atribuciones, setAtribuciones] = useState<{ contact_id: string; collaborator_id: string }[]>([])
  const [citas, setCitas] = useState<CitaRow[]>([])
  const [ventas, setVentas] = useState<VentaRow[]>([])
  const [cobros, setCobros] = useState<CobroRow[]>([])
  const [comisiones, setComisiones] = useState<ComisionRow[]>([])
  const [personasComisionables, setPersonasComisionables] = useState<PersonaComisionable[]>([])
  const [plantillasEnlaces, setPlantillasEnlaces] = useState<PlantillaEnlace[]>([])

  // §46 Filtros: periodo global + estado + búsqueda.
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>(DEFAULT_PERIOD)
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [estadoFiltro, setEstadoFiltro] = useState<string>('all')
  const [rolFiltro, setRolFiltro] = useState<string>('all')
  const [busqueda, setBusqueda] = useState('')

  const [detalleId, setDetalleId] = useState<string | null>(null)
  const [guardandoEstado, setGuardandoEstado] = useState<string | null>(null)

  // Enlace de referido: el destino es el base_url de una campaña activa del tenant
  // (los mismos destinos que ya usan los enlaces de /recursos/enlaces); el código
  // del colaborador personaliza la atribución vía ?utm_content + ?ref.
  const [campanas, setCampanas] = useState<{ id: string; name: string; base_url: string }[]>([])
  // Campañas completas (activas y no) + asignaciones campaña↔colaborador: la conexión
  // que el registro público ya escribe por ?c=<slug> (member + perfil de colaborador).
  // "Altas por campaña" = perfiles creados en el periodo cuyo user_id está asignado.
  const [campanasTodas, setCampanasTodas] = useState<
    { id: string; name: string; is_active: boolean; registration_slug: string | null }[]
  >([])
  const [asignaciones, setAsignaciones] = useState<
    { campaign_id: string; affiliate_id: string; created_at: string | null }[]
  >([])
  const [copiadoId, setCopiadoId] = useState<string | null>(null)
  const [enlaceSeleccionado, setEnlaceSeleccionado] = useState<Record<string, string>>({})

  const rango = useMemo(() => getPeriodRange(periodPreset, customFrom, customTo), [periodPreset, customFrom, customTo])
  // Mes natural en curso con el rango canónico del filtro 'month': la partición
  // «cash de este mes vs meses anteriores» es relativa a HOY, no al periodo del filtro.
  const rangoMesEnCurso = useMemo(() => getPeriodRange('month', '', ''), [])
  const puedeGestionar = sesion?.rol === 'admin' || sesion?.rol === 'director'
  const esColaborador = sesion?.rol === 'affiliate'

  useEffect(() => {
    let mounted = true
    async function load() {
      if (!sesion || !mounted) return
      setKpiError(false)
      const sb = createClient()

      const esColab = (sesion.user as { roles?: { key?: string } | null }).roles?.key === 'affiliate'
      let perfilesData: unknown[] = []
      let personasData: PersonaComisionable[] = []
      let perfilesError: string | null = null
      if (esColab) {
        // El propio colaborador solo necesita su perfil. La RLS mantiene esta
        // lectura acotada y no se le expone el directorio del equipo.
        const result = await sb
          .from('collaborator_profiles')
          .select(
            'id, user_id, code, name, status, default_commission_percent, notes, created_at, users(full_name, email)'
          )
          .eq('tenant_id', tenantId)
          .eq('user_id', sesion.userId)
          .order('created_at', { ascending: false })
        perfilesData = result.data ?? []
        perfilesError = result.error?.message ?? null
      } else {
        // La ruta resuelve primero tenant_members: `users` es global y nunca
        // debe convertirse en un directorio cross-tenant desde el navegador.
        const response = await fetch(`/api/${tenant}/evergreen/colaboradores`)
        const payload = (await response.json()) as {
          colaboradores?: unknown[]
          personasComisionables?: PersonaComisionable[]
          error?: string
        }
        if (!response.ok) perfilesError = payload.error ?? `HTTP ${response.status}`
        perfilesData = payload.colaboradores ?? []
        personasData = payload.personasComisionables ?? []
        setPersonasComisionables(personasData)
      }
      if (!mounted) return
      if (perfilesError) {
        setKpiError(true)
        setLoading(false)
        return
      }
      const lista = (perfilesData ?? []) as PerfilColaborador[]
      setPerfiles(lista)

      // KPIs: atribuciones estructuradas + ventas + cobros + LEDGER del propio motor.
      // Las comisiones se acotan a los user_ids de los perfiles: nunca todo el ledger.
      const userIds = esColab
        ? lista.map((p) => p.user_id).filter((x): x is string => !!x)
        : personasData.map((p) => p.id)
      const [attrRes, apptRes, salesRes, collRes, commRes] = await Promise.all([
        fetchAllRows(() =>
          sb
            .from('contact_attributions')
            .select('contact_id, collaborator_id')
            .eq('tenant_id', tenantId)
            .not('collaborator_id', 'is', null)
            .order('id')
        ),
        // Citas del tenant: solo las columnas del desglose (asistidas/canceladas por colaborador).
        fetchAllRows(() =>
          sb
            .from('appointments')
            .select('id, contact_id, appointment_datetime, status')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        fetchAllRows(() =>
          sb
            .from('sales')
            .select('id, contact_id, sale_date, gross_amount, status, reservation_completed_at, payment_plans(method)')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        fetchAllRows(() =>
          sb
            .from('collections')
            .select('id, sale_id, gross_amount, status, collected_at')
            .eq('tenant_id', tenantId)
            .order('id')
        ),
        fetchAllRows(() =>
          sb
            .from('commissions')
            .select(
              'id, user_id, participant_type, percent, commission_amount, direction, status, created_at, liquidation_month, collection_id'
            )
            .eq('tenant_id', tenantId)
            .in('user_id', userIds)
            .order('id')
        ),
      ])
      if (!mounted) return
      if ([attrRes, apptRes, salesRes, collRes, commRes].some((r) => r.error || r.truncated)) {
        setKpiError(true)
        setLoading(false)
        return
      }
      setAtribuciones((attrRes.rows ?? []) as { contact_id: string; collaborator_id: string }[])
      const appts = (apptRes.rows ?? []) as CitaRow[]
      const apptsById = new Map(appts.map((a) => [a.id, a]))
      setCitas(
        canonicalizeAppointments(
          appts.map((a) => ({
            ...a,
            scheduled_at: a.appointment_datetime,
            status: a.status ?? '',
            calendly_event_id: null,
            calendar_event_id: null,
          }))
        ).appointments.map((a) => apptsById.get(a.appointmentId)!)
      )
      setVentas((salesRes.rows ?? []).map((v) => ({ ...v, payment_plan_method: metodoDePlan(v) })))
      setCobros((collRes.rows ?? []) as CobroRow[])
      setComisiones((commRes.rows ?? []) as ComisionRow[])

      // Destinos del enlace de referido: para admins, todas las campañas activas del
      // tenant; para el propio colaborador, SOLO sus campañas asignadas — la misma
      // regla que /recursos/enlaces aplica a sus enlaces UTM.
      if (esColab) {
        const { data: memberRows } = await sb
          .from('affiliate_campaign_members')
          .select('campaign_id, created_at, affiliate_campaigns(id, name, base_url, is_active)')
          .eq('affiliate_id', sesion.userId)
          .eq('tenant_id', tenantId)
        if (!mounted) return
        const filas = (memberRows ?? []) as unknown as {
          campaign_id: string
          created_at: string | null
          affiliate_campaigns: { id: string; name: string; base_url: string; is_active: boolean } | null
        }[]
        const asignadas = filas
          .map((r) => r.affiliate_campaigns)
          .filter((c): c is { id: string; name: string; base_url: string; is_active: boolean } => !!c && c.is_active)
          .map(({ id, name, base_url }) => ({ id, name, base_url }))
        setCampanas(asignadas)
        // Sus propias asignaciones y campañas, para los chips de su ficha.
        setAsignaciones(
          filas.map((r) => ({ campaign_id: r.campaign_id, affiliate_id: sesion.userId, created_at: r.created_at }))
        )
        setCampanasTodas(
          filas
            .map((r) => r.affiliate_campaigns)
            .filter((c): c is { id: string; name: string; base_url: string; is_active: boolean } => !!c)
            .map((c) => ({ id: c.id, name: c.name, is_active: c.is_active, registration_slug: null }))
        )
      } else {
        // Vista admin: campañas activas para el enlace de referido, campañas TODAS
        // para las métricas, y las asignaciones que escribe el registro público.
        const [{ data: campRes }, { data: todasRes }, { data: membersRes }, { data: templatesRes }] = await Promise.all(
          [
            sb.from('affiliate_campaigns').select('id, name, base_url').eq('tenant_id', tenantId).eq('is_active', true),
            sb.from('affiliate_campaigns').select('id, name, is_active, registration_slug').eq('tenant_id', tenantId),
            sb
              .from('affiliate_campaign_members')
              .select('campaign_id, affiliate_id, created_at')
              .eq('tenant_id', tenantId),
            sb
              .from('link_templates')
              .select('id, name, base_url, applies_to')
              .eq('tenant_id', tenantId)
              .eq('is_active', true)
              .order('name'),
          ]
        )
        if (!mounted) return
        setCampanas((campRes ?? []) as { id: string; name: string; base_url: string }[])
        setCampanasTodas(
          (todasRes ?? []) as { id: string; name: string; is_active: boolean; registration_slug: string | null }[]
        )
        setAsignaciones(
          (membersRes ?? []) as { campaign_id: string; affiliate_id: string; created_at: string | null }[]
        )
        setPlantillasEnlaces((templatesRes ?? []) as PlantillaEnlace[])
      }
      setLoading(false)
    }
    load()
    return () => {
      mounted = false
    }
    // `sesion` entra en las dependencias: sin ella, la carga se quedaría con el valor capturado
    // en el primer render. Está memorizada en el layout, así que no provoca bucle.
  }, [sesion, tenant, tenantId])

  // --- Agregaciones (memoria: escala de una subcuenta, igual que el resto de vistas) ---
  const contactosPorPerfil = useMemo(() => {
    const map = new Map<string, string[]>()
    for (const a of atribuciones) {
      if (!a.collaborator_id || !a.contact_id) continue
      const arr = map.get(a.collaborator_id) ?? []
      arr.push(a.contact_id)
      map.set(a.collaborator_id, arr)
    }
    return map
  }, [atribuciones])

  // Fecha del cobro por id: con ella se imputan las comisiones al periodo (ver lib/commissions/imputacion).
  const fechaCobroPorId = useMemo(() => new Map(cobros.map((c) => [c.id, c.collected_at])), [cobros])

  const kpiDePerfil = useCallback(
    (p: PerfilColaborador): KpiColaborador => {
      const contactos = contactosPorPerfil.get(p.id) ?? []
      const ids = new Set(contactos)
      const ventasP = ventas.filter(
        (v) =>
          v.contact_id &&
          ids.has(v.contact_id) &&
          cuentaComoVenta({ ...v, status: v.status ?? '' }) &&
          inPeriod(v.sale_date, rango)
      )
      const gross = ventasP.reduce((acc, v) => acc + num(v.gross_amount), 0)
      // Desglose de citas del periodo con las definiciones canónicas de estado
      // (isAttended/isNoShow de lib/appointments/status, mismas del dashboard):
      // el admin y el colaborador ven cuántas agendas, asistencias y cancelaciones generó.
      const citasP = citas.filter(
        (c) => c.contact_id && ids.has(c.contact_id) && inPeriod(c.appointment_datetime, rango)
      )
      const asistencia = summarizeAttendance(citasP)
      // Libro interno: cobros 'collected' de las ventas activas del periodo,
      // recaudados dentro del periodo (mismo criterio que el resto de vistas).
      const ventasPeriodoIds = new Set(ventasP.map((v) => v.id))
      const cashP = cobros
        .filter(
          (c) =>
            c.status === 'collected' && c.sale_id && ventasPeriodoIds.has(c.sale_id) && inPeriod(c.collected_at, rango)
        )
        .reduce((acc, c) => acc + num(c.gross_amount), 0)
      // Comisiones: el LEDGER real del motor (lane 'collaborator' o legacy), no un % estimado.
      // Se imputa a la fecha del COBRO que la generó (la misma que el cash de arriba y que el P&L), NO a la de creación
      // de la fila: una reparación o un ajuste la mueve (lib/commissions/imputacion).
      const comisionesP = comisiones
        .filter(
          (c) =>
            c.user_id === p.user_id &&
            c.status !== 'cancelled' &&
            inPeriod(fechaDeImputacion(c, fechaCobroPorId), rango)
        )
        .reduce((acc, c) => acc + (c.direction === 'negative' ? -1 : 1) * num(c.commission_amount), 0)
      return {
        contactos: ids.size,
        citas: citasP.length,
        asistidas: asistencia.attended,
        noPresentadas: asistencia.noShows,
        canceladas: asistencia.cancelled,
        ventas: ventasP.length,
        gross,
        cash: cashP,
        comisiones: comisionesP,
      }
    },
    [contactosPorPerfil, citas, ventas, cobros, comisiones, rango, fechaCobroPorId]
  )

  // Desglose de la comisión completa (TODO el ledger del colaborador, no el periodo
  // del filtro) por mes del cash: ver DesgloseComisiones arriba.
  const desgloseComisionesDe = useCallback(
    (userId: string | null): DesgloseComisiones => {
      const desglose = { total: 0, cashEsteMes: 0, cashMesesAnteriores: 0, sinCashVinculado: 0 }
      if (!userId) return desglose
      const cobroPorId = new Map(cobros.map((c) => [c.id, c]))
      for (const c of comisiones) {
        if (c.user_id !== userId || c.status === 'cancelled') continue
        const importe = (c.direction === 'negative' ? -1 : 1) * num(c.commission_amount)
        desglose.total += importe
        const fechaCobro = c.collection_id ? (cobroPorId.get(c.collection_id)?.collected_at ?? null) : null
        if (!fechaCobro) desglose.sinCashVinculado += importe
        else if (inPeriod(fechaCobro, rangoMesEnCurso)) desglose.cashEsteMes += importe
        else desglose.cashMesesAnteriores += importe
      }
      return desglose
    },
    [comisiones, cobros, rangoMesEnCurso]
  )

  const buscadas = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return perfiles.filter((p) => {
      if (!q) return true
      const u = filaDeUser(p)
      const nombre = u?.full_name ?? p.name ?? ''
      return `${nombre} ${u?.email ?? ''} ${p.code ?? ''}`.toLowerCase().includes(q)
    })
  }, [perfiles, busqueda])

  const lista = useMemo(
    () =>
      buscadas
        .filter((p) => (estadoFiltro === 'all' ? true : p.status === estadoFiltro))
        .map((p) => ({ perfil: p, kpi: kpiDePerfil(p) }))
        .sort((a, b) => b.kpi.comisiones - a.kpi.comisiones || b.kpi.cash - a.kpi.cash),
    [buscadas, estadoFiltro, kpiDePerfil]
  )

  const rolesComisionables = useMemo(
    () => Array.from(new Set(personasComisionables.map(rolDePersona).filter(Boolean))).sort(),
    [personasComisionables]
  )

  const equipoComisionable = useMemo(() => {
    const q = busqueda.trim().toLowerCase()
    return personasComisionables.filter((persona) => {
      const role = rolDePersona(persona)
      if (rolFiltro !== 'all' && role !== rolFiltro) return false
      if (!q) return true
      return `${persona.full_name ?? ''} ${persona.email ?? ''} ${persona.tracking_code ?? ''} ${
        persona.affiliate_code ?? ''
      } ${ROLE_LABELS[role as AppRole] ?? role}`
        .toLowerCase()
        .includes(q)
    })
  }, [busqueda, personasComisionables, rolFiltro])

  const enlacesDePersona = useCallback(
    (persona: PersonaComisionable) => {
      const role = rolDePersona(persona)
      const code = persona.tracking_code || persona.affiliate_code
      if (!code) return []
      if (role === 'affiliate') {
        const campanasAsignadas = new Set(
          asignaciones.filter((a) => a.affiliate_id === persona.id).map((a) => a.campaign_id)
        )
        return campanas
          .filter((campana) => campanasAsignadas.has(campana.id))
          .map((campana) => ({ id: campana.id, name: campana.name, url: enlaceDeRol(campana.base_url, role, code) }))
      }
      return [
        ...campanas.map((campana) => ({
          id: `campaign:${campana.id}`,
          name: campana.name,
          url: enlaceDeRol(campana.base_url, role, code),
        })),
        ...plantillasEnlaces
          .filter((plantilla) => plantilla.applies_to?.includes(role))
          .map((plantilla) => ({
            id: `template:${plantilla.id}`,
            name: plantilla.name,
            url: enlaceDeRol(plantilla.base_url, role, code),
          })),
      ].filter((enlace, index, enlaces) => enlaces.findIndex((candidate) => candidate.url === enlace.url) === index)
    },
    [asignaciones, campanas, plantillasEnlaces]
  )

  const totales = useMemo(
    () =>
      lista.reduce(
        (acc, { kpi }) => ({
          contactos: acc.contactos + kpi.contactos,
          citas: acc.citas + kpi.citas,
          asistidas: acc.asistidas + kpi.asistidas,
          noPresentadas: acc.noPresentadas + kpi.noPresentadas,
          canceladas: acc.canceladas + kpi.canceladas,
          ventas: acc.ventas + kpi.ventas,
          gross: acc.gross + kpi.gross,
          cash: acc.cash + kpi.cash,
          comisiones: acc.comisiones + kpi.comisiones,
        }),
        {
          contactos: 0,
          citas: 0,
          asistidas: 0,
          noPresentadas: 0,
          canceladas: 0,
          ventas: 0,
          gross: 0,
          cash: 0,
          comisiones: 0,
        }
      ),
    [lista]
  )

  // ALTAS POR CAMPAÑA: la conexión estructurada que el registro público ya escribe
  // (?c=<slug> → affiliate_campaign_members + collaborator_profiles). El alta se mide
  // por collaborator_profiles.created_at (la identidad estructurada, no users) dentro
  // del periodo del filtro global; sin doble conteo si un colaborador está en 2 campañas.
  const campanaStats = useMemo(() => {
    const userIdsConCampana = new Set(asignaciones.map((a) => a.affiliate_id))
    const altasConCampana = perfiles.filter(
      (p) => inPeriod(p.created_at, rango) && p.user_id && userIdsConCampana.has(p.user_id)
    ).length
    const altaEnPeriodo = new Set(perfiles.filter((p) => inPeriod(p.created_at, rango)).map((p) => p.user_id))
    const porCampana = new Map<string, number>()
    for (const a of asignaciones) {
      if (a.affiliate_id && altaEnPeriodo.has(a.affiliate_id)) {
        porCampana.set(a.campaign_id, (porCampana.get(a.campaign_id) ?? 0) + 1)
      }
    }
    const filas = campanasTodas
      .map((c) => ({
        ...c,
        altas: porCampana.get(c.id) ?? 0,
        miembros: asignaciones.filter((x) => x.campaign_id === c.id).length,
      }))
      .sort((a, b) => b.altas - a.altas || b.miembros - a.miembros)
    return { filas, altasConCampana }
  }, [perfiles, asignaciones, campanasTodas, rango])

  // Campañas de UN colaborador (chips de la ficha de detalle).
  const campanasDe = useCallback(
    (userId: string | null) =>
      userId
        ? asignaciones
            .filter((a) => a.affiliate_id === userId)
            .map((a) => {
              const c = campanasTodas.find((x) => x.id === a.campaign_id)
              return c ? { name: c.name, is_active: c.is_active, slug: c.registration_slug } : null
            })
            .filter((x): x is { name: string; is_active: boolean; slug: string | null } => !!x)
        : [],
    [asignaciones, campanasTodas]
  )

  const cambiarEstado = async (p: PerfilColaborador, status: string) => {
    setGuardandoEstado(p.id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/colaboradores`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: p.id, status }),
      })
      const data = (await res.json()) as { error?: string }
      if (!res.ok || data.error) throw new Error(data.error ?? `HTTP ${res.status}`)
      setPerfiles((prev) => prev.map((x) => (x.id === p.id ? { ...x, status } : x)))
      toast.success(`Estado actualizado: ${ESTADO_LABELS[status] ?? status}`)
    } catch (e) {
      toast.error('No se pudo cambiar el estado', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setGuardandoEstado(null)
    }
  }

  const copiarEnlace = async (perfil: PerfilColaborador) => {
    if (!perfil.code) {
      toast.error('Este colaborador aún no tiene código de referido')
      return
    }
    const destino = campanas[0]?.base_url
    if (!destino) {
      toast.error('No hay campañas activas con base_url para enlazar', {
        description: 'Crea una campaña en Colaboradores · Campañas para poder generar el enlace.',
      })
      return
    }
    const enlace = enlaceDeColaborador(destino, perfil.code)
    try {
      await navigator.clipboard.writeText(enlace)
      setCopiadoId(perfil.id)
      toast.success('Enlace copiado', { description: enlace })
      setTimeout(() => setCopiadoId(null), 2000)
    } catch {
      toast.error('No se pudo copiar al portapapeles')
    }
  }

  const copiarEnlaceEquipo = async (persona: PersonaComisionable) => {
    const enlaces = enlacesDePersona(persona)
    const selectedId = enlaceSeleccionado[persona.id] ?? enlaces[0]?.id
    const enlace = enlaces.find((item) => item.id === selectedId)
    if (!enlace) {
      toast.error('Esta persona todavía no tiene un enlace disponible')
      return
    }
    try {
      await navigator.clipboard.writeText(enlace.url)
      setCopiadoId(`equipo:${persona.id}`)
      toast.success('Enlace personal copiado', { description: enlace.name })
      setTimeout(() => setCopiadoId(null), 2000)
    } catch {
      toast.error('No se pudo copiar al portapapeles')
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-56 bg-muted rounded" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-28 border border-border" />
          ))}
        </div>
        <Skeleton className="h-64 border border-border" />
      </div>
    )
  }

  const miPerfil = esColaborador ? (perfiles.find((p) => p.user_id === sesion?.userId) ?? null) : null

  // El propio colaborador solo ve SU ficha (§51): nada de ranking del resto.
  if (esColaborador) {
    if (!miPerfil) {
      return (
        <div className="dashboard-card p-8 text-center text-sm text-muted-foreground">
          Aún no tienes perfil de colaborador activo en esta subcuenta.
        </div>
      )
    }
    return (
      <div className="space-y-6">
        <FichaColaborador
          tenant={tenant}
          perfil={miPerfil}
          kpi={kpiDePerfil(miPerfil)}
          comisiones={comisiones.filter((c) => c.user_id === miPerfil.user_id)}
          ventas={ventas}
          contactosPorPerfil={contactosPorPerfil}
          citas={citas}
          periodPreset={periodPreset}
          onVolver={null}
          onCopiar={copiarEnlace}
          copiado={copiadoId === miPerfil.id}
          campanas={campanasDe(miPerfil.user_id)}
          desglose={desgloseComisionesDe(miPerfil.user_id)}
        />
      </div>
    )
  }

  const detalle = detalleId
    ? (lista.find((x) => x.perfil.id === detalleId) ?? perfiles.find((p) => p.id === detalleId) ?? null)
    : null
  const detallePerfil = detalle && 'perfil' in detalle ? detalle.perfil : detalle
  const detalleKpi = detallePerfil ? kpiDePerfil(detallePerfil) : null

  if (kpiError)
    return (
      <div role="alert" className="dashboard-card p-6">
        No se pudo leer la fuente completa de colaboradores. Recarga para reintentar; no se muestran métricas parciales.
      </div>
    )

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
            <TrendingUp className="w-6 h-6 text-brand-400" />
            Colaboradoras
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {detallePerfil
              ? 'Lo que ha traído esta persona: contactos, llamadas, ventas y comisiones.'
              : 'Quién trae gente que compra, y cuánto se le debe.'}
          </p>
        </div>
        <Link
          href={`/${tenant}/settings/afiliados`}
          className="inline-flex h-9 items-center rounded-lg border border-border bg-card px-3 text-sm text-foreground hover:bg-muted"
        >
          Configurar programa
        </Link>
      </div>

      {detallePerfil && detalleKpi ? (
        <FichaColaborador
          tenant={tenant}
          perfil={detallePerfil}
          kpi={detalleKpi}
          comisiones={comisiones.filter((c) => c.user_id === detallePerfil.user_id)}
          ventas={ventas}
          contactosPorPerfil={contactosPorPerfil}
          citas={citas}
          periodPreset={periodPreset}
          onVolver={() => setDetalleId(null)}
          onCopiar={copiarEnlace}
          copiado={copiadoId === detallePerfil.id}
          campanas={campanasDe(detallePerfil.user_id)}
          desglose={desgloseComisionesDe(detallePerfil.user_id)}
        />
      ) : (
        <>
          <PeriodFilterBar
            enLinea
            preset={periodPreset}
            onPresetChange={setPeriodPreset}
            customFrom={customFrom}
            customTo={customTo}
            onCustomFromChange={setCustomFrom}
            onCustomToChange={setCustomTo}
            hasActiveFilters={!!busqueda || periodPreset !== DEFAULT_PERIOD}
            onClear={() => {
              setBusqueda('')
              setPeriodPreset(DEFAULT_PERIOD)
              setCustomFrom('')
              setCustomTo('')
            }}
          >
            <div className="relative order-first w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <input
                aria-label="Buscar colaboradora"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Nombre, email o código…"
                className="h-9 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-sm text-foreground focus:border-brand-500 focus:outline-none"
              />
            </div>
          </PeriodFilterBar>

          <div className="grid gap-4 lg:grid-cols-[1fr_1.05fr]">
            <Tarjeta
              titulo="Quién trae dinero"
              nota={`${sinDecimales(totales.cash)} cobrados · ${sinDecimales(totales.comisiones)} en comisiones`}
            >
              <QuienTraeDinero
                personas={lista.map(({ perfil, kpi }) => ({
                  id: perfil.id,
                  nombre: nombreDe(perfil),
                  cobrado: kpi.cash,
                  comision: kpi.comisiones,
                }))}
                onAbrir={setDetalleId}
              />
            </Tarjeta>
            <Tarjeta
              titulo="De contacto a venta"
              nota={
                busqueda || estadoFiltro !== 'all' ? `${lista.length} de ${perfiles.length}` : 'Todas las colaboradoras'
              }
            >
              <EmbudoCinta
                etapas={[
                  { nombre: 'Contactos', valor: totales.contactos, detalle: 'a su nombre, en total' },
                  { nombre: 'Agendas', valor: totales.citas, detalle: PERIOD_LABELS[periodPreset].toLowerCase() },
                  {
                    nombre: 'Asistieron',
                    valor: totales.asistidas,
                    detalle:
                      totales.asistidas + totales.noPresentadas > 0
                        ? `${formatPercent((totales.asistidas / (totales.asistidas + totales.noPresentadas)) * 100, 0)} de asistencia`
                        : '—',
                  },
                  {
                    nombre: 'Compraron',
                    valor: totales.ventas,
                    detalle: pasoEtapa(totales.ventas, totales.asistidas, 'de asistentes', (n) => formatPercent(n, 0)),
                  },
                ]}
              />
            </Tarjeta>
          </div>

          <Chips
            etiqueta="Estado de la colaboradora"
            valor={estadoFiltro}
            onCambio={setEstadoFiltro}
            opciones={ESTADOS_FILTRO.map((e) => ({
              ...e,
              n: e.key === 'all' ? buscadas.length : buscadas.filter((p) => p.status === e.key).length,
            })).filter((e) => e.key !== 'inactive' || e.n > 0 || estadoFiltro === 'inactive')}
          />

          <Tabla
            columnas={[
              'Persona',
              'Contactos',
              'Agendas',
              'Asistieron',
              'Ventas',
              'Cobrado',
              <span
                key="comision"
                title="Comisión generada por lo cobrado en el periodo (misma fecha que el P&L). Lo que se paga cada mes está en Comisiones."
              >
                Comisión
              </span>,
              'Estado',
              <span key="acciones" className="sr-only">
                Acciones
              </span>,
            ]}
          >
            {lista.length === 0 && (
              <FilaVacia columnas={9}>
                {perfiles.length === 0
                  ? 'Aún no hay colaboradoras. Da de alta la primera desde «Configurar programa».'
                  : 'Ninguna colaboradora con estos filtros.'}
              </FilaVacia>
            )}
            {lista.map(({ perfil, kpi }) => (
              <FilaFicha key={perfil.id} href={null} onAbrir={() => setDetalleId(perfil.id)}>
                <td className="max-w-[240px] p-3">
                  <Persona
                    href={null}
                    onAbrir={() => setDetalleId(perfil.id)}
                    nombre={nombreDe(perfil)}
                    detalle={perfil.code ?? filaDeUser(perfil)?.email}
                  />
                </td>
                <td className="p-3 tabular-nums">{formatNumber(kpi.contactos)}</td>
                <td className="p-3 tabular-nums">
                  {formatNumber(kpi.citas)}
                  {kpi.canceladas > 0 && (
                    <span className="block whitespace-nowrap text-xs text-muted-foreground">
                      {kpi.canceladas} {kpi.canceladas === 1 ? 'cancelada' : 'canceladas'}
                    </span>
                  )}
                </td>
                <td className="p-3 tabular-nums">{formatNumber(kpi.asistidas)}</td>
                <td className="p-3 tabular-nums">{formatNumber(kpi.ventas)}</td>
                <td className="p-3 tabular-nums">
                  {sinDecimales(kpi.cash)}
                  {kpi.gross > kpi.cash && (
                    <span className="block whitespace-nowrap text-xs text-muted-foreground">
                      de {sinDecimales(kpi.gross)}
                    </span>
                  )}
                </td>
                <td className="p-3 tabular-nums">
                  <span className="font-medium">{sinDecimales(kpi.comisiones)}</span>
                  <span className="block whitespace-nowrap text-xs text-muted-foreground">
                    {perfil.default_commission_percent != null
                      ? `${formatNumber(num(perfil.default_commission_percent))} %`
                      : 'Sin % pactado'}
                  </span>
                </td>
                <td className="p-3">
                  <Estado tono={TONO_ESTADO[perfil.status ?? ''] ?? 'gris'}>
                    {ESTADO_LABELS[perfil.status ?? ''] ?? perfil.status ?? '—'}
                  </Estado>
                </td>
                <td className="p-3 text-right">
                  <MenuFila
                    etiqueta={`Acciones de ${nombreDe(perfil)}`}
                    acciones={[
                      { texto: 'Abrir su ficha', onClick: () => setDetalleId(perfil.id) },
                      !!perfil.code &&
                        puedeGestionar && { texto: 'Copiar su enlace', onClick: () => copiarEnlace(perfil) },
                      ...(['active', 'invited', 'pending_contract', 'suspended', 'inactive'] as const)
                        .filter((e) => puedeGestionar && e !== perfil.status)
                        .map((e) => ({
                          texto: `Pasar a «${ESTADO_LABELS[e]}»`,
                          disabled: guardandoEstado === perfil.id,
                          peligro: e === 'suspended' || e === 'inactive',
                          onClick: () => cambiarEstado(perfil, e),
                        })),
                    ]}
                  />
                </td>
              </FilaFicha>
            ))}
          </Tabla>

          {/* Altas por campaña: la conexión campañas ↔ atribución estructurada */}
          {puedeGestionar && (
            <Plegado
              titulo="Altas por campaña"
              resumen={`${campanaStats.filas.length} ${campanaStats.filas.length === 1 ? 'campaña' : 'campañas'} · ${campanaStats.altasConCampana} ${campanaStats.altasConCampana === 1 ? 'alta' : 'altas'}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <p className="text-xs text-muted-foreground">
                  Quién se dio de alta con el enlace de cada campaña en el periodo.
                </p>
                <Link
                  href={`/${tenant}/marketing/afiliados/campanas`}
                  className="text-xs text-brand-400 hover:underline underline-offset-4"
                >
                  Gestionar campañas →
                </Link>
              </div>
              {campanaStats.filas.length === 0 ? (
                <div className="p-6 text-center text-sm text-muted-foreground">
                  Aún no hay campañas. Crea una en Campañas y comparte su enlace de registro con ?c=slug para medir sus
                  altas aquí.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-muted-foreground border-b border-border">
                        <th className="px-4 py-2 font-medium">Campaña</th>
                        <th className="px-4 py-2 font-medium">Estado</th>
                        <th className="px-4 py-2 font-medium">Enlace de registro</th>
                        <th className="px-4 py-2 font-medium text-right">Miembros</th>
                        <th className="px-4 py-2 font-medium text-right">Altas del periodo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {campanaStats.filas.map((c) => (
                        <tr key={c.id} className="hover:bg-muted/40">
                          <td className="px-4 py-2 text-foreground">{c.name}</td>
                          <td className="px-4 py-2">
                            <span
                              className={`text-xs px-2 py-0.5 rounded-full border ${
                                c.is_active
                                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30'
                                  : 'bg-zinc-500/20 text-muted-foreground border-border/30'
                              }`}
                            >
                              {c.is_active ? 'Activa' : 'Inactiva'}
                            </span>
                          </td>
                          <td className="px-4 py-2 font-mono text-xs text-muted-foreground">
                            {c.registration_slug ? `?c=${c.registration_slug}` : '—'}
                          </td>
                          <td className="px-4 py-2 text-right text-foreground">{c.miembros}</td>
                          <td className="px-4 py-2 text-right text-brand-300 font-medium">{c.altas}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Plegado>
          )}

          {/* Directorio canónico: la persona es el punto de entrada. El enlace de captación es
              una herramienta secundaria dentro de su operación, no su "perfil". */}
          <Plegado
            titulo="Equipo que recibe comisiones"
            resumen={`${equipoComisionable.length} ${equipoComisionable.length === 1 ? 'persona' : 'personas'}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
              <p className="text-xs text-muted-foreground">
                Setters, closers y colaboradoras marcadas para comisionar en Configuración → Usuarios.
              </p>
              <select
                aria-label="Filtrar por rol"
                value={rolFiltro}
                onChange={(e) => setRolFiltro(e.target.value)}
                className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground focus:border-brand-500 focus:outline-none"
              >
                <option value="all">Todos los roles</option>
                {rolesComisionables.map((role) => (
                  <option key={role} value={role}>
                    {ROLE_LABELS[role as AppRole] ?? role}
                  </option>
                ))}
              </select>
            </div>
            {equipoComisionable.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                No hay personas que coincidan con los filtros y tengan activada la opción «Recibe comisiones».
              </div>
            ) : (
              <div className="divide-y divide-border">
                {equipoComisionable.map((persona) => {
                  const role = rolDePersona(persona)
                  const enlaces = enlacesDePersona(persona)
                  const selectedId = enlaceSeleccionado[persona.id] ?? enlaces[0]?.id ?? ''
                  const perfilHref = `/${tenant}/comisiones?member=${encodeURIComponent(persona.id)}`
                  return (
                    <div
                      key={persona.id}
                      className="grid gap-3 px-4 py-3 transition-colors hover:bg-muted/30 md:grid-cols-[minmax(0,1.2fr)_minmax(120px,.55fr)_minmax(0,1.35fr)_auto] md:items-center"
                    >
                      <div className="min-w-0">
                        <Link
                          href={perfilHref}
                          className="truncate text-sm font-medium text-foreground underline-offset-4 hover:text-brand-300 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
                        >
                          {persona.full_name ?? 'Sin nombre'}
                        </Link>
                        <p className="truncate text-xs text-muted-foreground">{persona.email ?? 'Sin email'}</p>
                        {(persona.tracking_code || persona.affiliate_code) && (
                          <p className="truncate text-xs text-muted-foreground">
                            Código personal:{' '}
                            <span className="font-mono text-foreground">
                              {persona.tracking_code || persona.affiliate_code}
                            </span>
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="rounded border border-border bg-muted/30 px-2 py-1 text-foreground">
                          {ROLE_LABELS[role as AppRole] ?? (role || 'Sin rol')}
                        </span>
                        {!persona.is_active && <span className="text-muted-foreground">Inactivo</span>}
                      </div>
                      <div className="flex min-w-0 flex-col gap-2 sm:flex-row sm:items-center md:justify-end">
                        {enlaces.length > 0 ? (
                          <>
                            <label className="sr-only" htmlFor={`enlace-${persona.id}`}>
                              Enlace para {persona.full_name ?? persona.email ?? 'miembro'}
                            </label>
                            <select
                              id={`enlace-${persona.id}`}
                              value={selectedId}
                              onChange={(e) =>
                                setEnlaceSeleccionado((prev) => ({ ...prev, [persona.id]: e.target.value }))
                              }
                              className="min-w-0 flex-1 rounded border border-border bg-background px-2.5 py-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50"
                            >
                              {enlaces.map((enlace) => (
                                <option key={enlace.id} value={enlace.id}>
                                  {enlace.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => copiarEnlaceEquipo(persona)}
                              className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded border border-border px-3 py-2 text-xs font-medium text-foreground hover:bg-muted/50 focus:outline-none focus:ring-2 focus:ring-brand-500/50 active:translate-y-px"
                            >
                              {copiadoId === `equipo:${persona.id}` ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                              Copiar enlace
                            </button>
                          </>
                        ) : (
                          <Link
                            href={
                              role === 'affiliate'
                                ? `/${tenant}/marketing/afiliados/campanas`
                                : `/${tenant}/recursos/enlaces`
                            }
                            className="text-xs text-brand-400 hover:underline underline-offset-4"
                          >
                            {persona.tracking_code || persona.affiliate_code
                              ? role === 'affiliate'
                                ? 'Asignar una campaña'
                                : 'Crear plantilla para este rol'
                              : 'Generar código de tracking'}
                          </Link>
                        )}
                      </div>
                      <Link
                        href={perfilHref}
                        className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md border border-brand-500/40 bg-brand-500/10 px-3 py-2 text-xs font-medium text-brand-300 transition-colors hover:bg-brand-500/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/50"
                        aria-label={`Abrir perfil financiero de ${persona.full_name ?? persona.email ?? 'miembro'}`}
                      >
                        Abrir perfil
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  )
                })}
              </div>
            )}
          </Plegado>
        </>
      )}
    </div>
  )
}

// --- §46 Detalle: KPIs del colaborador + enlaces a las vistas existentes ---
function FichaColaborador({
  tenant,
  perfil,
  kpi,
  comisiones,
  ventas,
  contactosPorPerfil,
  citas,
  periodPreset,
  onVolver,
  onCopiar,
  copiado,
  campanas,
  desglose,
}: {
  tenant: string
  perfil: PerfilColaborador
  kpi: KpiColaborador
  comisiones: ComisionRow[]
  ventas: VentaRow[]
  contactosPorPerfil: Map<string, string[]>
  citas: CitaRow[]
  periodPreset: PeriodPreset
  onVolver: (() => void) | null
  onCopiar?: (perfil: PerfilColaborador) => void
  copiado?: boolean
  campanas?: { name: string; is_active: boolean; slug: string | null }[]
  desglose: DesgloseComisiones
}) {
  const [contactos, setContactos] = useState<ContactoRow[]>([])
  const [cualificaciones, setCualificaciones] = useState<Record<string, Record<string, unknown> | null>>({})

  const contactIds = useMemo(
    () => (contactosPorPerfil.get(perfil.id) ?? []).slice(0, 200),
    [contactosPorPerfil, perfil.id]
  )

  useEffect(() => {
    let vivo = true
    ;(async () => {
      if (contactIds.length === 0) {
        setContactos([])
        setCualificaciones({})
        return
      }
      const sb = createClient()
      // La CUALIFICACIÓN (lo que respondió el lead en el formulario de agendar)
      // vive en appointments.qualification como { respuestas: [{q, a}] + claves }:
      // el webhook de GHL/Calendly la escribe al llegar. Una query con todas las
      // columnas y agregación en memoria evita pedir un jsonb por cita.
      const [resC, resA] = await Promise.all([
        sb
          .from('contacts')
          .select('id, full_name, lead_status, created_at')
          .in('id', contactIds)
          .order('created_at', { ascending: false })
          .limit(200),
        sb
          .from('appointments')
          .select('contact_id, qualification')
          .in('contact_id', contactIds)
          .not('qualification', 'is', null),
      ])
      if (!vivo) return
      const cual: Record<string, Record<string, unknown> | null> = {}
      for (const fila of (resA.data ?? []) as {
        contact_id: string | null
        qualification: Record<string, unknown> | null
      }[]) {
        if (fila.contact_id && fila.qualification) cual[fila.contact_id] = fila.qualification
      }
      setCualificaciones(cual)
      if (vivo) setContactos((resC.data ?? []) as ContactoRow[])
    })()
    return () => {
      vivo = false
    }
  }, [contactIds])

  const nombreDe = useMemo(() => new Map(contactos.map((c) => [c.id, c.full_name || 'Contacto'])), [contactos])
  const idsContacto = useMemo(() => new Set(contactosPorPerfil.get(perfil.id) ?? []), [contactosPorPerfil, perfil.id])

  // CUALIFICACIÓN AGREGADA: de las respuestas {respuestas: [{q, a}]} de SUS citas,
  // cuántas respuestas dio cada opción por pregunta — así el colaborador (y el admin)
  // saben CÓMO de cualificados llegan sus leads, no solo cuántos.
  const cualificacionAgregada = useMemo(() => {
    const porPregunta = new Map<string, Map<string, number>>()
    for (const qual of Object.values(cualificaciones)) {
      const respuestas = qual?.respuestas
      if (!Array.isArray(respuestas)) continue
      for (const { q, a } of respuestas as { q?: string; a?: string }[]) {
        if (!q) continue
        const clave = String(q)
        const opciones = porPregunta.get(clave) ?? new Map<string, number>()
        const respuesta = (a ?? '').trim() || '(sin respuesta)'
        opciones.set(respuesta, (opciones.get(respuesta) ?? 0) + 1)
        porPregunta.set(clave, opciones)
      }
    }
    return [...porPregunta.entries()]
      .map(([pregunta, opciones]) => ({
        pregunta,
        total: [...opciones.values()].reduce((acc, n) => acc + n, 0),
        opciones: [...opciones.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5),
      }))
      .sort((x, y) => y.total - x.total)
      .slice(0, 6)
  }, [cualificaciones])

  const ventasDelColaborador = useMemo(
    () =>
      ventas
        .filter(
          (v) => v.contact_id && idsContacto.has(v.contact_id) && cuentaComoVenta({ ...v, status: v.status ?? '' })
        )
        .slice()
        .sort((a, b) => ((a.sale_date ?? '') < (b.sale_date ?? '') ? 1 : -1))
        .slice(0, 25),
    [ventas, idsContacto]
  )

  const comisionesDelColaborador = useMemo(
    () =>
      comisiones
        .filter((c) => c.status !== 'cancelled')
        .slice()
        .sort((a, b) => ((a.created_at ?? '') < (b.created_at ?? '') ? 1 : -1))
        .slice(0, 15),
    [comisiones]
  )

  const periodo = PERIOD_LABELS[periodPreset].toLowerCase()
  const partesComision: [string, number][] = [
    ['Este mes', desglose.cashEsteMes],
    ['Meses anteriores', desglose.cashMesesAnteriores],
    ...(desglose.sinCashVinculado !== 0
      ? ([['Sin cobro asociado', desglose.sinCashVinculado]] as [string, number][])
      : []),
  ]
  const maxParte = Math.max(1, ...partesComision.map(([, n]) => n))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onVolver && (
            <button
              type="button"
              onClick={onVolver}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Volver al listado
            </button>
          )}
          <h2 className="text-lg font-semibold text-foreground">
            {filaDeUser(perfil)?.full_name ?? perfil.name ?? 'Colaborador'}
            <span className="ml-2 font-mono text-xs text-muted-foreground">{perfil.code ?? '—'}</span>
            {perfil.code && onCopiar && (
              <button
                type="button"
                title={`Copiar enlace de referido con ?ref=${perfil.code}`}
                onClick={() => onCopiar(perfil)}
                className="inline-flex items-center justify-center w-6 h-6 rounded hover:bg-muted/60 text-muted-foreground hover:text-foreground"
              >
                {copiado ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            )}
          </h2>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <Link href={`/${tenant}/comisiones`} className="text-brand-400 hover:underline underline-offset-4">
            Ver sus comisiones
          </Link>{' '}
          <Link
            href={`/${tenant}/marketing/adquisicion/atribucion`}
            className="text-brand-400 hover:underline underline-offset-4"
          >
            Ver de dónde vienen
          </Link>
        </div>
      </div>

      {campanas && campanas.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Campañas asignadas:</span>
          {campanas.map((c) => (
            <span
              key={c.name}
              className={`rounded-full border px-2 py-0.5 ${
                c.is_active
                  ? 'border-brand-500/30 bg-brand-500/10 text-brand-300'
                  : 'border-border bg-muted text-muted-foreground'
              }`}
            >
              {c.name}
              {!c.is_active && ' (inactiva)'}
            </span>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1.35fr_1fr]">
        <Tarjeta titulo="Lo que ha traído" nota={`agendas y ventas: ${periodo}`}>
          <EmbudoCinta
            etapas={[
              { nombre: 'Contactos', valor: kpi.contactos, detalle: 'a su nombre, en total' },
              { nombre: 'Agendas', valor: kpi.citas, detalle: `${formatNumber(kpi.canceladas)} canceladas` },
              {
                nombre: 'Asistieron',
                valor: kpi.asistidas,
                detalle:
                  kpi.asistidas + kpi.noPresentadas > 0
                    ? `${formatPercent((kpi.asistidas / (kpi.asistidas + kpi.noPresentadas)) * 100, 0)} de asistencia`
                    : '—',
              },
              {
                nombre: 'Compraron',
                valor: kpi.ventas,
                detalle: pasoEtapa(kpi.ventas, kpi.asistidas, 'de asistentes', (n) => formatPercent(n, 0)),
              },
            ]}
          />
        </Tarjeta>
        <Tarjeta
          titulo="Dinero y comisión"
          nota={
            perfil.default_commission_percent != null
              ? `${formatPercent(num(perfil.default_commission_percent), 0)} pactado`
              : 'sin % pactado'
          }
        >
          <p className="mt-3 text-2xl font-semibold tabular-nums text-foreground">{formatCurrency(kpi.cash)}</p>
          <p className="text-xs text-muted-foreground">cobrado de sus ventas, {periodo}</p>
          <p className="mt-3 text-sm text-foreground">
            <span className="font-medium tabular-nums">{formatCurrency(kpi.comisiones)}</span>{' '}
            <span className="text-muted-foreground">de comisión, {periodo}</span>
          </p>
          <div className="mt-4 border-t border-border pt-3">
            <p className="text-xs text-muted-foreground">
              Desde el principio: <span className="tabular-nums text-foreground">{formatCurrency(desglose.total)}</span>{' '}
              de comisión. Según cuándo pagó el cliente:
            </p>
            <ul className="mt-3 space-y-2.5">
              {partesComision.map(([etiqueta, importe], i) => (
                <BarraFila key={etiqueta} etiqueta={etiqueta} pct={(importe / maxParte) * 100} apagada={i > 0}>
                  {formatCurrency(importe)}
                </BarraFila>
              ))}
            </ul>
            {desglose.sinCashVinculado !== 0 && (
              <p className="mt-2 text-xs text-muted-foreground">
                Sin cobro asociado: cuotas futuras, devoluciones y ajustes.
              </p>
            )}
          </div>
        </Tarjeta>
      </div>

      {/* CUALIFICACIÓN: lo que respondieron SUS leads al agendar (webhook GHL/Calendly) */}
      <div className="dashboard-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground">Cualificación de sus leads</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Lo que contestaron en el formulario al agendar</p>
        </div>
        {cualificacionAgregada.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            Todavía no hay respuestas. Aparecerán cuando sus contactos agenden y rellenen el formulario.
          </div>
        ) : (
          <div className="p-4 grid gap-4 md:grid-cols-2">
            {cualificacionAgregada.map(({ pregunta, total, opciones }) => (
              <div key={pregunta}>
                <div className="text-xs font-medium text-foreground mb-1.5">
                  {pregunta} <span className="text-muted-foreground">({total})</span>
                </div>
                {opciones.map(([respuesta, n]) => (
                  <div key={respuesta} className="flex items-center gap-2 text-xs mb-1">
                    <div
                      className="h-1.5 rounded bg-brand-500/40"
                      style={{ width: `${Math.max(6, (n / total) * 90)}px` }}
                    />
                    <span className="text-muted-foreground truncate">{respuesta}</span>
                    <span className="text-foreground font-medium">{n}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Ventas ENLAZADAS a la vista existente de registro de ventas + ficha del contacto */}
      <div className="dashboard-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground">Ventas de sus contactos</h3>
        </div>
        {ventasDelColaborador.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">Sus contactos todavía no han comprado.</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="px-4 py-2 font-medium">Fecha</th>
                <th className="px-4 py-2 font-medium">Contacto</th>
                <th className="px-4 py-2 font-medium text-right">Importe</th>
                <th className="px-4 py-2 font-medium"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {ventasDelColaborador.map((v) => (
                <tr key={v.id} className="hover:bg-muted/40">
                  <td className="px-4 py-2 text-foreground">{formatDate(v.sale_date)}</td>
                  <td className="px-4 py-2">
                    {v.contact_id ? (
                      <Link
                        href={`/${tenant}/crm/contactos/${v.contact_id}`}
                        className="text-brand-400 hover:underline"
                      >
                        {nombreDe.get(v.contact_id) ?? 'Ver contacto'}
                      </Link>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-4 py-2 text-right text-foreground">{formatCurrency(num(v.gross_amount))}</td>
                  <td className="px-4 py-2 text-right">
                    <Link
                      href={`/${tenant}/ventas/registro/${v.id}`}
                      className="text-xs text-muted-foreground hover:text-foreground"
                    >
                      Abrir venta →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Contactos ENLAZADOS al CRM (máx. 200 recientes del scope) */}
      <div className="dashboard-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <h3 className="text-sm font-semibold text-foreground">Contactos atribuidos</h3>
        </div>
        {contactos.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">
            Ningún contacto atribuido todavía (llegarán con ?ref={perfil.code ?? ''}).
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="px-4 py-2 font-medium">Nombre</th>
                <th className="px-4 py-2 font-medium">Estado</th>
                <th className="px-4 py-2 font-medium">Alta</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {contactos.map((c) => (
                <tr key={c.id} className="hover:bg-muted/40">
                  <td className="px-4 py-2">
                    <Link href={`/${tenant}/crm/contactos/${c.id}`} className="text-brand-400 hover:underline">
                      {c.full_name || 'Sin nombre'}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">{c.lead_status ?? '—'}</td>
                  <td className="px-4 py-2 text-muted-foreground">{formatDate(c.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Últimas comisiones del LEDGER real (la vista completa vive en /comisiones) */}
      <div className="dashboard-card overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">Últimas comisiones</h3>
          <Link href={`/${tenant}/comisiones`} className="text-xs text-brand-400 hover:underline">
            Ver todas →
          </Link>
        </div>
        {comisionesDelColaborador.length === 0 ? (
          <div className="p-6 text-center text-sm text-muted-foreground">Sin comisiones generadas todavía.</div>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border">
                <th className="px-4 py-2 font-medium">Fecha</th>
                <th className="px-4 py-2 font-medium">Lane</th>
                <th className="px-4 py-2 font-medium text-right">%</th>
                <th className="px-4 py-2 font-medium text-right">Importe</th>
                <th className="px-4 py-2 font-medium">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {comisionesDelColaborador.map((c) => (
                <tr key={c.id} className="hover:bg-muted/40">
                  <td className="px-4 py-2 text-foreground">{formatDate(c.created_at)}</td>
                  <td className="px-4 py-2 text-muted-foreground">{c.participant_type ?? '—'}</td>
                  <td className="px-4 py-2 text-right text-muted-foreground">
                    {c.percent != null ? `${num(c.percent)}%` : '—'}
                  </td>
                  <td className="px-4 py-2 text-right text-emerald-400">{formatCurrency(num(c.commission_amount))}</td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {COMISION_STATUS_LABELS[c.status ?? ''] ?? c.status ?? '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
