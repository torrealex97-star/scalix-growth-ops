import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authorizeForms } from '@/lib/forms/admin'
import { formConfigSchema } from '@/lib/forms/schema'
import { ROLES_LEEN_RESPUESTAS_CONTACTO } from '@/lib/crm/permisos-contacto'
import { createClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

// Respuestas de formularios emparejadas con un contacto (pestaña «Formularios» de su ficha).
// csm solo ve formularios de feedback de alumnos (misma regla que el módulo de formularios).
// Setter, closer, triager y cold caller las leen SOLO de contactos que ya pueden abrir, y nunca candidaturas.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string; id: string }> }) {
  const { tenant, id } = await params
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
  const g = await authorizeForms(tenant, false, ROLES_LEEN_RESPUESTAS_CONTACTO)
  if ('error' in g) return g.error
  const { auth, sb } = g
  const atiende = ROLES_LEEN_RESPUESTAS_CONTACTO.includes(auth.role ?? '')
  if (atiende) {
    // `sb` es service role: quién ve este contacto lo decide la base de datos con la sesión de la persona.
    const { data: visible, error: visibleErr } = await (
      await createClient()
    )
      .from('contacts')
      .select('id')
      .eq('id', id)
      .eq('tenant_id', auth.tenantId)
      .maybeSingle()
    if (visibleErr) return NextResponse.json({ error: 'No se pudo comprobar el contacto' }, { status: 500 })
    if (!visible) return NextResponse.json({ error: 'No encontrado' }, { status: 404 })
  }

  const { data, error } = await sb
    .from('form_responses')
    .select(
      'id, form_id, version_id, status, answers, score, temperature, rating, nps, teacher, module, class_name, created_at, forms(name, audience)'
    )
    .eq('tenant_id', auth.tenantId)
    .eq('contact_id', id)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) return NextResponse.json({ error: 'No se pudieron cargar las respuestas' }, { status: 500 })

  type Row = NonNullable<typeof data>[number] & { forms: { name: string; audience: string } | null }
  const rows = ((data ?? []) as unknown as Row[]).filter((r) => {
    if (auth.role === 'csm') return r.forms?.audience === 'alumnos'
    return !atiende || (!!r.forms && r.forms.audience !== 'empleados')
  })

  const versionIds = [...new Set(rows.map((r) => r.version_id))]
  const titles = new Map<string, Map<string, string>>()
  if (versionIds.length) {
    const { data: vs, error: vsErr } = await sb
      .from('form_versions')
      .select('id, config')
      .eq('tenant_id', auth.tenantId)
      .in('id', versionIds)
    // Sin las versiones no se pueden poner títulos: devolver respuestas con qa vacío parecería
    // "no contestó nada".
    if (vsErr) return NextResponse.json({ error: 'No se pudieron cargar las preguntas' }, { status: 500 })
    for (const v of vs ?? []) {
      const cfg = formConfigSchema.safeParse(v.config)
      if (cfg.success)
        titles.set(
          v.id,
          new Map(
            cfg.data.questions.filter((q) => q.type !== 'hidden' && q.type !== 'statement').map((q) => [q.id, q.title])
          )
        )
    }
  }

  return NextResponse.json({
    responses: rows.map((r) => ({
      id: r.id,
      form_id: r.form_id,
      form: r.forms?.name ?? 'Formulario',
      status: r.status,
      created_at: r.created_at,
      rating: r.rating,
      nps: r.nps,
      score: r.score,
      temperature: r.temperature,
      teacher: r.teacher,
      module: r.module,
      class_name: r.class_name,
      qa: Object.entries((r.answers ?? {}) as Record<string, unknown>)
        .filter(([k]) => titles.get(r.version_id)?.has(k))
        .map(([k, v]) => ({
          q: titles.get(r.version_id)!.get(k)!,
          a: Array.isArray(v) ? v.join(', ') : String(v ?? ''),
        }))
        .filter((x) => x.a !== ''),
    })),
  })
}
