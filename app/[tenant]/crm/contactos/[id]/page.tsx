'use client'

import { ESTADOS_COLABORADOR_ASIGNABLES } from '@/lib/collaborators/estados-asignables'
import { Fragment, useState, useEffect, useMemo } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { useRouter, useParams } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { ContactForm, type ContactFormData } from '@/components/contacts/ContactForm'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Badge } from '@/components/ui/badge'
import { ContactFormResponses } from '@/components/contacts/ContactFormResponses'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  ArrowLeft,
  Mail,
  Phone,
  Globe,
  Building2,
  Calendar,
  ShoppingCart,
  PlayCircle,
  AtSign,
  UserX,
  Send,
  MessageSquare,
  GraduationCap,
  Tag,
  Clock,
  Link2,
  ShoppingBag,
  StickyNote,
  FileText,
  Pencil,
  ListTree,
  CreditCard,
  AlertCircle,
} from 'lucide-react'
import { formatDate, formatDateTime, formatCurrency } from '@/lib/utils'
import { toast } from 'sonner'
import type {
  Contact,
  ContactAttribution,
  Appointment,
  Sale,
  User,
  PaymentPlan,
  Collection,
  SaleExpectedInstallment,
  Commission,
  CustomFieldDef,
} from '@/lib/types/database'
import { planCuotasDeVenta, type PlanCuotas } from '@/lib/sales/plan-cuotas'
import type { PasoJourney } from '@/lib/students/journey'
import type { Qualification, QualificationAnswer } from '@/lib/qualification'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { buildContactTimeline } from '@/lib/contact-timeline'
import { ContactActivity as ActividadContacto } from '@/components/contacts/ContactActivity'
import { ContactSidePanel } from '@/components/contacts/ContactSidePanel'
import { enlaceLlamada, numeroWhatsapp } from '@/lib/crm/enlaces-contacto'
import { estadoReal, estadoRealMeta, type EstadoReal } from '@/lib/crm/estado-real'
import { esIntento } from '@/lib/crm/intentos'
import type { ConversacionContacto } from '@/lib/crm/mensajes-actividad'
import { puedeEditarContacto, puedeVerMensajes } from '@/lib/crm/permisos-contacto'
import { isNoShow } from '@/lib/appointments/status'
import { isLeadership, type AppRole } from '@/lib/auth/permissions'
import { tenantUsersQuery } from '@/lib/users'

type ContactNote = {
  id: string
  contact_id: string
  author_id: string | null
  note: string
  created_at: string
  author?: { full_name: string } | null
}

type CollaboratorOption = { id: string; code: string; name: string; status: string }

const APPOINTMENT_STATUS_COLORS: Record<string, string> = {
  scheduled: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  confirmed: 'bg-green-500/20 text-green-400 border-green-500/30',
  show: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  no_show: 'bg-red-500/20 text-red-400 border-red-500/30',
  cancelled: 'bg-zinc-500/20 text-muted-foreground border-border/30',
  rescheduled: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  completed: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  cancelled_admin: 'bg-zinc-500/20 text-muted-foreground border-border/30',
  cancelled_lead: 'bg-zinc-500/20 text-muted-foreground border-border/30',
}

const APPOINTMENT_STATUS_LABELS: Record<string, string> = {
  scheduled: 'Agendada',
  confirmed: 'Confirmada',
  show: 'Se presentó',
  no_show: 'No asistió',
  cancelled: 'Cancelada',
  rescheduled: 'Reagendada',
  completed: 'Completada',
  cancelled_admin: 'Cancelada (admin)',
  cancelled_lead: 'Cancelada (lead)',
}

// Pestañas que un enlace puede pedir (`?tab=alumno` desde Alumnos). Cualquier otro valor se ignora en vez de dejar la
// ficha en una pestaña que no existe.
const PESTANAS = ['info', 'timeline', 'attribution', 'alumno', 'forms', 'notes', 'appointments', 'sales']

const ROL_COMISION: Record<string, string> = {
  setter: 'Setter',
  closer: 'Closer',
  affiliate: 'Colaboradora',
  collaborator: 'Colaboradora',
  manager: 'Manager',
}

const ESTADO_VENTA: Record<string, string> = {
  active: 'Activa',
  refunded: 'Devuelta',
  partial_refund: 'Devuelta en parte',
  chargeback: 'Chargeback',
  cancelled: 'Cancelada',
}

const SALE_STATUS_COLORS: Record<string, string> = {
  // Verde = dinero cobrado, coherente con la categoría "Comprado" del calendario de citas.
  active: 'bg-green-500/20 text-green-400 border-green-500/30',
  refunded: 'bg-red-500/20 text-red-400 border-red-500/30',
  partial_refund: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  chargeback: 'bg-red-500/20 text-red-400 border-red-500/30',
  cancelled: 'bg-zinc-500/20 text-muted-foreground border-border/30',
}

const ENGAGEMENT_COLORS: Record<string, string> = {
  alto: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  medio: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  bajo: 'bg-red-500/20 text-red-400 border-red-500/30',
}

type AppointmentWithNames = Appointment & {
  setter?: { full_name: string } | null
  closer?: { full_name: string } | null
}

type SetterOpcion = { id: string; full_name: string }

type ContactActivity = {
  id: string
  type: string
  direction: string | null
  result: string | null
  duration_min: number | null
  notes: string | null
  created_at: string
  author?: string
}

type ContactContract = {
  id: string
  title: string | null
  status: string
  url: string | null
  signed_at: string | null
  created_at: string
}

type CsmEvent = {
  id: string
  type: string
  event_datetime: string
  status: string | null
  grade: number | null
  success: string | null
  recording_url: string | null
  notes: string | null
}

