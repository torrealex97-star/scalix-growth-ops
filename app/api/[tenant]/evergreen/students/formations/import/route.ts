import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { parsearCsvFormaciones, type ErrorFilaCsv, type Plataforma } from '@/lib/students/formaciones'
import { primero, servicioFormaciones } from '@/lib/students/formaciones-servidor'

export const runtime = 'nodejs'

type VentaCsv = {
  id: string
  status: string | null
  sale_date: string | null
  contacts?: { email: string | null } | { email: string | null }[] | null
  payment_plans?: { method: string | null } | { method: string | null }[] | null
}

/** Importación CSV de formaciones sobre ventas ya existentes (idempotente por venta). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const body = (await req.json().catch(() => null)) as { csv?: unknown } | null
    const csv = typeof body?.csv === 'string' ? body.csv : null
    if (csv && csv.length > 200_000) {
      return NextResponse.json({ error: 'El CSV es demasiado grande (máximo 200 KB)' }, { status: 413 })
    }
    const parseado = parsearCsvFormaciones(csv)
    if (!parseado.ok) return NextResponse.json({ error: parseado.error }, { status: 400 })
    const errores: ErrorFilaCsv[] = [...parseado.errores]
    if (parseado.filas.length === 0) {
      return NextResponse.json({ ok: true, creadas: 0, actualizadas: 0, errores })
    }

    const saleIds = [...new Set(parseado.filas.map((f) => f.saleId).filter((v): v is string => !!v))]
    const emails = [...new Set(parseado.filas.map((f) => f.email).filter((v): v is string => !!v))]
    const [porIdRes, porEmailRes] = await Promise.all([
      saleIds.length
        ? sb
            .from('sales')
            .select('id, status, sale_date, contacts!inner(email), payment_plans!inner(method)')
            .eq('tenant_id', t.tenantId)
            .eq('contacts.tenant_id', t.tenantId)
            .eq('payment_plans.tenant_id', t.tenantId)
            .in('id', saleIds)
        : Promise.resolve({ data: [] as VentaCsv[], error: null }),
      emails.length
        ? sb
            .from('sales')
            .select('id, status, sale_date, contacts!inner(email), payment_plans!inner(method)')
            .eq('tenant_id', t.tenantId)
            .eq('contacts.tenant_id', t.tenantId)
            .eq('payment_plans.tenant_id', t.tenantId)
            .in('contacts.email', emails)
            .neq('status', 'cancelled')
            .order('sale_date', { ascending: false })
        : Promise.resolve({ data: [] as VentaCsv[], error: null }),
    ])
    if (porIdRes.error || porEmailRes.error) {
      return NextResponse.json(
        { error: `No se pudieron leer las ventas: ${(porIdRes.error ?? porEmailRes.error)?.message ?? 'error'}` },
        { status: 500 }
      )
    }
    const ventasPorId = new Map<string, VentaCsv>()
    for (const v of (porIdRes.data ?? []) as unknown as VentaCsv[]) ventasPorId.set(v.id, v)
    const ventasPorEmail = new Map<string, VentaCsv[]>()
    for (const v of (porEmailRes.data ?? []) as unknown as VentaCsv[]) {
      const email = primero(v.contacts)?.email?.trim().toLowerCase()
      if (!email) continue
      const lista = ventasPorEmail.get(email) ?? []
      lista.push(v)
      ventasPorEmail.set(email, lista)
    }
    const idsCandidatos = [
      ...new Set([
        ...[...ventasPorId.values()].map((v) => v.id),
        ...[...ventasPorEmail.values()].flat().map((v) => v.id),
      ]),
    ]
    const existentesRes = idsCandidatos.length
      ? await sb
          .from('student_formations')
          .select('id, sale_id')
          .eq('tenant_id', t.tenantId)
          .in('sale_id', idsCandidatos)
      : { data: [] as { id: string; sale_id: string }[], error: null }
    if (existentesRes.error) {
      return NextResponse.json(
        { error: `No se pudieron leer las formaciones: ${existentesRes.error.message}` },
        { status: 500 }
      )
    }
    const existentes = new Map<string, string>()
    for (const f of (existentesRes.data ?? []) as { id: string; sale_id: string }[]) existentes.set(f.sale_id, f.id)

    let creadas = 0
    let actualizadas = 0
    for (const fila of parseado.filas) {
      let venta: VentaCsv | undefined
      if (fila.saleId) {
        venta = ventasPorId.get(fila.saleId)
        if (!venta) {
          errores.push({ fila: fila.fila, error: 'No existe una venta con ese sale_id en esta subcuenta' })
          continue
        }
        if (venta.status === 'cancelled') {
          errores.push({ fila: fila.fila, error: 'La venta está cancelada' })
          continue
        }
        if (primero(venta.payment_plans)?.method === 'reserva') {
          errores.push({ fila: fila.fila, error: 'La venta es una reserva, no un alumno' })
          continue
        }
      } else if (fila.email) {
        const candidatas = (ventasPorEmail.get(fila.email) ?? []).filter(
          (v) => v.status !== 'cancelled' && primero(v.payment_plans)?.method !== 'reserva'
        )
        if (candidatas.length === 0) {
          errores.push({ fila: fila.fila, error: `No hay venta activa con el email ${fila.email}` })
          continue
        }
        if (candidatas.length > 1) {
          errores.push({ fila: fila.fila, error: `Hay varias ventas con ${fila.email}; usa sale_id` })
          continue
        }
        venta = candidatas[0]
      }
      if (!venta) {
        errores.push({ fila: fila.fila, error: 'Falta email o sale_id' })
        continue
      }
      const existenteId = existentes.get(venta.id)
      if (existenteId) {
        const payload: Record<string, unknown> = { program_name: fila.programName }
        if (fila.edition !== null) payload.edition = fila.edition
        if (fila.cohort !== null) payload.cohort = fila.cohort
        if (fila.startDate !== null) payload.start_date = fila.startDate
        if (fila.sourcePlatform !== null) payload.source_platform = fila.sourcePlatform as Plataforma
        if (fila.accessUrl !== null) payload.access_url = fila.accessUrl
        if (fila.accessActive !== undefined) payload.access_active = fila.accessActive
        const { error } = await sb
          .from('student_formations')
          .update(payload)
          .eq('id', existenteId)
          .eq('tenant_id', t.tenantId)
        if (error) {
          errores.push({ fila: fila.fila, error: `No se pudo actualizar: ${error.message}` })
          continue
        }
        actualizadas++
      } else {
        const { data: insertada, error } = await sb
          .from('student_formations')
          .insert({
            tenant_id: t.tenantId,
            sale_id: venta.id,
            program_name: fila.programName,
            edition: fila.edition,
            cohort: fila.cohort,
            start_date: fila.startDate,
            source_platform: fila.sourcePlatform ?? 'otra',
            access_url: fila.accessUrl,
            access_active: fila.accessActive ?? true,
            created_by: t.userId,
          })
          .select('id')
          .single()
        if (error) {
          errores.push({ fila: fila.fila, error: `No se pudo crear: ${error.message}` })
          continue
        }
        if (insertada) existentes.set(venta.id, (insertada as { id: string }).id)
        creadas++
      }
    }
    errores.sort((a, b) => a.fila - b.fila)
    return NextResponse.json({ ok: true, creadas, actualizadas, errores })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
