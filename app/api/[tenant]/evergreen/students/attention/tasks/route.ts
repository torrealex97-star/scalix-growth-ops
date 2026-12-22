import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { fuenteTareaAtencion, reglaPrincipal } from '@/lib/students/seguimiento'
import { cargarAtencion } from '@/lib/students/seguimiento-servidor'

export const runtime = 'nodejs'

const CAMPOS_TAREA = 'id, title, stage, priority, due_date, source'

function prioridadTarea(prioridad: string): 'urgente' | 'alta' | 'media' {
  if (prioridad === 'urgente') return 'urgente'
  if (prioridad === 'alta') return 'alta'
  return 'media'
}

// P2 — Crea la tarea de atención en `tasks` (mismo sistema de tareas, sin duplicarlo). Es
// idempotente: si ya hay una tarea abierta para la formación o para la misma regla, devuelve esa.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const body = (await req.json().catch(() => null)) as { formationId?: unknown } | null
    if (!esUuid(body?.formationId)) {
      return NextResponse.json({ error: 'Formación no válida' }, { status: 400 })
    }
    const formationId = body.formationId
    const carga = await cargarAtencion(sb, t.tenantId)
    if (!carga.ok) return NextResponse.json({ error: carga.error }, { status: 500 })
    const alumno = carga.alumnos.find((a) => a.formation_id === formationId)
    if (!alumno) return NextResponse.json({ error: 'Formación no encontrada' }, { status: 404 })
    if (alumno.evaluacion.estado !== 'en_riesgo' || alumno.evaluacion.motivos.length === 0) {
      return NextResponse.json({ error: 'Este alumno no tiene alertas ahora mismo' }, { status: 409 })
    }

    const abierta = alumno.tareas_abiertas[0]
    if (abierta) return NextResponse.json({ ok: true, tarea: abierta, ya_existia: true })

    const regla = reglaPrincipal(alumno.evaluacion)
    const source = fuenteTareaAtencion(formationId, regla)
    const { data: existente, error: existenteError } = await sb
      .from('tasks')
      .select(CAMPOS_TAREA)
      .eq('tenant_id', t.tenantId)
      .eq('source', source)
      .neq('stage', 'hecho')
      .maybeSingle()
    if (existenteError) {
      return NextResponse.json({ error: `No se pudo comprobar la tarea: ${existenteError.message}` }, { status: 500 })
    }
    if (existente) return NextResponse.json({ ok: true, tarea: existente, ya_existia: true })

    const motivos = alumno.evaluacion.motivos.map((m) => `- ${m.etiqueta}: ${m.detalle}`)
    const descripcion = [
      `Alumno: ${alumno.alumno.nombre}`,
      `Formación: ${alumno.programa}`,
      `Paso actual: ${alumno.paso?.name ?? 'Sin paso asignado'}`,
      'Motivos de atención:',
      ...motivos,
      `Contacto: ${alumno.alumno.email ?? 'sin email'} · ${alumno.alumno.telefono ?? 'sin teléfono'}`,
      `Revisar en /${tenant}/students/atencion`,
    ]
      .join('\n')
      .slice(0, 5000)
    const pendientes = alumno.evaluacion.senales.filter((s) => s.estado === 'sin_datos').map((s) => s.etiqueta)
    const notas = pendientes.length ? `Señales sin datos: ${pendientes.join(', ')}` : null
    const ahora = new Date()
    const titulo = `Reactivar a ${alumno.alumno.nombre} · ${alumno.programa}`.slice(0, 500)

    const { data: creada, error } = await sb
      .from('tasks')
      .insert({
        tenant_id: t.tenantId,
        title: titulo,
        description: descripcion,
        notes: notas,
        assignee_id: t.userId,
        stage: 'backlog',
        priority: prioridadTarea(alumno.evaluacion.prioridad),
        due_date: ahora.toISOString().slice(0, 10),
        source,
        created_by: t.userId,
      })
      .select(CAMPOS_TAREA)
      .single()
    if (error) {
      if (error.code === '23505') {
        const { data: yaEsta } = await sb
          .from('tasks')
          .select(CAMPOS_TAREA)
          .eq('tenant_id', t.tenantId)
          .eq('source', source)
          .neq('stage', 'hecho')
          .maybeSingle()
        if (yaEsta) return NextResponse.json({ ok: true, tarea: yaEsta, ya_existia: true })
      }
      return NextResponse.json({ error: `No se pudo crear la tarea: ${error.message}` }, { status: 500 })
    }
    return NextResponse.json({ ok: true, tarea: creada, ya_existia: false }, { status: 201 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
