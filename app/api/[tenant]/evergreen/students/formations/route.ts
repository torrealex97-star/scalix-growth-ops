import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { validarFormacion } from '@/lib/students/formaciones'
import {
  CAMPOS_FORMACION,
  primero,
  mapearFormacion,
  servicioFormaciones,
  type FormacionCruda,
} from '@/lib/students/formaciones-servidor'

export const runtime = 'nodejs'

// P1 — Ficha del alumno y su formación. El alumno es una venta (`sales`) con su contacto: no se
// duplica identidad ni se inventan ventas. Solo admin/dirección/manager/CSM (o «también CSM»).

type VentaFila = {
  id: string
  sale_date: string
  status: string
  contacts?:
    | { id: string; full_name: string | null; email: string | null }
    | { id: string; full_name: string | null; email: string | null }[]
    | null
  products?: { name: string | null } | { name: string | null }[] | null
  payment_plans?: { method: string | null } | { method: string | null }[] | null
}

type PasoFila = {
  id: string
  journey: string
  category: string | null
  slug: string
  name: string
  position: number
  is_terminal: boolean
}

type ProgresoFila = { sale_id: string; step_id: string | null }

export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const [formacionesRes, ventasRes, pasosRes, progresoRes] = await Promise.all([
      fetchAllRows<FormacionCruda>(() =>
        sb
          .from('student_formations')
          .select(CAMPOS_FORMACION)
          .eq('tenant_id', t.tenantId)
          .eq('sales.tenant_id', t.tenantId)
          .eq('sales.contacts.tenant_id', t.tenantId)
          .eq('sales.products.tenant_id', t.tenantId)
          .order('start_date', { ascending: false, nullsFirst: false })
          .order('id', { ascending: true })
      ),
      fetchAllRows<VentaFila>(() =>
        sb
          .from('sales')
          .select(
            'id, sale_date, status, contacts!inner(id, full_name, email), products!inner(name), payment_plans!inner(method)'
          )
          .eq('tenant_id', t.tenantId)
          .eq('contacts.tenant_id', t.tenantId)
          .eq('products.tenant_id', t.tenantId)
          .eq('payment_plans.tenant_id', t.tenantId)
          .neq('status', 'cancelled')
          .order('sale_date', { ascending: false })
          .order('id', { ascending: true })
      ),
      fetchAllRows<PasoFila>(() =>
        sb
          .from('student_journey_steps')
          .select('id, journey, category, slug, name, position, is_terminal')
          .eq('tenant_id', t.tenantId)
          .order('position', { ascending: true })
          .order('id', { ascending: true })
      ),
      fetchAllRows<ProgresoFila>(() =>
        sb
          .from('student_journey_progress')
          .select('sale_id, step_id')
          .eq('tenant_id', t.tenantId)
          .order('sale_id', { ascending: true })
          .order('step_id', { ascending: true })
      ),
    ])
    const errorLectura = formacionesRes.error ?? ventasRes.error ?? pasosRes.error ?? progresoRes.error ?? null
    if (errorLectura) {
      return NextResponse.json({ error: `No se pudieron cargar las formaciones: ${errorLectura}` }, { status: 500 })
    }

    const alumnos = (ventasRes.rows as unknown as VentaFila[])
      .filter((v) => primero(v.payment_plans)?.method !== 'reserva')
      .map((v) => {
        const contacto = primero(v.contacts)
        return {
          sale_id: v.id,
          fecha_venta: v.sale_date,
          estado: v.status,
          contacto_id: contacto?.id ?? null,
          nombre: contacto?.full_name?.trim() || 'Alumno sin nombre',
          email: contacto?.email ?? null,
          producto: primero(v.products)?.name ?? null,
        }
      })
    const truncado = formacionesRes.truncated || ventasRes.truncated || pasosRes.truncated || progresoRes.truncated

    return NextResponse.json({
      ok: true,
      formaciones: (formacionesRes.rows as unknown as FormacionCruda[]).map(mapearFormacion),
      alumnos,
      pasos: pasosRes.rows,
      progreso: progresoRes.rows,
      muestra_completa: !truncado,
      ventas_truncadas: ventasRes.truncated,
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const body = await req.json().catch(() => null)
    const validado = validarFormacion(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const data = validado.data

    const { data: venta, error: ventaError } = await sb
      .from('sales')
      .select('id, status, payment_plans!inner(method)')
      .eq('id', data.saleId)
      .eq('tenant_id', t.tenantId)
      .eq('payment_plans.tenant_id', t.tenantId)
      .maybeSingle()
    if (ventaError)
      return NextResponse.json({ error: `No se pudo leer la venta: ${ventaError.message}` }, { status: 500 })
    if (!venta) return NextResponse.json({ error: 'Alumno no encontrado en esta subcuenta' }, { status: 404 })
    if (venta.status === 'cancelled') {
      return NextResponse.json(
        { error: 'La venta está cancelada; no se le puede crear una formación' },
        { status: 409 }
      )
    }
    const plan = primero(
      (venta as { payment_plans?: { method: string | null } | { method: string | null }[] | null }).payment_plans
    )
    if (plan?.method === 'reserva') {
      return NextResponse.json({ error: 'La venta es una reserva, no un alumno' }, { status: 409 })
    }

    const { data: creada, error } = await sb
      .from('student_formations')
      .insert({
        tenant_id: t.tenantId,
        sale_id: data.saleId,
        program_name: data.programName,
        edition: data.edition,
        cohort: data.cohort,
        start_date: data.startDate,
        source_platform: data.sourcePlatform,
        access_url: data.accessUrl,
        access_active: data.accessActive,
        created_by: t.userId,
      })
      .select(CAMPOS_FORMACION)
      .single()
    if (error) {
      if (error.code === '23505') {
        return NextResponse.json(
          { error: 'Este alumno ya tiene una formación; edítala en vez de crearla otra vez' },
          { status: 409 }
        )
      }
      return NextResponse.json({ error: `No se pudo guardar la formación: ${error.message}` }, { status: 500 })
    }
    return NextResponse.json(
      { ok: true, formacion: mapearFormacion(creada as unknown as FormacionCruda) },
      { status: 201 }
    )
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