// Next.js 15: `params` pasa a ser una Promise — useParams() de next/navigation sigue siendo
// síncrono en Client Components, evita React.use() (requiere React 19).
export default function ContactDetailPage() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const puedeGestionarAtribucion = sesion?.rol === 'admin' || sesion?.rol === 'director'
  // Mismo criterio que la lista de agendas y que el endpoint reassign-setter: solo liderazgo.
  const puedeAsignarSetter = isLeadership((sesion?.rol ?? '') as AppRole)
  const [setters, setSetters] = useState<SetterOpcion[]>([])
  const [setterGuardandoId, setSetterGuardandoId] = useState<string | null>(null)
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const [contact, setContact] = useState<Contact | null>(null)
  const [attributions, setAttributions] = useState<ContactAttribution[]>([])
  // Campos personalizados de la subcuenta (§1): catálogo + guardado en lote desde la ficha.
  const [customDefs, setCustomDefs] = useState<CustomFieldDef[]>([])
  const [customDraft, setCustomDraft] = useState<Record<string, string>>({})
  const [customSaving, setCustomSaving] = useState(false)
  const [appointments, setAppointments] = useState<AppointmentWithNames[]>([])
  const [sales, setSales] = useState<Sale[]>([])
  // PLAN DE COBRO + comisiones por venta (22-sep): la ficha deja claro el dinero del contacto
  // — cada cuota con su fecha y estado (Cobrada / Por recolectar / Impago) y las comisiones que
  // cada venta genera con su mes de liquidación. RLS de colaborador scope aplica igual.
  type VentaConPlan = Sale & { payment_plans?: Pick<PaymentPlan, 'number_of_payments' | 'method'> | null }
  const [ventasConPlan, setVentasConPlan] = useState<VentaConPlan[]>([])
  const [installmentsContacto, setInstallmentsContacto] = useState<SaleExpectedInstallment[]>([])
  const [collectionsContacto, setCollectionsContacto] = useState<Collection[]>([])
  const [commissionsContacto, setCommissionsContacto] = useState<Commission[]>([])
  const [csmEvents, setCsmEvents] = useState<CsmEvent[]>([])
  const [notes, setNotes] = useState<ContactNote[]>([])
  const [activities, setActivities] = useState<ContactActivity[]>([])
  const [contracts, setContracts] = useState<ContactContract[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [newNote, setNewNote] = useState('')
  const [savingNote, setSavingNote] = useState(false)
  const [currentUser, setCurrentUser] = useState<Pick<User, 'id'> | null>(null)
  const [editingAppointmentId, setEditingAppointmentId] = useState<string | null>(null)
  const [appointmentDraft, setAppointmentDraft] = useState<{ status: string; notes: string } | null>(null)
  const [savingAppointment, setSavingAppointment] = useState(false)
  // Atribución de colaborador (afiliado) por contacto: asignar/quitar desde la ficha (§ override
  // administrativo de app/api/[tenant]/evergreen/colaboradores/attribution).
  const [colaboradores, setColaboradores] = useState<CollaboratorOption[]>([])
  const [editingColaborador, setEditingColaborador] = useState(false)
  const [colaboradorDraft, setColaboradorDraft] = useState<string>('__none__')
  const [colaboradorReason, setColaboradorReason] = useState('')
  const [savingColaborador, setSavingColaborador] = useState(false)
  const [tab, setTab] = useState('timeline')
  const puedeEditar = puedeEditarContacto(sesion?.rol)
  const [conversaciones, setConversaciones] = useState<ConversacionContacto[]>([])
  // Lo calcula el servidor: un closer o un setter solo leen SUS ventas y SUS actividades.
  const [hecho, setHecho] = useState<EstadoReal | null>(null)
  const [intentos, setIntentos] = useState<number | null>(null)

  // Historial completo del contacto (petición 22-sep): creado, atribución, agendas, grabaciones,
  // transcripciones, ventas, pagos, impagos, CSM, feedback del formulario, notas y contratos —
  // todo en una sola timeline ordenada por fecha real del evento. Las lecturas son de la
  // subcuenta: pagos y cuotas se FILTRAN por las ventas de ESTE contacto (nada de otros contactos).
  const timeline = useMemo(() => {
    const saleIds = new Set(sales.map((s) => s.id))
    return buildContactTimeline(attributions, appointments, sales, notes, activities, contracts, {
      contact: contact ? { createdAt: contact.created_at, fullName: contact.full_name } : null,
      payments: collectionsContacto.filter((c) => saleIds.has(c.sale_id)),
      delinquencies: installmentsContacto.filter((i) => saleIds.has(i.sale_id)),
      csmEvents,
      conversaciones,
      feedback:
        contact?.qualification_updated_at && (contact.qualification as Qualification | null)?.respuestas?.length
          ? {
              answers: (contact.qualification as Qualification).respuestas ?? [],
              updatedAt: contact.qualification_updated_at,
            }
          : null,
    })
  }, [
    attributions,
    appointments,
    sales,
    notes,
    activities,
    contracts,
    contact,
    collectionsContacto,
    installmentsContacto,
    csmEvents,
    conversaciones,
  ])

  // Desglose de dinero por venta: plan de cuotas (real o previsión) + comisiones generadas.
  const desgloseVentas = useMemo(() => {
    return ventasConPlan.map((venta) => {
      const plan = planCuotasDeVenta(
        installmentsContacto.filter((i) => i.sale_id === venta.id),
        collectionsContacto.filter((c) => c.sale_id === venta.id),
        {
          grossAmount: Number(venta.gross_amount),
          saleDate: venta.sale_date,
          paymentPlan: venta.payment_plans ?? null,
          installmentsCount: venta.installments_count,
          installmentsStartDate: venta.installments_start_date,
        }
      )
      const comisiones = commissionsContacto.filter((c) => c.sale_id === venta.id)
      return { venta, plan, comisiones }
    })
  }, [ventasConPlan, installmentsContacto, collectionsContacto, commissionsContacto])

  const load = async () => {
    const supabase = createClient()
    setLoadError(false)

    const hechosReq = fetch(`/api/${tenant}/evergreen/contacts/estados?id=${id}`)
      .then(async (r) => (r.ok ? ((await r.json()) as { hechos: Record<string, EstadoReal>; intentos: number }) : null))
      .catch(() => null)
    const mensajesReq = puedeVerMensajes(sesion?.rol)
      ? supabase
          .from('conversations')
          .select('id, channel, conversation_messages(id, direction, body, sent_at)')
          .eq('contact_id', id)
          .eq('tenant_id', tenantId)
          .order('sent_at', { referencedTable: 'conversation_messages', ascending: false })
          .limit(200, { referencedTable: 'conversation_messages' })
      : null

    const [contactRes, attrRes, appRes, csmRes, salesRes, notesRes, activitiesRes, contractsRes, defsRes, colabRes] =
      await Promise.all([
        supabase.from('contacts').select('*').eq('id', id).eq('tenant_id', tenantId).single(),
        supabase
          .from('contact_attributions')
          .select('*')
          .eq('contact_id', id)
          .eq('tenant_id', tenantId)
          .order('first_touch_at'),
        supabase
          .from('appointments')
          .select('*, setter:setter_id(full_name), closer:closer_id(full_name)')
          .eq('contact_id', id)
          .eq('tenant_id', tenantId)
          .order('appointment_datetime', { ascending: false }),
        // Historial completo: eventos CSM del contacto (onboarding, feedback de clases…).
        supabase.from('csm_events').select('*').eq('contact_id', id).eq('tenant_id', tenantId),
        supabase
          .from('sales')
          .select('*, payment_plans(number_of_payments, method)')
          .eq('contact_id', id)
          .eq('tenant_id', tenantId)
          .order('sale_date', { ascending: false }),
        supabase
          .from('contact_notes')
          .select('*, author:author_id(full_name)')
          .eq('contact_id', id)
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false }),
        supabase
          .from('activities')
          .select('id, type, direction, result, duration_min, notes, created_at, users(full_name)')
          .eq('contact_id', id)
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false }),
        supabase
          .from('contracts')
          .select('id, title, status, url, signed_at, created_at')
          .eq('contact_id', id)
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false }),
        supabase
          .from('custom_field_defs')
          .select('*')
          .eq('tenant_id', tenantId)
          .order('sort_order', { ascending: true }),
        // Colaboradores activos de la subcuenta, para el selector de atribución (admin/director).
        supabase
          .from('collaborator_profiles')
          .select('id, code, name, status')
          .eq('tenant_id', tenantId)
          .in('status', [...ESTADOS_COLABORADOR_ASIGNABLES])
          .order('name'),
      ])

    if (sesion) setCurrentUser({ id: sesion.userId })

    // Un fallo de lectura NO es "contacto no encontrado": borraría la ficha de la vista.
    if (contactRes.error) {
      setLoadError(true)
      setLoading(false)
      return
    }
    if (!contactRes.data) {
      setNotFound(true)
      setLoading(false)
      return
    }

    // Sin esto, un fallo de RLS en sales/appointments de este contacto (p.ej. por scope de
    // equipo) mostraba "sin ventas / sin citas" en silencio, cuando en realidad las hay pero
    // están ocultas por permisos — riesgo de decisión errónea (duplicar una venta creyendo que
    // no existe).
    if (attrRes.error) toast.error('Error al cargar la atribución', { description: attrRes.error.message })
    if (appRes.error) toast.error('Error al cargar las agendas', { description: appRes.error.message })
    if (salesRes.error) toast.error('Error al cargar las ventas', { description: salesRes.error.message })
    if (notesRes.error) toast.error('Error al cargar las notas', { description: notesRes.error.message })
    if (activitiesRes.error)
      toast.error('Error al cargar las interacciones', { description: activitiesRes.error.message })
    if (contractsRes.error) toast.error('Error al cargar los contratos', { description: contractsRes.error.message })
    if (csmRes.error) toast.error('Error al cargar los eventos CSM', { description: csmRes.error.message })
    if (defsRes.error) toast.error('Error al cargar los campos personalizados', { description: defsRes.error.message })
    if (colabRes.error) toast.error('Error al cargar los colaboradores', { description: colabRes.error.message })

    // No cargamos cuotas, cobros ni comisiones de todo el tenant para filtrarlos en el navegador:
    // además de ser costoso, exponía datos financieros de otros contactos. La venta ya está
    // acotada a esta ficha; todas las lecturas dependientes deben usar exactamente esos IDs.
    const saleIds = (salesRes.data ?? []).map((sale) => sale.id)
    const [instRes, collRes, comRes] = saleIds.length
      ? await Promise.all([
          supabase.from('sale_expected_installments').select('*').in('sale_id', saleIds).order('installment_number'),
          supabase.from('collections').select('*').in('sale_id', saleIds).order('collected_at'),
          supabase
            .from('commissions')
            .select(
              'id, sale_id, participant_type, percent, base_amount, commission_amount, direction, status, liquidation_month, created_at'
            )
            .in('sale_id', saleIds),
        ])
      : [
          { data: [], error: null },
          { data: [], error: null },
          { data: [], error: null },
        ]
    if (instRes.error) toast.error('Error al cargar las cuotas', { description: instRes.error.message })
    if (collRes.error) toast.error('Error al cargar los cobros', { description: collRes.error.message })
    if (comRes.error) toast.error('Error al cargar las comisiones', { description: comRes.error.message })

    const [hechosRes, mensajesRes] = await Promise.all([hechosReq, mensajesReq])
    if (!hechosRes)
      toast.error('No se pudo calcular el estado real', { description: 'Se muestra el último estado guardado.' })
    if (mensajesRes?.error) toast.error('Error al cargar los mensajes', { description: mensajesRes.error.message })
    setHecho(hechosRes?.hechos[id] ?? null)
    setIntentos(hechosRes?.intentos ?? null)
    setConversaciones((mensajesRes?.data as ConversacionContacto[] | null | undefined) ?? [])

    setContact(contactRes.data)
    setAttributions(attrRes.data ?? [])
    setAppointments((appRes.data as AppointmentWithNames[]) ?? [])
    setSales(salesRes.data ?? [])
    setNotes((notesRes.data as ContactNote[]) ?? [])
    setActivities(
      ((activitiesRes.data ?? []) as Array<ContactActivity & { users?: { full_name?: string } | null }>).map(
        (activity) => ({
          ...activity,
          author: activity.users?.full_name || 'Alguien',
        })
      )
    )
    setContracts((contractsRes.data as ContactContract[]) ?? [])
    setCustomDefs((defsRes.data as CustomFieldDef[]) ?? [])
    setVentasConPlan((salesRes.data as VentaConPlan[]) ?? [])
    setInstallmentsContacto((instRes.data as SaleExpectedInstallment[]) ?? [])
    setCollectionsContacto((collRes.data as Collection[]) ?? [])
    setCommissionsContacto((comRes.data as Commission[]) ?? [])
    setCsmEvents((csmRes.data as CsmEvent[]) ?? [])
    setColaboradores((colabRes.data as CollaboratorOption[]) ?? [])
    if (puedeAsignarSetter) {
      const { data: usuarios, error: settersError } = await tenantUsersQuery(
        supabase,
        tenantId,
        'id, full_name, roles(key)'
      ).eq('is_active', true)
      if (settersError) toast.error('Error al cargar los setters', { description: settersError.message })
      setSetters(
        ((usuarios ?? []) as unknown as { id: string; full_name: string | null; roles?: { key?: string } | null }[])
          .filter((u) => u.roles?.key === 'setter')
          .map((u) => ({ id: u.id, full_name: u.full_name ?? 'Sin nombre' }))
          .sort((a, b) => a.full_name.localeCompare(b.full_name))
      )
    }
    setLoading(false)
  }

  useEffect(() => {
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, sesion])

  // La pestaña puede venir en el enlace (?tab=alumno desde Alumnos). Se lee de la URL en el navegador en vez de con
  // useSearchParams para no exigir un Suspense en una ruta dinámica.
  useEffect(() => {
    const pedida = new URLSearchParams(window.location.search).get('tab')
    if (pedida && PESTANAS.includes(pedida)) setTab(pedida)
  }, [])

  const handleUpdateContact = async (formData: ContactFormData) => {
    if (!contact) return
    setSaving(true)
    const fullName = [formData.first_name, formData.last_name].filter(Boolean).join(' ')

    // Vía API con service-role: contacts solo tiene política RLS de SELECT, así que un
    // UPDATE directo desde el cliente lo bloqueaba en silencio para roles no-admin
    // (0 filas afectadas, sin error) — el toast decía "actualizado" pero no se guardaba nada.
    const res = await fetch(`/api/${tenant}/evergreen/contacts/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(formData),
    })
    const data = await res.json().catch(() => ({}))

    setSaving(false)

    if (!res.ok) {
      toast.error('Error al actualizar el contacto', { description: data?.error })
      return
    }

    const updatedAt = data?.contact?.updated_at
    const previousValues = {
      first_name: contact.first_name,
      last_name: contact.last_name,
      email: contact.email,
      phone: contact.phone,
      country: contact.country,
      company_name: contact.company_name,
      instagram: contact.instagram,
      notes: contact.notes,
    }
    toast.success('Contacto actualizado', {
      action: updatedAt
        ? {
            label: 'Deshacer',
            onClick: async () => {
              const undoRes = await fetch(`/api/${tenant}/evergreen/contacts/${id}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ...previousValues, expectedUpdatedAt: updatedAt }),
              })
              const undoData = await undoRes.json().catch(() => ({}))
              if (!undoRes.ok) {
                toast.error('No se pudo deshacer', { description: undoData?.error })
                return
              }
              setContact(undoData.contact)
              toast.success('Cambio deshecho')
            },
          }
        : undefined,
    })
    setContact({ ...contact, ...formData, full_name: fullName })
  }

  const cambiarSetter = async (appointmentId: string, value: string) => {
    const setterId = value === '__none__' ? null : value
    const actual = appointments.find((a) => a.id === appointmentId)
    if (!actual || (actual.setter_id ?? null) === setterId) return
    setSetterGuardandoId(appointmentId)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/appointments/reassign-setter`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointmentId, setterId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data?.error) throw new Error(data?.error || 'No se pudo asignar el setter')
      const nuevo = setterId ? (setters.find((s) => s.id === setterId) ?? null) : null
      setAppointments((current) =>
        current.map((a) =>
          a.id === appointmentId
            ? { ...a, setter_id: setterId, setter: nuevo ? { full_name: nuevo.full_name } : null }
            : a
        )
      )
      toast.success(setterId ? 'Setter asignado' : 'Setter quitado')
    } catch (err) {
      toast.error('No se pudo asignar el setter', { description: err instanceof Error ? err.message : undefined })
    } finally {
      setSetterGuardandoId(null)
    }
  }

  const handleGuardarColaborador = async () => {
    if (!colaboradorReason.trim()) {
      toast.error('El motivo es obligatorio')
      return
    }
    setSavingColaborador(true)
    const collaboratorId = colaboradorDraft === '__none__' ? null : colaboradorDraft
    const res = await fetch(`/api/${tenant}/evergreen/colaboradores/attribution`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contactId: id, collaboratorId, reason: colaboradorReason.trim() }),
    })
    const data = await res.json().catch(() => ({}))
    setSavingColaborador(false)

    if (!res.ok) {
      toast.error('No se pudo cambiar la atribución', { description: data?.error })
      return
    }

    toast.success(collaboratorId ? 'Colaborador asignado' : 'Atribución de colaborador retirada', {
      description:
        collaboratorId && data?.comisionesNuevas > 0
          ? `${data.comisionesNuevas} comisión(es) generada(s) de sus ventas ya cobradas.`
          : undefined,
    })
    // Lo que impedirá que cobre (sin %, ficha no activa…) se dice aquí: antes «por pagar» se quedaba a cero sin aviso.
    for (const aviso of (data?.warnings as string[] | undefined) ?? []) toast.warning(aviso, { duration: 15000 })
    setEditingColaborador(false)
    setColaboradorReason('')
    await load()
  }

  const guardarNota = async (texto: string): Promise<boolean> => {
    const supabase = createClient()
    const { error } = await supabase.from('contact_notes').insert({
      contact_id: id,
      author_id: sesion?.userId ?? currentUser?.id ?? null,
      note: texto,
      tenant_id: tenantId,
    })

    if (error) {
      toast.error('Error al añadir la nota', { description: error.message })
      return false
    }

    toast.success('Nota añadida')

    const { data: notesData, error: notesErr } = await supabase
      .from('contact_notes')
      .select('*, author:author_id(full_name)')
      .eq('contact_id', id)
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
    // La nota SÍ se guardó; si falla el refresco no se vacía la lista que ya se veía.
    if (notesErr) {
      toast.error('Nota guardada, pero no se pudo refrescar el historial', { description: notesErr.message })
      return true
    }
    setNotes((notesData as ContactNote[]) ?? [])
    return true
  }

  const handleAddNote = async () => {
    if (!newNote.trim()) return
    setSavingNote(true)
    const ok = await guardarNota(newNote.trim())
    setSavingNote(false)
    if (ok) setNewNote('')
  }

  const guardarIntento = async (intento: { type: string; result: string; notes: string }): Promise<boolean> => {
    try {
      const res = await fetch(`/api/${tenant}/evergreen/contacts/${id}/activities`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...intento, notes: intento.notes || undefined }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data?.activity) throw new Error(data?.error || 'Inténtalo de nuevo')
      setActivities((prev) => [{ ...data.activity, author: 'Tú' }, ...prev])
      if (esIntento(data.activity)) setIntentos((n) => (n === null ? n : n + 1))
      toast.success('Intento registrado')
      return true
    } catch (err) {
      toast.error('No se pudo registrar el intento', { description: err instanceof Error ? err.message : undefined })
      return false
    }
  }

  const startAppointmentEdit = (appointment: AppointmentWithNames) => {
    setEditingAppointmentId(appointment.id)
    setAppointmentDraft({ status: appointment.status, notes: appointment.notes ?? '' })
  }

  const saveAppointmentEdit = async () => {
    if (!editingAppointmentId || !appointmentDraft) return
    const previousAppointment = appointments.find((appointment) => appointment.id === editingAppointmentId)
    setSavingAppointment(true)
    try {
      const [statusRes, notesRes] = await Promise.all([
        fetch(`/api/${tenant}/evergreen/appointments/status`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ appointmentId: editingAppointmentId, status: appointmentDraft.status }),
        }),
        fetch(`/api/${tenant}/evergreen/appointments/update`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            appointmentId: editingAppointmentId,
            patch: { notes: appointmentDraft.notes.trim() },
          }),
        }),
      ])
      const statusData = await statusRes.json().catch(() => ({}))
      const notesData = await notesRes.json().catch(() => ({}))
      if (!statusRes.ok || statusData?.error) throw new Error(statusData?.error || 'No se pudo actualizar el estado')
      if (!notesRes.ok || notesData?.error) throw new Error(notesData?.error || 'No se pudieron guardar las notas')
      setAppointments((current) =>
        current.map((appointment) =>
          appointment.id === editingAppointmentId
            ? {
                ...appointment,
                status: appointmentDraft.status as Appointment['status'],
                notes: appointmentDraft.notes.trim(),
              }
            : appointment
        )
      )
      toast.success('Agenda actualizada', {
        action:
          notesData?.updatedAt && previousAppointment
            ? {
                label: 'Deshacer notas',
                onClick: async () => {
                  const undoRes = await fetch(`/api/${tenant}/evergreen/appointments/update`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      appointmentId: editingAppointmentId,
                      expectedUpdatedAt: notesData.updatedAt,
                      patch: { notes: previousAppointment.notes ?? '' },
                    }),
                  })
                  const undoData = await undoRes.json().catch(() => ({}))
                  if (!undoRes.ok) {
                    toast.error('No se pudieron deshacer las notas', { description: undoData?.error })
                    return
                  }
                  setAppointments((current) =>
                    current.map((appointment) =>
                      appointment.id === editingAppointmentId
                        ? { ...appointment, notes: previousAppointment.notes }
                        : appointment
                    )
                  )
                  toast.success('Notas deshechas')
                },
              }
            : undefined,
      })
      setEditingAppointmentId(null)
      setAppointmentDraft(null)
    } catch (error) {
      toast.error('No se pudo actualizar la agenda', {
        description: error instanceof Error ? error.message : undefined,
      })
    } finally {
      setSavingAppointment(false)
    }
  }

  if (loading) {
    return (
      <div className="p-6 space-y-6">
        <Skeleton className="h-8 w-48 rounded" />
        <Skeleton className="h-32" />
        <Skeleton className="h-64" />
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="p-6">
        <div className="dashboard-card flex flex-col items-center p-12 text-center">
          <AlertCircle className="mb-3 h-10 w-10 text-amber-400" />
          <p className="mb-1 font-medium text-foreground">No se pudo cargar el contacto</p>
          <p className="mb-4 text-sm text-muted-foreground">
            La fuente no respondió. Reintenta sin recargar toda la app.
          </p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            Reintentar
          </Button>
        </div>
      </div>
    )
  }

  if (notFound || !contact) {
    return (
      <div className="p-6">
        <div className="dashboard-card p-12 text-center flex flex-col items-center">
          <UserX className="w-10 h-10 text-muted-foreground mb-3" />
          <p className="text-foreground font-medium mb-1">Contacto no encontrado</p>
          <p className="text-muted-foreground text-sm mb-4">
            Puede que haya sido eliminado o el enlace sea incorrecto.
          </p>
          <Link href={`/${tenant}/crm/contactos`}>
            <Button variant="outline" size="sm">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Volver a contactos
            </Button>
          </Link>
        </div>
      </div>
    )
  }

  // Ventas que son de alumna: las canceladas y las reservas no lo son (mismo criterio que la pantalla Alumnos). Todo lo
  // de la pestaña «Alumno» —journey, pagos— se acota a estas ventas, no a la subcuenta.
  const ventasAlumno = ventasConPlan.filter((v) => v.status !== 'cancelled' && v.payment_plans?.method !== 'reserva')
  const idsAlumno = new Set(ventasAlumno.map((v) => v.id))
  const desgloseAlumno = desgloseVentas.filter((d) => idsAlumno.has(d.venta.id))

  // Cualquier contacto con una venta de alumna tiene pestaña «Alumno»: antes solo aparecía si ya le habían puesto
  // engagement/NPS/promesa a mano, así que una alumna recién comprada no tenía dónde ver su journey ni sus cuotas.
  const isAlumno =
    ventasAlumno.length > 0 ||
    contact.engagement_score != null ||
    contact.nps != null ||
    contact.promise_fulfilled != null ||
    contact.ttfv_date != null

  const estado = estadoRealMeta(estadoReal(contact.lead_status, hecho))
  // Las citas vienen de la más reciente a la más antigua: manda la última que tenga a alguien asignado.
  const setterNombre = appointments.find((a) => a.setter?.full_name)?.setter?.full_name
  const closerNombre = appointments.find((a) => a.closer?.full_name)?.closer?.full_name
  const tel = enlaceLlamada(contact.phone)
  const whatsapp = numeroWhatsapp(contact.phone)

  return (
    <div className="p-6 space-y-6">
      {/* Back + Header */}
      <div>
        <Link href={`/${tenant}/crm/contactos`}>
          <Button variant="ghost" size="sm" className="mb-4 text-muted-foreground hover:text-foreground">
            <ArrowLeft className="w-4 h-4 mr-2" />
            Volver
          </Button>
        </Link>

        <div className="flex items-start justify-between flex-wrap gap-4">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-bold text-foreground">{contact.full_name}</h1>
              <Badge className={`border text-xs ${estado.color}`}>{estado.label}</Badge>
              {contact.lead_score != null && (
                <Badge className="bg-brand-500/20 text-brand-400 border-brand-500/30 border text-xs">
                  Lead score: {contact.lead_score}
                </Badge>
              )}
              {(setterNombre || closerNombre) && (
                <p className="text-sm text-muted-foreground">
                  {setterNombre && (
                    <>
                      Setter <span className="font-medium text-foreground">{setterNombre}</span>
                    </>
                  )}
                  {setterNombre && closerNombre && ' · '}
                  {closerNombre && (
                    <>
                      Closer <span className="font-medium text-foreground">{closerNombre}</span>
                    </>
                  )}
                </p>
              )}
            </div>
            <div className="flex items-center gap-4 mt-2 flex-wrap">
              {contact.email && (
                <span className="flex items-center gap-1.5 text-muted-foreground text-sm">
                  <Mail className="w-3 h-3" />
                  {contact.email}
                </span>
              )}
              {contact.phone && (
                <span className="flex items-center gap-1.5 text-muted-foreground text-sm">
                  <Phone className="w-3 h-3" />
                  {contact.phone}
                </span>
              )}
              {contact.country && (
                <span className="flex items-center gap-1.5 text-muted-foreground text-sm">
                  <Globe className="w-3 h-3" />
                  {contact.country}
                </span>
              )}
              {contact.company_name && (
                <span className="flex items-center gap-1.5 text-muted-foreground text-sm">
                  <Building2 className="w-3 h-3" />
                  {contact.company_name}
                </span>
              )}
              {contact.instagram && (
                <a
                  href={
                    contact.instagram.startsWith('http')
                      ? contact.instagram
                      : `https://instagram.com/${contact.instagram.replace('@', '')}`
                  }
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center gap-1.5 text-pink-400 hover:text-pink-300 text-sm"
                >
                  <AtSign className="w-3 h-3" />
                  {contact.instagram}
                </a>
              )}
              {contact.vsl_watch_pct != null && (
                <span className="flex items-center gap-1.5 text-sm">
                  <PlayCircle className="w-3 h-3 text-brand-400" />
                  <span className={contact.vsl_watch_pct >= 75 ? 'text-emerald-400' : 'text-foreground'}>
                    VSL {Number(contact.vsl_watch_pct)}% visto
                  </span>
                </span>
              )}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {tel && (
                <Button asChild variant="outline" size="sm">
                  <a href={tel}>
                    <Phone className="h-4 w-4" /> Llamar
                  </a>
                </Button>
              )}
              {whatsapp && (
                <Button asChild variant="outline" size="sm">
                  <a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer">
                    <MessageSquare className="h-4 w-4" /> WhatsApp
                  </a>
                </Button>
              )}
              {contact.email && (
                <Button asChild variant="outline" size="sm">
                  <a href={`mailto:${contact.email}`}>
                    <Mail className="h-4 w-4" /> Email
                  </a>
                </Button>
              )}
              {puedeEditar && (
                <Button asChild size="sm">
                  <Link href={`/${tenant}/crm/agendas?nueva=${contact.id}`}>
                    <Calendar className="h-4 w-4" /> Agendar
                  </Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Abre en la actividad con los datos al lado: es donde se trabaja. «Información» conserva todos los campos. */}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="bg-card border border-border">
          <TabsTrigger value="info">Información</TabsTrigger>
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="attribution">
            Atribución
            {attributions.length > 0 && (
              <span className="ml-1.5 text-xs bg-muted px-1.5 rounded-full">{attributions.length}</span>
            )}
          </TabsTrigger>
          {isAlumno && <TabsTrigger value="alumno">Cliente</TabsTrigger>}
          <TabsTrigger value="forms">Formularios</TabsTrigger>
          <TabsTrigger value="notes">
            Notas
            {notes.length > 0 && <span className="ml-1.5 text-xs bg-muted px-1.5 rounded-full">{notes.length}</span>}
          </TabsTrigger>
          <TabsTrigger value="appointments">
            Agendas
            {appointments.length > 0 && (
              <span className="ml-1.5 text-xs bg-muted px-1.5 rounded-full">{appointments.length}</span>
            )}
          </TabsTrigger>
          <TabsTrigger value="sales">
            Ventas
            {sales.length > 0 && <span className="ml-1.5 text-xs bg-muted px-1.5 rounded-full">{sales.length}</span>}
          </TabsTrigger>
        </TabsList>

        {/* Timeline unificada: atribución + agendas + transcripciones + ventas + notas, en orden
            cronológico — una sola historia, sin pestaña por proveedor. */}
        <TabsContent value="timeline" className="mt-4">
          <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <ActividadContacto
              eventos={timeline}
              puedeRegistrar={puedeEditar}
              intentos={intentos}
              onNota={guardarNota}
              onIntento={guardarIntento}
            />
            <ContactSidePanel
              contact={contact}
              atribucion={attributions.find((a) => a.is_primary) ?? attributions[0] ?? null}
              onEditar={puedeEditar ? () => setTab('info') : null}
              onVerRespuestas={() => setTab('info')}
            />
          </div>
        </TabsContent>

        {/* Informacion */}
        <TabsContent value="info" className="mt-4 space-y-4">
          <div className="dashboard-card p-6">
            <h3 className="text-sm font-medium text-muted-foreground mb-4 flex items-center gap-2">
              <Tag className="w-4 h-4" />
              Datos del contacto
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[
                { label: 'Email', value: contact.email },
                { label: 'Teléfono', value: contact.phone },
                { label: 'Instagram', value: contact.instagram },
                { label: 'País', value: contact.country },
                { label: 'Empresa', value: contact.company_name },
                { label: 'Género', value: contact.gender },
                { label: 'Edad', value: contact.age != null ? String(contact.age) : null },
                { label: 'Lead score', value: contact.lead_score != null ? String(contact.lead_score) : null },
                {
                  label: 'GHL Contact ID',
                  value:
                    ((contact as unknown as Record<string, unknown>).ghl_contact_id as string | null | undefined) ??
                    null,
                },
                { label: 'Origen del set (set_source)', value: contact.set_source },
                { label: 'Canal', value: contact.lead_channel },
                { label: 'Fecha opt-in', value: contact.optin_date ? formatDate(contact.optin_date) : null },
                {
                  label: 'Intentos de contacto',
                  value: intentos !== null ? String(intentos) : null,
                },
                { label: 'Motivo descarte', value: contact.discard_reason },
                {
                  label: 'Primera vez visto',
                  value: contact.first_seen_at ? formatDateTime(contact.first_seen_at) : null,
                },
                {
                  label: 'Primer contacto',
                  value: contact.first_contact_at ? formatDateTime(contact.first_contact_at) : null,
                },
                {
                  label: 'Última vez visto',
                  value: contact.last_seen_at ? formatDateTime(contact.last_seen_at) : null,
                },
                { label: 'Creado', value: contact.created_at ? formatDateTime(contact.created_at) : null },
                { label: 'Actualizado', value: contact.updated_at ? formatDateTime(contact.updated_at) : null },
              ].map(({ label, value }) => (
                <div key={label}>
                  <dt className="text-xs text-muted-foreground mb-1">{label}</dt>
                  <dd className="text-sm text-foreground font-medium break-words">{value || '—'}</dd>
                </div>
              ))}
            </div>
            {contact.notes && (
              <div className="mt-4 pt-4 border-t border-border">
                <dt className="text-xs text-muted-foreground mb-1">Notas generales</dt>
                <dd className="text-sm text-foreground whitespace-pre-wrap">{contact.notes}</dd>
              </div>
            )}
          </div>

          {/* Campos personalizados de la subcuenta (§1): edición inline con guardado en lote. */}
          {customDefs.length > 0 && (
            <div className="dashboard-card p-6">
              <h3 className="text-sm font-medium text-muted-foreground mb-4 flex items-center gap-2">
                <ListTree className="w-4 h-4" />
                Campos personalizados
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {customDefs.map((def) => {
                  const current = contact.custom_fields?.[def.id]
                  const draftValue = customDraft[def.id] ?? (current == null ? '' : String(current))
                  return (
                    <div key={def.id}>
                      <dt className="text-xs text-muted-foreground mb-1">{def.label}</dt>
                      {def.field_type === 'boolean' ? (
                        <select
                          value={draftValue === '' ? '' : draftValue === 'true' ? 'true' : 'false'}
                          onChange={(e) => setCustomDraft((prev) => ({ ...prev, [def.id]: e.target.value }))}
                          className="w-full rounded-md bg-muted border border-border px-2 py-1.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-brand-500"
                        >
                          <option value="">—</option>
                          <option value="true">Sí</option>
                          <option value="false">No</option>
                        </select>
                      ) : (
                        <Input
                          type={def.field_type === 'number' ? 'number' : def.field_type === 'date' ? 'date' : 'text'}
                          value={draftValue}
                          onChange={(e) => setCustomDraft((prev) => ({ ...prev, [def.id]: e.target.value }))}
                          className="bg-muted border-border h-8 text-sm"
                        />
                      )}
                    </div>
                  )
                })}
              </div>
              <div className={puedeEditar ? 'mt-4 flex justify-end' : 'hidden'}>
                <Button
                  size="sm"
                  disabled={customSaving || Object.keys(customDraft).length === 0}
                  onClick={async () => {
                    if (!contact) return
                    setCustomSaving(true)
                    const payload: Record<string, string | number | boolean | null> = {}
                    for (const [fieldId, value] of Object.entries(customDraft)) {
                      const def = customDefs.find((d) => d.id === fieldId)
                      if (!def) continue
                      if (value === '') {
                        payload[fieldId] = null
                        continue
                      }
                      payload[fieldId] =
                        def.field_type === 'number'
                          ? Number(value)
                          : def.field_type === 'boolean'
                            ? value === 'true'
                            : value
                    }
                    const res = await fetch(`/api/${tenant}/evergreen/contacts/${id}`, {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ custom_fields: payload }),
                    })
                    const d = await res.json().catch(() => ({}))
                    setCustomSaving(false)
                    if (!res.ok) {
                      toast.error('No se pudieron guardar los campos', { description: d?.error })
                      return
                    }
                    toast.success('Campos personalizados guardados')
                    setCustomDraft({})
                    setContact({ ...contact, custom_fields: d?.contact?.custom_fields ?? contact.custom_fields })
                  }}
                >
                  {customSaving ? 'Guardando…' : 'Guardar campos'}
                </Button>
              </div>
            </div>
          )}

          {(() => {
            const q = (contact as unknown as { qualification?: Qualification | null }).qualification
            const respuestas: QualificationAnswer[] = Array.isArray(q?.respuestas) ? q!.respuestas! : []
            if (respuestas.length === 0) return null
            const updatedAt = (contact as unknown as { qualification_updated_at?: string | null })
              .qualification_updated_at
            return (
              <div className="dashboard-card p-6">
                <h3 className="text-sm font-medium text-muted-foreground mb-4 flex items-center gap-2">
                  <MessageSquare className="w-4 h-4" />
                  Formulario / Cualificación
                  {updatedAt && (
                    <span className="text-xs text-muted-foreground font-normal">· {formatDate(updatedAt)}</span>
                  )}
                </h3>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {respuestas.map((r, i) => (
                    <div key={i}>
                      <dt className="text-xs text-muted-foreground mb-1">{r.q}</dt>
                      <dd className="text-sm text-foreground whitespace-pre-wrap">{r.a || '—'}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )
          })()}

          {puedeEditar && (
            <div className="dashboard-card p-6">
              <h3 className="text-sm font-medium text-muted-foreground mb-4">Editar contacto</h3>
              <ContactForm
                defaultValues={{
                  first_name: contact.first_name ?? '',
                  last_name: contact.last_name ?? '',
                  email: contact.email ?? '',
                  phone: contact.phone ?? '',
                  country: contact.country ?? '',
                  company_name: contact.company_name ?? '',
                  instagram: contact.instagram ?? '',
                  notes: contact.notes ?? '',
                }}
                onSubmit={handleUpdateContact}
                submitLabel="Actualizar Contacto"
                loading={saving}
              />
            </div>
          )}
        </TabsContent>

        {/* Atribucion */}
        <TabsContent value="attribution" className="mt-4">
          {(() => {
            const atribucionPrincipal = attributions.find((a) => a.is_primary) ?? attributions[0] ?? null
            const collaboratorId = atribucionPrincipal?.collaborator_id ?? null
            const colaboradorActual = colaboradores.find((c) => c.id === collaboratorId) ?? null
            return (
              <div className="dashboard-card p-6 mb-4">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-medium text-muted-foreground">Colaboradora</h3>
                  {puedeGestionarAtribucion && !editingColaborador && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setColaboradorDraft(collaboratorId ?? '__none__')
                        setColaboradorReason('')
                        setEditingColaborador(true)
                      }}
                    >
                      <Pencil className="w-3.5 h-3.5 mr-1.5" />
                      {collaboratorId ? 'Cambiar' : 'Asignar'}
                    </Button>
                  )}
                </div>

                {!editingColaborador ? (
                  <p className="text-sm text-foreground font-medium">
                    {colaboradorActual
                      ? `${colaboradorActual.name} (${colaboradorActual.code})`
                      : 'Directo / Sin colaborador'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    <Select value={colaboradorDraft} onValueChange={setColaboradorDraft}>
                      <SelectTrigger>
                        <SelectValue placeholder="Selecciona un colaborador" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Directo / Sin colaborador</SelectItem>
                        {colaboradores.map((c) => (
                          <SelectItem key={c.id} value={c.id}>
                            {c.name} ({c.code})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      placeholder="Motivo del cambio (obligatorio)"
                      value={colaboradorReason}
                      onChange={(e) => setColaboradorReason(e.target.value)}
                    />
                    <div className="flex gap-2">
                      <Button size="sm" onClick={handleGuardarColaborador} disabled={savingColaborador}>
                        {savingColaborador ? 'Guardando…' : 'Guardar'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setEditingColaborador(false)}
                        disabled={savingColaborador}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            )
          })()}

          {/* Setter: vive en la agenda (appointments.setter_id), así que se asigna agenda a agenda con la misma
              ruta y validación de subcuenta que el detalle de la agenda. */}
          <div className="dashboard-card p-6 mb-4">
            <h3 className="text-sm font-medium text-muted-foreground mb-2">Setter</h3>
            {appointments.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Este contacto aún no tiene agendas. El setter se asigna a la agenda: en cuanto exista una, podrás
                elegirlo aquí.
              </p>
            ) : (
              <ul className="divide-y divide-border">
                {appointments.map((appt) => (
                  <li
                    key={appt.id}
                    className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm text-foreground">{formatDateTime(appt.appointment_datetime)}</p>
                      <p className="text-xs text-muted-foreground">Closer: {appt.closer?.full_name || '—'}</p>
                    </div>
                    {puedeAsignarSetter ? (
                      <Select
                        value={appt.setter_id ?? '__none__'}
                        onValueChange={(v) => void cambiarSetter(appt.id, v)}
                        disabled={setterGuardandoId === appt.id}
                      >
                        <SelectTrigger className="w-full sm:w-64" aria-label="Setter de esta agenda">
                          <SelectValue placeholder="Sin setter" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">Sin setter</SelectItem>
                          {setters.map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.full_name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-sm text-foreground">{appt.setter?.full_name || 'Sin setter'}</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {attributions.length === 0 ? (
            <div className="dashboard-card p-8 text-center">
              <p className="text-muted-foreground text-sm">
                Sin datos de atribución. Se añadirán automáticamente cuando llegue una agenda desde GHL.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {attributions.map((attr) => (
                <div key={attr.id} className="dashboard-card p-6">
                  {attr.is_primary && (
                    <div className="flex items-center gap-2 mb-4">
                      <Badge className="bg-brand-500/20 text-brand-400 border-brand-500/30 border text-xs">
                        Atribución principal
                      </Badge>
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {[
                      { label: 'Fuente (source)', value: attr.source },
                      { label: 'Primer contacto', value: attr.first_touch_at ? formatDate(attr.first_touch_at) : null },
                      { label: 'Último contacto', value: attr.last_touch_at ? formatDate(attr.last_touch_at) : null },
                      { label: 'Funnel', value: attr.funnel },
                      { label: 'Landing URL', value: attr.landing_url },
                      { label: '🟢 First UTM Source', value: attr.first_utm_source },
                      { label: '🟢 First UTM Campaign', value: attr.first_utm_campaign },
                      { label: '🟢 First UTM Medium', value: attr.first_utm_medium },
                      { label: '🟢 First UTM Content', value: attr.first_utm_content },
                      { label: '🟢 First UTM Term', value: attr.first_utm_term },
                      { label: '🔵 Last UTM Source', value: attr.last_utm_source },
                      { label: '🔵 Last UTM Campaign', value: attr.last_utm_campaign },
                      { label: '🔵 Last UTM Medium', value: attr.last_utm_medium },
                      { label: '🔵 Last UTM Content', value: attr.last_utm_content },
                      { label: '🔵 Last UTM Term', value: attr.last_utm_term },
                    ].map(({ label, value }) => (
                      <div key={label}>
                        <dt className="text-xs text-muted-foreground mb-1">{label}</dt>
                        <dd className="text-sm text-foreground font-medium truncate">{value || '—'}</dd>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="forms" className="mt-4">
          <ContactFormResponses contactId={contact.id} />
        </TabsContent>

        {/* Alumno */}
        {isAlumno && (
          <TabsContent value="alumno" className="mt-4 space-y-4">
            {/* Journey, pagos y feedback de ESTA alumna: cada bloque se pide por sus ventas o por su contacto. */}
            <BloqueJourney tenant={tenant} ventas={ventasAlumno} />
            <BloquePagos lineas={desgloseAlumno} onVerCuotas={() => setTab('sales')} />
            <BloqueFeedback tenant={tenant} contactId={contact.id} onVerFormularios={() => setTab('forms')} />
            {(contact.engagement_score ||
              contact.nps != null ||
              contact.nps_date ||
              contact.promise_fulfilled ||
              contact.ttfv_date) && (
              <div className="dashboard-card p-6">
                <h3 className="text-sm font-medium text-muted-foreground mb-4 flex items-center gap-2">
                  <GraduationCap className="w-4 h-4" />
                  Seguimiento de cliente
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div>
                    <dt className="text-xs text-muted-foreground mb-1">Implicación</dt>
                    <dd>
                      {contact.engagement_score ? (
                        <Badge className={`border text-xs ${ENGAGEMENT_COLORS[contact.engagement_score] ?? ''}`}>
                          {contact.engagement_score}
                        </Badge>
                      ) : (
                        <span className="text-sm text-foreground">—</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground mb-1">NPS</dt>
                    <dd className="text-sm text-foreground font-medium">{contact.nps ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground mb-1">Fecha NPS</dt>
                    <dd className="text-sm text-foreground font-medium">
                      {contact.nps_date ? formatDate(contact.nps_date) : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground mb-1">Promesa cumplida</dt>
                    <dd className="text-sm text-foreground font-medium">{contact.promise_fulfilled ?? '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground mb-1">Primer resultado</dt>
                    <dd className="text-sm text-foreground font-medium">
                      {contact.ttfv_date ? formatDate(contact.ttfv_date) : '—'}
                    </dd>
                  </div>
                </div>
              </div>
            )}
          </TabsContent>
        )}

        {/* Notas */}
        <TabsContent value="notes" className="mt-4 space-y-4">
          <div className="dashboard-card p-6">
            <h3 className="text-sm font-medium text-muted-foreground mb-3 flex items-center gap-2">
              <MessageSquare className="w-4 h-4" />
              Añadir nota
            </h3>
            <div className="flex gap-2">
              <textarea
                value={newNote}
                onChange={(e) => setNewNote(e.target.value)}
                rows={2}
                placeholder="Escribe una nota sobre este contacto..."
                className="flex-1 bg-muted border border-border rounded-lg p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-brand-500 focus:border-brand-500 resize-none"
              />
              <Button onClick={handleAddNote} disabled={savingNote || !newNote.trim()} className="self-end">
                <Send className="w-4 h-4 mr-2" />
                {savingNote ? 'Guardando...' : 'Añadir'}
              </Button>
            </div>
          </div>

          {notes.length === 0 ? (
            <div className="dashboard-card p-8 text-center">
              <p className="text-muted-foreground text-sm">Sin notas todavía.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {notes.map((n) => (
                <div key={n.id} className="dashboard-card p-4">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-sm font-medium text-foreground">{n.author?.full_name || 'Usuario'}</span>
                    <span className="text-xs text-muted-foreground">{formatDateTime(n.created_at)}</span>
                  </div>
                  <p className="text-sm text-foreground whitespace-pre-wrap">{n.note}</p>
                </div>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Agendas */}
        <TabsContent value="appointments" className="mt-4">
          <div className="dashboard-card overflow-hidden">
            {appointments.length === 0 ? (
              <div className="flex flex-col items-center py-12 text-center">
                <Calendar className="w-10 h-10 text-muted-foreground mb-3" />
                <p className="text-muted-foreground">No hay agendas para este contacto</p>
              </div>
            ) : (
              <Table lista>
                <TableHeader>
                  <TableRow className="border-border">
                    <TableHead className="text-muted-foreground">Fecha/Hora</TableHead>
                    <TableHead className="text-muted-foreground">Estado</TableHead>
                    <TableHead className="text-muted-foreground">Setter</TableHead>
                    <TableHead className="text-muted-foreground">Closer</TableHead>
                    <TableHead className="text-muted-foreground">Calendario</TableHead>
                    <TableHead className="text-muted-foreground">Fuente</TableHead>
                    <TableHead className="text-muted-foreground">Llamada</TableHead>
                    <TableHead className="text-muted-foreground">Acciones</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {appointments.map((appt) => {
                    const rec = (appt as { recording_url?: string | null }).recording_url
                    const tr = (appt as { transcript_drive_url?: string | null }).transcript_drive_url
                    return (
                      <Fragment key={appt.id}>
                        <TableRow className="border-border">
                          <TableCell className="text-foreground">{formatDateTime(appt.appointment_datetime)}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <Badge className={`border text-xs ${APPOINTMENT_STATUS_COLORS[appt.status] ?? ''}`}>
                                {APPOINTMENT_STATUS_LABELS[appt.status] ?? appt.status}
                              </Badge>
                              {isNoShow(appt.rescheduled_from_status) && (
                                <Badge className="border text-xs bg-red-500/10 text-red-400 border-red-500/30">
                                  Reagendar / No se presentó
                                </Badge>
                              )}
                              {appt.rescheduled_from_status === 'show' && (
                                <Badge className="border text-xs bg-emerald-500/10 text-emerald-400 border-emerald-500/30">
                                  Reagenda / Show
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {puedeAsignarSetter ? (
                              <Select
                                value={appt.setter_id ?? '__none__'}
                                onValueChange={(v) => void cambiarSetter(appt.id, v)}
                                disabled={setterGuardandoId === appt.id}
                              >
                                <SelectTrigger className="h-8 w-[160px] text-sm" aria-label="Setter de la agenda">
                                  <SelectValue placeholder="Sin setter" />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__none__">Sin setter</SelectItem>
                                  {setters.map((u) => (
                                    <SelectItem key={u.id} value={u.id}>
                                      {u.full_name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              appt.setter?.full_name || '—'
                            )}
                          </TableCell>
                          <TableCell className="text-muted-foreground">{appt.closer?.full_name || '—'}</TableCell>
                          <TableCell className="text-muted-foreground">{appt.calendar_name || '—'}</TableCell>
                          <TableCell className="text-muted-foreground">{appt.source || '—'}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-3">
                              {rec && (
                                <a
                                  href={rec}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-brand-400 hover:text-brand-300 text-xs"
                                >
                                  Grabación
                                </a>
                              )}
                              {tr && (
                                <a
                                  href={tr}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-sky-400 hover:text-sky-300 text-xs"
                                >
                                  Transcripción
                                </a>
                              )}
                              {!rec && !tr && <span className="text-muted-foreground text-xs">—</span>}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-8 text-xs"
                              onClick={() => startAppointmentEdit(appt)}
                              aria-label={`Editar agenda de ${contact.full_name}`}
                            >
                              <Pencil className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                              Editar
                            </Button>
                          </TableCell>
                        </TableRow>
                        {editingAppointmentId === appt.id && appointmentDraft && (
                          <TableRow className="border-border bg-muted/30">
                            <TableCell colSpan={8}>
                              <div className="grid gap-3 md:grid-cols-[180px_1fr_auto] md:items-end">
                                <label className="space-y-1.5">
                                  <span className="text-xs font-medium text-muted-foreground">Estado</span>
                                  <Select
                                    value={appointmentDraft.status}
                                    onValueChange={(status) =>
                                      setAppointmentDraft((draft) => (draft ? { ...draft, status } : draft))
                                    }
                                  >
                                    <SelectTrigger className="h-9 bg-background" aria-label="Estado de la agenda">
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                      {Object.entries(APPOINTMENT_STATUS_LABELS).map(([status, label]) => (
                                        <SelectItem key={status} value={status}>
                                          {label}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </label>
                                <label className="space-y-1.5">
                                  <span className="text-xs font-medium text-muted-foreground">Notas de la llamada</span>
                                  <textarea
                                    value={appointmentDraft.notes}
                                    onChange={(event) =>
                                      setAppointmentDraft((draft) =>
                                        draft ? { ...draft, notes: event.target.value } : draft
                                      )
                                    }
                                    rows={2}
                                    className="w-full resize-y rounded-lg border border-border bg-background p-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                                    aria-label="Notas de la llamada"
                                  />
                                </label>
                                <div className="flex gap-2">
                                  <Button
                                    type="button"
                                    size="sm"
                                    onClick={saveAppointmentEdit}
                                    disabled={savingAppointment}
                                  >
                                    {savingAppointment ? 'Guardando…' : 'Guardar'}
                                  </Button>
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setEditingAppointmentId(null)
                                      setAppointmentDraft(null)
                                    }}
                                    disabled={savingAppointment}
                                  >
                                    Cancelar
                                  </Button>
                                </div>
                              </div>
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </div>
        </TabsContent>

        {/* Ventas */}
        <TabsContent value="sales" className="mt-4 space-y-4">
          {/* PLAN DE COBRO POR VENTA (petición del propietario, 22-sep): cobrado vs por cobrar
              con fechas, cuota a cuota (verde cobrada / por recolectar / rojo impago hasta que
              se soluciona) + comisiones generadas con su mes de liquidación. */}
          {desgloseVentas.map(({ venta, plan, comisiones }) => (
            <div key={venta.id} className="dashboard-card p-4">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div>
                  <p className="text-sm font-medium text-foreground">Venta · {formatDate(venta.sale_date)}</p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Importe: {formatCurrency(venta.gross_amount)} · Estado: {ESTADO_VENTA[venta.status] ?? venta.status}
                  </p>
                </div>
                <div className="flex gap-4 text-right">
                  <div>
                    <p className="text-3xs text-muted-foreground uppercase">Cobrado</p>
                    <p className="text-sm font-semibold text-emerald-400">{formatCurrency(plan.cobrado)}</p>
                  </div>
                  <div>
                    <p className="text-3xs text-muted-foreground uppercase">Por recolectar</p>
                    <p className="text-sm font-semibold text-foreground">{formatCurrency(plan.porCobrar)}</p>
                    {plan.proximoVencimiento && (
                      <p className="text-3xs text-muted-foreground">vence {formatDate(plan.proximoVencimiento)}</p>
                    )}
                  </div>
                  <div>
                    <p className="text-3xs text-muted-foreground uppercase">Impago</p>
                    <p
                      className={`text-sm font-semibold ${plan.impagado > 0 ? 'text-red-400' : 'text-muted-foreground'}`}
                    >
                      {formatCurrency(plan.impagado)}
                    </p>
                  </div>
                </div>
              </div>
              <div className="mt-3 overflow-x-auto">
                <Table lista>
                  <TableHeader>
                    <TableRow className="border-border">
                      <TableHead className="text-muted-foreground">Cuota</TableHead>
                      <TableHead className="text-muted-foreground">Vencimiento</TableHead>
                      <TableHead className="text-muted-foreground">Importe</TableHead>
                      <TableHead className="text-muted-foreground">Estado</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {plan.cuotas.map((q) => (
                      <TableRow key={q.numero} className="border-border">
                        <TableCell className="text-foreground">#{q.numero}</TableCell>
                        <TableCell className="text-muted-foreground text-sm">
                          {q.vencimiento ? formatDate(q.vencimiento) : '—'}
                        </TableCell>
                        <TableCell className="text-foreground">{formatCurrency(q.bruto)}</TableCell>
                        <TableCell>
                          <span
                            className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full ${
                              q.estado === 'collected'
                                ? 'bg-emerald-500/20 text-emerald-400'
                                : q.estado === 'overdue'
                                  ? 'bg-red-500/20 text-red-400'
                                  : 'bg-zinc-500/20 text-muted-foreground'
                            }`}
                          >
                            {q.estado === 'collected'
                              ? 'Cobrada'
                              : q.estado === 'overdue'
                                ? 'Impago'
                                : 'Por recolectar'}
                          </span>
                          {q.morosa && <span className="ml-1 text-3xs text-red-400">(marcada morosa)</span>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {plan.fuente === 'prevision' && plan.cuotas.length > 0 && (
                <p className="text-3xs text-muted-foreground mt-2">
                  Previsión según plan de pago y cobros registrados (sin calendario de cuotas materializado).
                </p>
              )}
              {comisiones.length > 0 && (
                <div className="mt-3 pt-3 border-t border-border">
                  <p className="text-xs font-medium text-foreground mb-2">Comisiones de esta venta</p>
                  <Table lista>
                    <TableHeader>
                      <TableRow className="border-border">
                        <TableHead className="text-muted-foreground">Rol</TableHead>
                        <TableHead className="text-muted-foreground">Base (neta)</TableHead>
                        <TableHead className="text-muted-foreground">%</TableHead>
                        <TableHead className="text-muted-foreground">Importe</TableHead>
                        <TableHead className="text-muted-foreground">Estado</TableHead>
                        <TableHead className="text-muted-foreground">Liquidación</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {comisiones.map((com) => (
                        <TableRow key={com.id} className="border-border">
                          <TableCell>
                            <Badge variant="secondary">
                              {ROL_COMISION[com.participant_type] ?? com.participant_type}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-muted-foreground">{formatCurrency(com.base_amount)}</TableCell>
                          <TableCell className="text-muted-foreground">{com.percent}%</TableCell>
                          <TableCell
                            className={`font-medium ${com.direction === 'negative' ? 'text-red-400' : 'text-emerald-400'}`}
                          >
                            {com.direction === 'negative' ? '-' : ''}
                            {formatCurrency(com.commission_amount)}
                          </TableCell>
                          <TableCell>
                            <span
                              className={`text-xs px-2 py-0.5 rounded-full ${
                                com.status === 'liquidated'
                                  ? 'bg-emerald-500/20 text-emerald-400'
                                  : com.status === 'approved'
                                    ? 'bg-blue-500/20 text-blue-400'
                                    : com.status === 'cancelled'
                                      ? 'bg-zinc-500/20 text-muted-foreground'
                                      : 'bg-amber-500/20 text-amber-400'
                              }`}
                            >
                              {com.status === 'liquidated'
                                ? 'Liquidada (pagada)'
                                : com.status === 'approved'
                                  ? 'Aprobada'
                                  : com.status === 'cancelled'
                                    ? 'Anulada'
                                    : 'Pendiente'}
                            </span>
                          </TableCell>
                          <TableCell className="text-muted-foreground text-xs">
                            {com.liquidation_month
                              ? new Date(com.liquidation_month + 'T00:00:00Z').toLocaleDateString('es-ES', {
                                  month: 'long',
                                  year: 'numeric',
                                  timeZone: 'UTC',
                                })
                              : '—'}
                            <span className="block text-3xs">generada {formatDate(com.created_at)}</span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </div>
          ))}
          <div className="dashboard-card overflow-hidden">
            {sales.length === 0 ? (
              <div className="flex flex-col items-center py-12 text-center">
                <ShoppingCart className="w-10 h-10 text-muted-foreground mb-3" />
                <p className="text-muted-foreground">No hay ventas para este contacto</p>
              </div>
            ) : (
              <Table lista>
                <TableHeader>
                  <TableRow className="border-border">
                    <TableHead className="text-muted-foreground">Fecha</TableHead>
                    <TableHead className="text-muted-foreground">Importe</TableHead>
                    <TableHead className="text-muted-foreground">Estado</TableHead>
                    <TableHead className="text-muted-foreground">Notas</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sales.map((sale) => (
                    <TableRow
                      key={sale.id}
                      className="border-border hover:bg-muted/50 cursor-pointer"
                      onClick={() => router.push(`/${tenant}/ventas/registro/${sale.id}`)}
                    >
                      <TableCell className="text-foreground">{formatDate(sale.sale_date)}</TableCell>
                      <TableCell className="text-foreground font-medium">{formatCurrency(sale.gross_amount)}</TableCell>
                      <TableCell>
                        <Badge className={`border text-xs ${SALE_STATUS_COLORS[sale.status] ?? ''}`}>
                          {ESTADO_VENTA[sale.status] ?? sale.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-muted-foreground text-sm">{sale.notes || '—'}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// Pestaña «Alumno»: journey, pagos y feedback de ESTA ficha. Cada bloque se pide por sus
// ventas o por su contacto (nunca por la subcuenta suelta): lo que se pinta es suyo.
// ─────────────────────────────────────────────────────────────────────────────

type VentaAlumna = { id: string; sale_date: string; gross_amount: number }

/** Paso del journey de cada venta de la alumna (misma ruta y misma semilla que la pantalla Alumnos). */
function BloqueJourney({ tenant, ventas }: { tenant: string; ventas: VentaAlumna[] }) {
  const [pasos, setPasos] = useState<Map<string, PasoJourney> | null>(null)
  const [progreso, setProgreso] = useState<Map<string, { stepId: string; movedAt: string }> | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const ctl = new AbortController()
    fetch(`/api/${tenant}/evergreen/students/journey`, { signal: ctl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error('No se pudo leer el journey')
        return (await r.json()) as {
          steps?: PasoJourney[]
          progress?: { sale_id: string; step_id: string | null; moved_at: string }[]
        }
      })
      .then((j) => {
        setPasos(new Map((j.steps ?? []).map((p) => [p.id, p])))
        setProgreso(
          new Map(
            (j.progress ?? [])
              .filter((g): g is { sale_id: string; step_id: string; moved_at: string } => !!g.step_id)
              .map((g) => [g.sale_id, { stepId: g.step_id, movedAt: g.moved_at }])
          )
        )
      })
      .catch((e: Error) => e.name !== 'AbortError' && setError(true))
    return () => ctl.abort()
  }, [tenant])

  return (
    <div className="dashboard-card p-6">
      <h3 className="text-sm font-medium text-muted-foreground mb-1 flex items-center gap-2">
        <ListTree className="w-4 h-4" /> Journey
      </h3>
      <p className="text-3xs text-muted-foreground mb-4">
        Los pasos los mueve el equipo desde Clientes. «Impagos» entra solo: cuando una cuota de su venta queda vencida y
        marcada en mora en Finanzas → Morosidad.
      </p>
      {error ? (
        <p className="text-sm text-muted-foreground">No se pudo leer el journey de esta alumna.</p>
      ) : !pasos || !progreso ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : ventas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Esta ficha no tiene ventas de alumna.</p>
      ) : (
        <ul className="space-y-2">
          {ventas.map((v) => {
            const g = progreso.get(v.id)
            const paso = g ? pasos.get(g.stepId) : null
            const enImpagos = paso?.slug === 'impagos'
            return (
              <li key={v.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-muted-foreground">
                  Venta {formatDate(v.sale_date)} · {formatCurrency(v.gross_amount)}
                </span>
                {paso ? (
                  <Badge
                    className={`border text-xs ${
                      enImpagos
                        ? 'bg-red-500/20 text-red-400 border-red-500/30'
                        : 'bg-muted text-foreground border-border'
                    }`}
                  >
                    {paso.category} · {paso.name}
                  </Badge>
                ) : (
                  <Badge className="border border-border text-xs text-muted-foreground">Sin paso</Badge>
                )}
                {g && <span className="text-3xs text-muted-foreground">desde {formatDate(g.movedAt)}</span>}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

/** Cobrado / por cobrar / impago de cada venta de la alumna, calculado con el mismo calendario que la ficha de venta. */
function BloquePagos({
  lineas,
  onVerCuotas,
}: {
  lineas: { venta: VentaAlumna; plan: PlanCuotas }[]
  onVerCuotas: () => void
}) {
  const morosas = lineas.reduce((n, { plan }) => n + plan.cuotas.filter((q) => q.morosa).length, 0)

  return (
    <div className="dashboard-card p-6">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <CreditCard className="w-4 h-4" /> Pagos
        </h3>
        {lineas.length > 0 && (
          <Button variant="outline" size="sm" onClick={onVerCuotas}>
            Ver cuotas
          </Button>
        )}
      </div>
      {lineas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Esta ficha no tiene ventas de alumna.</p>
      ) : (
        <div className="space-y-3">
          {lineas.map(({ venta, plan }) => (
            <div key={venta.id} className="rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-foreground">
                  Venta {formatDate(venta.sale_date)} · {formatCurrency(venta.gross_amount)}
                </p>
                <p className="text-3xs text-muted-foreground">
                  {plan.fuente === 'real' ? 'Calendario de cuotas' : 'Previsión según plan y cobros'}
                </p>
              </div>
              <dl className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm">
                <div>
                  <dt className="text-3xs text-muted-foreground uppercase">Cobrado</dt>
                  <dd className="text-emerald-400">{formatCurrency(plan.cobrado)}</dd>
                </div>
                <div>
                  <dt className="text-3xs text-muted-foreground uppercase">Por cobrar</dt>
                  <dd className="text-foreground">{formatCurrency(plan.porCobrar)}</dd>
                  {plan.proximoVencimiento && (
                    <p className="text-3xs text-muted-foreground">vence {formatDate(plan.proximoVencimiento)}</p>
                  )}
                </div>
                <div>
                  <dt className="text-3xs text-muted-foreground uppercase">Impago</dt>
                  <dd className={plan.impagado > 0 ? 'text-red-400' : 'text-muted-foreground'}>
                    {formatCurrency(plan.impagado)}
                  </dd>
                </div>
              </dl>
            </div>
          ))}
          {morosas > 0 && (
            <p className="text-xs text-red-400">
              {morosas === 1 ? '1 cuota marcada en mora' : `${morosas} cuotas marcadas en mora`}: con una cuota vencida
              y en mora su journey pasa solo a «Impagos»; cobrarla no la devuelve automáticamente al paso anterior.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** Respuestas de feedback emparejadas con este contacto, en corto. El detalle está en la pestaña Formularios. */
function BloqueFeedback({
  tenant,
  contactId,
  onVerFormularios,
}: {
  tenant: string
  contactId: string
  onVerFormularios: () => void
}) {
  const [respuestas, setRespuestas] = useState<
    { id: string; form: string; created_at: string; rating: number | null; nps: number | null }[] | null
  >(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    const ctl = new AbortController()
    fetch(`/api/${tenant}/evergreen/contacts/${contactId}/form-responses`, { signal: ctl.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error('No se pudieron cargar las respuestas')
        return (await r.json()) as {
          responses?: { id: string; form: string; created_at: string; rating: number | null; nps: number | null }[]
        }
      })
      .then((j) => setRespuestas(j.responses ?? []))
      .catch((e: Error) => e.name !== 'AbortError' && setError(true))
    return () => ctl.abort()
  }, [tenant, contactId])

  return (
    <div className="dashboard-card p-6">
      <div className="flex items-start justify-between gap-3 flex-wrap mb-4">
        <h3 className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <MessageSquare className="w-4 h-4" /> Feedback
        </h3>
        {respuestas && respuestas.length > 0 && (
          <Button variant="outline" size="sm" onClick={onVerFormularios}>
            Ver respuestas
          </Button>
        )}
      </div>
      {error ? (
        <p className="text-sm text-muted-foreground">No se pudieron cargar las respuestas de esta alumna.</p>
      ) : !respuestas ? (
        <p className="text-sm text-muted-foreground">Cargando…</p>
      ) : respuestas.length === 0 ? (
        <p className="text-sm text-muted-foreground">Todavía no ha contestado ningún formulario.</p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            {respuestas.length === 1 ? '1 respuesta' : `${respuestas.length} respuestas`} emparejadas con su ficha.
          </p>
          {respuestas.slice(0, 3).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="text-foreground">{r.form}</span>
              <span className="text-muted-foreground">{formatDateTime(r.created_at)}</span>
              {r.rating !== null && <span className="tabular-nums">{r.rating}/5</span>}
              {r.nps !== null && <span className="tabular-nums">NPS {r.nps}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
