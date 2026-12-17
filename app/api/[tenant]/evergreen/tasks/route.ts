import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { getCompanyProfile } from '@/lib/contracts/company'
import { sendTaskAssignedEmail } from '@/lib/email/resend'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'

export const runtime = 'nodejs'

const taskSchema = z.object({
  title: z.string().trim().min(1).max(500),
  description: z.string().max(5000).nullish(),
  assignee_id: z.string().uuid().nullish(),
  stage: z.enum(['backlog', 'en_curso', 'en_revision', 'hecho']).nullish(),
  priority: z.enum(['baja', 'media', 'alta', 'urgente']).nullish(),
  due_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish(),
  source: z.string().max(80).nullish(),
})
const bodySchema = z.union([taskSchema, z.object({ tasks: z.array(taskSchema).max(100) })])

type TaskInput = z.infer<typeof taskSchema>

// Crea una o varias tareas (service role) y avisa por email a cada responsable.
// Solo admin/director (coincide con la RLS de INSERT de `tasks`).
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  try {
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error

    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
    const role = t.role || ''
    // Liderazgo crea para cualquiera. Una colaboradora crea SOLO para sí misma (el asignado se fuerza abajo).
    const esColab = role === 'affiliate'
    if (!['admin', 'director', 'manager'].includes(role) && !esColab) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 403 })
    }

    const parsed = bodySchema.safeParse(await req.json().catch(() => null))
    if (!parsed.success) return NextResponse.json({ error: 'Revisa los datos de la tarea.' }, { status: 400 })
    const inputs: TaskInput[] = 'tasks' in parsed.data ? parsed.data.tasks : [parsed.data]
    const clean = inputs.map((task) => ({
      title: task.title.trim(),
      description: task.description?.trim() || null,
      assignee_id: esColab ? t.userId : task.assignee_id || null,
      stage: task.stage || 'backlog',
      priority: task.priority || 'media',
      due_date: task.due_date || null,
      source: task.source || 'manual',
      created_by: t.userId,
      tenant_id: t.tenantId,
    }))
    if (!clean.length) return NextResponse.json({ error: 'Ninguna tarea válida' }, { status: 400 })

    // Los datos para avisar se leen ANTES de insertar. Antes se insertaban las tareas y, si fallaba
    // esta lectura (o el perfil de empresa), se respondía 500: el reintento creaba tareas DUPLICADAS.
    const assignees = Array.from(new Set(clean.map((c) => c.assignee_id).filter(Boolean))) as string[]
    const byId = new Map<string, { id: string; full_name: string | null; email: string | null }>()
    let company: Awaited<ReturnType<typeof getCompanyProfile>> | null = null
    if (assignees.length) {
      const [{ data: users, error: usersErr }, companyProfile] = await Promise.all([
        sb.from('users').select('id, full_name, email').in('id', assignees),
        getCompanyProfile(sb, t.tenantId),
      ])
      if (usersErr)
        return NextResponse.json(
          { error: `No se pudieron leer los responsables: ${usersErr.message}` },
          { status: 500 }
        )
      for (const u of users ?? []) byId.set(u.id, u)
      company = companyProfile
    }

    const { data: created, error } = await sb
      .from('tasks')
      .insert(clean)
      .select('id, title, description, assignee_id, priority, due_date')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })

    // Aviso por email: la tarea YA está creada. Un fallo de correo se declara, no se convierte en 500
    // (sería un reintento que duplica la tarea).
    let emailed = 0
    let emailWarning: string | null = null
    try {
      const base = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin
      for (const c of created ?? []) {
        if (!c.assignee_id) continue
        const u = byId.get(c.assignee_id)
        if (!u?.email) continue
        const r = await sendTaskAssignedEmail({
          mail: await getTenantConfigWithFallback(t.tenantId),
          to: u.email,
          assigneeName: u.full_name || 'equipo',
          company: company!,
          taskTitle: c.title,
          taskDescription: c.description,
          dueDate: c.due_date,
          priority: c.priority,
          url: `${base}/${tenant}/tasks`,
        })
        if (r.ok) emailed++
        else emailWarning = r.error ?? 'No se pudo avisar por email'
      }
    } catch (e) {
      emailWarning = e instanceof Error ? e.message : 'No se pudo avisar por email'
    }

    return NextResponse.json({ ok: true, created: created?.length ?? 0, emailed, emailWarning })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
