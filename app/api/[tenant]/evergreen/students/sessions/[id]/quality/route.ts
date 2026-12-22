import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { validarChecklist } from '@/lib/students/calidad'

export const runtime = 'nodejs'

type Params = { params: Promise<{ tenant: string; id: string }> }

const CAMPOS = 'session_id, audio, imagen, orden, claridad, materiales, notes, reviewed_at'

// P3 — Guarda (crea o actualiza) la checklist de calidad de una clase: audio, imagen, orden,
// claridad y materiales. Una sola checklist por sesión.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Clase no válida' }, { status: 400 })
    const body = await req.json().catch(() => null)
    const validado = validarChecklist(body)
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })

    const { data: sesion, error: sesionError } = await sb
      .from('student_sessions')
      .select('id')
      .eq('id', id)
      .eq('tenant_id', t.tenantId)
      .maybeSingle()
    if (sesionError) {
      return NextResponse.json({ error: `No se pudo leer la clase: ${sesionError.message}` }, { status: 500 })
    }
    if (!sesion) return NextResponse.json({ error: 'Clase no encontrada' }, { status: 404 })

    const c = validado.data
    const { data, error } = await sb
      .from('student_session_quality')
      .upsert(
        {
          tenant_id: t.tenantId,
          session_id: id,
          audio: c.audio,
          imagen: c.imagen,
          orden: c.orden,
          claridad: c.claridad,
          materiales: c.materiales,
          notes: c.notes,
          reviewed_by: t.userId,
          reviewed_at: new Date().toISOString(),
        },
        { onConflict: 'tenant_id,session_id' }
      )
      .select(CAMPOS)
      .single()
    if (error) return NextResponse.json({ error: `No se pudo guardar la checklist: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, checklist: data })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
