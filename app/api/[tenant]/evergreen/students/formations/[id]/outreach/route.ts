import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { autorizaAlumnos } from '@/lib/auth/tambien-csm'
import { esUuid } from '@/lib/students/formaciones'
import { servicioFormaciones } from '@/lib/students/formaciones-servidor'
import { construirMensajeReactivacion, validarContactoReactivacion } from '@/lib/students/seguimiento'
import { leerFormacionParaReactivacion } from '@/lib/students/seguimiento-servidor'

export const runtime = 'nodejs'

type Params = { params: Promise<{ tenant: string; id: string }> }

// P2 — Registra un contacto de reactivación (correo o WhatsApp) y su resultado. No envía el mensaje:
// la pantalla abre el canal y aquí queda el registro con el texto real que se usó.
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { tenant, id } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    const sb = servicioFormaciones()
    if (!(await autorizaAlumnos(sb, t.role, t.userId))) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }
    if (!esUuid(id)) return NextResponse.json({ error: 'Formación no válida' }, { status: 400 })
    const validado = validarContactoReactivacion(await req.json().catch(() => null))
    if (!validado.ok) return NextResponse.json({ error: validado.error }, { status: 400 })
    const data = validado.data

    const formacion = await leerFormacionParaReactivacion(sb, t.tenantId, id)
    if (!formacion.ok) return NextResponse.json({ error: formacion.error }, { status: 404 })
    const mensaje = construirMensajeReactivacion(data.templateKey, {
      nombre: formacion.data.nombre,
      formacion: formacion.data.programa,
    })

    const { data: creado, error } = await sb
      .from('student_outreach_log')
      .insert({
        tenant_id: t.tenantId,
        formation_id: id,
        channel: data.channel,
        template_key: data.templateKey,
        message: mensaje,
        outcome: data.outcome,
        notes: data.notes,
        contacted_at: new Date().toISOString(),
        created_by: t.userId,
      })
      .select('id, channel, template_key, outcome, notes, contacted_at')
      .single()
    if (error)
      return NextResponse.json({ error: `No se pudo registrar el contacto: ${error.message}` }, { status: 500 })
    return NextResponse.json({ ok: true, contacto: creado }, { status: 201 })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
