import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { JOURNEY_POR_DEFECTO, PASOS_SEMILLA, type PasoJourney } from '@/lib/students/journey'

export const runtime = 'nodejs'

// Quién ve y mueve el journey del alumno: el mismo público que la pantalla Alumnos (LEAD + csm) y el mismo que ya
// edita fechas de matrícula en /sales/[id]. La comprobación de verdad está aquí, no en el cliente. Además de esos roles
// entra quien tiene la capacidad «también CSM» (`users.also_csm`, p. ej. un closer que hace el seguimiento).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const CAMPOS = 'id, journey, category, slug, name, position, is_terminal'

function servicio() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

/**
 * Catálogo de pasos de la subcuenta. La primera vez que se abre el pipeline se siembra con `PASOS_SEMILLA`; el
 * `UPSERT … ON CONFLICT DO NOTHING` sobre (tenant_id, journey, slug) hace que dos pestañas abiertas a la vez no
 * dupliquen pasos ni fallen.
 */
async function leerPasos(
  sb: ReturnType<typeof servicio>,
  tenantId: string
): Promise<{ pasos: PasoJourney[]; error: string | null }> {
  const leer = () =>
    sb.from('student_journey_steps').select(CAMPOS).eq('tenant_id', tenantId).order('position', { ascending: true })

  const { data, error } = await leer()
  if (error) return { pasos: [], error: error.message }
  const pasos = (data ?? []) as PasoJourney[]
  if (pasos.length > 0) return { pasos, error: null }

  const semilla = PASOS_SEMILLA.map((p, i) => ({
    tenant_id: tenantId,
    journey: JOURNEY_POR_DEFECTO,
    category: p.category,
    slug: p.slug,
    name: p.name,
    position: i,
    is_terminal: p.isTerminal ?? false,
  }))
  const { error: seedError } = await sb
    .from('student_journey_steps')
    .upsert(semilla, { onConflict: 'tenant_id,journey,slug', ignoreDuplicates: true })
  if (seedError) return { pasos: [], error: seedError.message }

  // Se relee en vez de devolver la semilla: lo que manda es lo que quedó guardado de verdad.
  const { data: sembrados, error: relecturaError } = await leer()
  if (relecturaError) return { pasos: [], error: relecturaError.message }
  return { pasos: (sembrados ?? []) as PasoJourney[], error: null }
}

/** Pipeline completo + en qué paso va cada venta. Las dos lecturas son independientes: van en paralelo. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    if (!(await autorizaAlumnos(servicio(), t.role, t.userId)))
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

    const sb = servicio()
    const [catalogo, progreso] = await Promise.all([
      leerPasos(sb, t.tenantId),
      sb
        .from('student_journey_progress')
        .select('sale_id, step_id, moved_at')
        .eq('tenant_id', t.tenantId)
        .order('moved_at', { ascending: false }),
    ])
    if (catalogo.error) return NextResponse.json({ error: catalogo.error }, { status: 500 })
    if (progreso.error) return NextResponse.json({ error: progreso.error.message }, { status: 500 })

    return NextResponse.json({
      steps: catalogo.pasos,
      progress: (progreso.data ?? []) as { sale_id: string; step_id: string; moved_at: string }[],
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

/**
 * Mueve a un alumno a otro paso (o lo deja sin paso con `stepId: null`).
 *
 * Valida la subcuenta DOS veces antes de escribir: el paso tiene que ser de esta subcuenta y la venta también. Un
 * `stepId` de otra subcuenta en la FK compuesta del progreso habría bastado para rechazarlo, pero la venta no tiene FK
 * compuesta contra `sales`, así que se comprueba explícitamente en vez de confiar en el cliente.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    if (!(await autorizaAlumnos(servicio(), t.role, t.userId)))
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

    const body = (await req.json().catch(() => null)) as { saleId?: unknown; stepId?: unknown } | null
    const saleId = typeof body?.saleId === 'string' ? body.saleId : null
    const stepIdPedido = body?.stepId === null || body?.stepId === undefined ? null : body.stepId
    if (!saleId || !UUID.test(saleId)) return NextResponse.json({ error: 'Falta saleId válido' }, { status: 400 })
    if (stepIdPedido !== null && (typeof stepIdPedido !== 'string' || !UUID.test(stepIdPedido))) {
      return NextResponse.json({ error: 'stepId no válido' }, { status: 400 })
    }
    const stepId = stepIdPedido as string | null

    const sb = servicio()
    const [venta, paso] = await Promise.all([
      sb.from('sales').select('id').eq('id', saleId).eq('tenant_id', t.tenantId).maybeSingle(),
      stepId
        ? sb.from('student_journey_steps').select('id').eq('id', stepId).eq('tenant_id', t.tenantId).maybeSingle()
        : Promise.resolve({ data: null, error: null }),
    ])
    // Un fallo de lectura no es «no existe»: se distingue con 500 para no mover a nadie a ciegas.
    if (venta.error)
      return NextResponse.json({ error: `No se pudo leer la venta: ${venta.error.message}` }, { status: 500 })
    if (!venta.data) return NextResponse.json({ error: 'Venta no encontrada en esta subcuenta' }, { status: 404 })
    if (paso.error)
      return NextResponse.json({ error: `No se pudo leer el paso: ${paso.error.message}` }, { status: 500 })
    if (stepId && !paso.data)
      return NextResponse.json({ error: 'Paso no encontrado en esta subcuenta' }, { status: 400 })

    const movedAt = new Date().toISOString()
    if (!stepId) {
      const { error } = await sb
        .from('student_journey_progress')
        .delete()
        .eq('tenant_id', t.tenantId)
        .eq('sale_id', saleId)
      if (error) return NextResponse.json({ error: `No se pudo quitar el paso: ${error.message}` }, { status: 500 })
    } else {
      const { error } = await sb.from('student_journey_progress').upsert(
        {
          tenant_id: t.tenantId,
          sale_id: saleId,
          step_id: stepId,
          moved_by: t.userId,
          moved_at: movedAt,
        },
        { onConflict: 'tenant_id,sale_id' }
      )
      if (error) return NextResponse.json({ error: `No se pudo mover al alumno: ${error.message}` }, { status: 500 })
    }

    // El histórico de movimientos vive en `audit_logs`; el progreso solo guarda dónde está hoy. Un fallo de auditoría no
    // revierte el movimiento (ya está escrito), pero se registra para no perder el rastro en silencio.
    const { error: auditError } = await sb.from('audit_logs').insert({
      tenant_id: t.tenantId,
      actor_user_id: t.userId,
      entity_type: 'sale',
      entity_id: saleId,
      action: 'student_journey_step',
      new_values: { step_id: stepId, moved_at: movedAt },
    })
    if (auditError) console.error('[students/journey] no se pudo registrar audit_logs:', auditError.message)

    return NextResponse.json({ ok: true, progress: { sale_id: saleId, step_id: stepId, moved_at: movedAt } })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
