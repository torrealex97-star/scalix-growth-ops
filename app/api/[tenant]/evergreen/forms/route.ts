import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { authorizeForms, slugify } from '@/lib/forms/admin'
import { FORM_AUDIENCES, FORM_CATEGORIES, type FormConfig } from '@/lib/forms/types'
import { formConfigSchema } from '@/lib/forms/schema'
import { blankConfig, templateByKey } from '@/lib/forms/templates'
import { validateConfig } from '@/lib/forms/validation'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const g = await authorizeForms(tenant, false)
  if ('error' in g) return g.error
  const { auth, sb } = g

  let listQuery = sb
    .from('forms')
    .select('id, slug, name, category, audience, status, published_version_id, updated_at, created_at')
    .eq('tenant_id', auth.tenantId)
    .order('updated_at', { ascending: false })
    .limit(200)
  if (auth.role === 'csm') listQuery = listQuery.eq('audience', 'alumnos')
  const { data: forms, error } = await listQuery
  if (error) return NextResponse.json({ error: 'No se pudieron cargar los formularios' }, { status: 500 })

  // Conteos por formulario (pocos formularios por subcuenta: una consulta head por cada uno).
  let countError = false
  const withCounts = await Promise.all(
    (forms ?? []).map(async (f) => {
      const [done, views] = await Promise.all([
        sb
          .from('form_responses')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', auth.tenantId)
          .eq('form_id', f.id)
          .eq('status', 'completed'),
        sb
          .from('form_sessions')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', auth.tenantId)
          .eq('form_id', f.id),
      ])
      if (done.error || views.error) {
        countError = true
      }
      return { ...f, responses: done.count ?? 0, sessions: views.count ?? 0 }
    })
  )
  // Un count fallido no es 0 respuestas/vistas: se declara en vez de pintar el formulario vacío.
  if (countError) return NextResponse.json({ error: 'No se pudieron contar las respuestas' }, { status: 500 })
  return NextResponse.json({
    forms: withCounts,
    canWrite: ['admin', 'director', 'marketing'].includes(auth.role ?? ''),
  })
}

const createBody = z.object({
  templateKey: z.string().max(60).optional(),
  name: z.string().trim().min(1).max(160).optional(),
  category: z.enum(FORM_CATEGORIES).optional(),
  audience: z.enum(FORM_AUDIENCES).optional(),
  cloneFrom: z.string().uuid().optional(),
  // Config ya montada (crear con IA, importar de otra herramienta). Se valida entera: viene del navegador.
  config: formConfigSchema.optional(),
})

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const g = await authorizeForms(tenant, true)
  if ('error' in g) return g.error
  const { auth, sb } = g

  const parsed = createBody.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return NextResponse.json({ error: 'Petición no válida' }, { status: 400 })
  const b = parsed.data
  const tpl = b.templateKey ? templateByKey(b.templateKey) : undefined
  if (b.config) {
    const problemas = validateConfig(b.config as FormConfig)
    if (problemas.length) return NextResponse.json({ error: problemas[0] }, { status: 400 })
  }
  if (b.templateKey && !tpl) return NextResponse.json({ error: 'Plantilla no encontrada' }, { status: 404 })

  // Duplicar: copia el BORRADOR de otro formulario de esta subcuenta (nunca lo publicado ni sus respuestas).
  let source: { name: string; category: string; audience: string; draft_config: unknown } | null = null
  if (b.cloneFrom) {
    const { data: src, error: srcErr } = await sb
      .from('forms')
      .select('name, category, audience, draft_config')
      .eq('tenant_id', auth.tenantId)
      .eq('id', b.cloneFrom)
      .maybeSingle()
    if (srcErr) return NextResponse.json({ error: 'No se pudo leer el formulario de origen' }, { status: 500 })
    if (!src) return NextResponse.json({ error: 'Formulario no encontrado' }, { status: 404 })
    source = src
  }

  const name = b.name ?? (source ? `${source.name} (copia)`.slice(0, 160) : (tpl?.name ?? 'Nuevo formulario'))
  const baseSlug = slugify(tpl?.slug ?? name)
  const { data: taken, error: takenErr } = await sb
    .from('forms')
    .select('slug')
    .eq('tenant_id', auth.tenantId)
    .like('slug', `${baseSlug}%`)
    .limit(100)
  // Sin los slugs ocupados no se puede garantizar unicidad: no se inventa uno a ciegas.
  if (takenErr) return NextResponse.json({ error: 'No se pudo comprobar el slug' }, { status: 500 })
  const used = new Set((taken ?? []).map((r) => r.slug as string))
  let slug = baseSlug
  for (let i = 2; used.has(slug); i++) slug = `${baseSlug}-${i}`.slice(0, 80)

  const { data, error } = await sb
    .from('forms')
    .insert({
      tenant_id: auth.tenantId,
      slug,
      name,
      category: b.category ?? source?.category ?? tpl?.category ?? 'otro',
      audience: b.audience ?? source?.audience ?? tpl?.audience ?? 'captacion',
      draft_config: b.config ?? source?.draft_config ?? tpl?.config ?? blankConfig(),
      created_by: auth.userId,
    })
    .select('id, slug')
    .single()
  if (error || !data) return NextResponse.json({ error: 'No se pudo crear el formulario' }, { status: 500 })
  return NextResponse.json({ id: data.id, slug: data.slug })
}
