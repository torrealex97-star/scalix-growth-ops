import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { cargarCalidad } from '@/lib/students/calidad-servidor'
import { validarSesion } from '@/lib/students/calidad'

export const runtime = 'nodejs'

const CAMPOS = 'id, formation_id, title, kind, module, teacher, held_at, url'

// P3 — Listado de calidad de clases: sesiones, valoraciones, checklists y resumen con medias y
// muestra. Un fallo de lectura devuelve 500, nunca una lista vacía.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    const carga = await cargarCalidad(sb, t.tenantId)
    if (!carga.ok) return NextResponse.json({ error: carga.error }, { status: 500 })
    return NextResponse.json({
      ok: true,
      resumen: carga.resumen,
      formaciones: carga.formaciones,
      truncada: carga.truncada,
    })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

// P3 — Registra una clase (sesión) de una formación. Solo guarda el enlace; no aloja el vídeo.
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
    const validado = validarSesion(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const s = validado.data

    const { data: formacion, error: formacionError } = await sb
      .from('student_formations')
      .select('id')
      .eq('id', s.formationId)
      .eq('tenant_id', t.tenantId)
      .maybeSingle()
    if (formacionError) {
      return NextResponse.json({ error: `No se pudo leer la formación: ${formacionError.message}` }, { status: 500 })
    }
    if (!formacion) return NextResponse.json({ error: 'Formación no encontrada' }, { status: 404 })

    const { data, error } = await sb
      .from('student_sessions')
      .insert({
        tenant_id: t.tenantId,
        formation_id: s.formationId,
        title: s.title,
        kind: s.kind,
        module: s.module,
        teacher: s.teacher,
        held_at: s.heldAt,
        url: s.url,
        created_by: t.userId,
      })
      .select(CAMPOS)
      .single()
    if (error) return NextResponse.json({ error: `No se pudo crear la clase: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, sesion: data }, { status: 201 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
