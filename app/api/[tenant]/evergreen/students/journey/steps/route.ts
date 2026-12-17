import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { JOURNEY_POR_DEFECTO, posicionesSegunOrden, slugDePasoLibre, type PasoJourney } from '@/lib/students/journey'

export const runtime = 'nodejs'

// Editar el catálogo es configuración de la subcuenta (lo ve el kanban de todo el equipo), no el día a día de mover a
// un alumn@: mismo techo que las pantallas de ajustes. Mover a una persona sigue abierto a csm en `/journey`.
const ALLOWED_ROLES = ['admin', 'director', 'manager']

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const CAMPOS = 'id, journey, category, slug, name, position, is_terminal'

function servicio() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

/** Catálogo de la subcuenta, en el orden del pipeline. Es lo que la pantalla usa para repintar kanban y filtros. */
async function catalogo(
  sb: ReturnType<typeof servicio>,
  tenantId: string
): Promise<{ steps: PasoJourney[] | null; error: string | null }> {
  const { data, error } = await sb
    .from('student_journey_steps')
    .select(CAMPOS)
    .eq('tenant_id', tenantId)
    .order('position', { ascending: true })
  if (error) return { steps: null, error: error.message }
  return { steps: (data ?? []) as PasoJourney[], error: null }
}

/** Texto de una línea, recortado: `null` si no es texto o no cabe en el CHECK de la columna (1–80). */
function texto(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const limpio = valor.trim().replace(/\s+/g, ' ')
  return limpio.length >= 1 && limpio.length <= 80 ? limpio : null
}

/**
 * Histórico del catálogo en `audit_logs` (`entity_id` es TEXT NOT NULL: el paso, o el journey cuando el cambio es el
 * orden). Un fallo de auditoría no revierte el cambio —ya está escrito—, pero no se traga en silencio.
 */
async function auditar(
  sb: ReturnType<typeof servicio>,
  quien: { tenantId: string; userId: string },
  fila: { action: string; entityId: string; oldValues?: Record<string, unknown>; newValues: Record<string, unknown> }
) {
  const { error } = await sb.from('audit_logs').insert({
    tenant_id: quien.tenantId,
    actor_user_id: quien.userId,
    entity_type: 'student_journey_step',
    entity_id: fila.entityId,
    action: fila.action,
    old_values: fila.oldValues ?? null,
    new_values: fila.newValues,
  })
  if (error) console.error('[students/journey/steps] no se pudo registrar audit_logs:', error.message)
}

/** POST: añade un paso al final del journey. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    if (!ALLOWED_ROLES.includes(t.role || '')) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const journey = texto(body?.journey) ?? JOURNEY_POR_DEFECTO
    const nombre = texto(body?.name)
    const categoria = texto(body?.category)
    if (!nombre) {
      return NextResponse.json({ error: 'El nombre del paso es obligatorio (1–80 caracteres)' }, { status: 400 })
    }
    if (!categoria) {
      return NextResponse.json({ error: 'La categoría del paso es obligatoria (1–80 caracteres)' }, { status: 400 })
    }

    const sb = servicio()
    const actual = await catalogo(sb, t.tenantId)
    if (!actual.steps)
      return NextResponse.json({ error: `No se pudo leer el catálogo: ${actual.error}` }, { status: 500 })
    const delJourney = actual.steps.filter((p) => p.journey === journey)
    // Se compara el NOMBRE, no solo el slug: dos pasos con el mismo nombre son dos columnas indistinguibles.
    if (delJourney.some((p) => p.name.toLowerCase() === nombre.toLowerCase())) {
      return NextResponse.json({ error: 'Ya hay un paso con ese nombre en este journey' }, { status: 409 })
    }
    const slug = slugDePasoLibre(
      nombre,
      delJourney.map((p) => p.slug)
    )
    if (!slug) {
      return NextResponse.json({ error: 'No se pudo asignar una clave al paso: usa otro nombre' }, { status: 409 })
    }

    const position = delJourney.length ? Math.max(...delJourney.map((p) => p.position)) + 1 : 0
    const { data: creado, error } = await sb
      .from('student_journey_steps')
      .insert({ tenant_id: t.tenantId, journey, category: categoria, slug, name: nombre, position })
      .select(CAMPOS)
      .maybeSingle()
    if (error) {
      const duplicado = error.code === '23505'
      return NextResponse.json(
        { error: duplicado ? 'Ese paso ya existe en este journey' : `No se pudo añadir el paso: ${error.message}` },
        { status: duplicado ? 409 : 500 }
      )
    }
    if (!creado) return NextResponse.json({ error: 'No se pudo releer el paso recién añadido' }, { status: 500 })

    const paso = creado as PasoJourney
    await auditar(sb, t, {
      action: 'student_journey_step_created',
      entityId: paso.id,
      newValues: { journey, name: paso.name, category: paso.category, position: paso.position },
    })

    const despues = await catalogo(sb, t.tenantId)
    if (!despues.steps) {
      return NextResponse.json(
        { error: `El paso se creó, pero no se pudo releer el catálogo: ${despues.error}` },
        { status: 500 }
      )
    }
    return NextResponse.json({ steps: despues.steps })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}

/**
 * PATCH: renombra un paso (`{ id, name }`) o reordena el journey (`{ journey, order: [ids] }`).
 *
 * El orden viaja completo, no como «sube este uno»: con posiciones sueltas, dos personas reordenando a la vez dejan el
 * pipeline en un orden que nadie pidió. El slug no se recalcula al renombrar; el progreso apunta al id del paso.
 */
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  try {
    const { tenant } = await params
    const t = await requireTenant(tenant)
    if ('error' in t) return t.error
    if (!ALLOWED_ROLES.includes(t.role || '')) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
    const sb = servicio()

    if (Array.isArray(body?.order)) {
      const journey = texto(body?.journey) ?? JOURNEY_POR_DEFECTO
      const orden = body.order as unknown[]
      if (!orden.every((id): id is string => typeof id === 'string' && UUID.test(id))) {
        return NextResponse.json({ error: 'El orden debe ser una lista de pasos válidos' }, { status: 400 })
      }

      const actual = await catalogo(sb, t.tenantId)
      if (!actual.steps)
        return NextResponse.json({ error: `No se pudo leer el catálogo: ${actual.error}` }, { status: 500 })
      const delJourney = actual.steps.filter((p) => p.journey === journey)
      const filas = posicionesSegunOrden(delJourney, orden)
      // Un journey sin pasos y una lista vacía «cuadran» para el helper; reordenar nada no es un cambio, y un UPSERT
      // con cero filas no es una escritura: se responde 400 en vez de mandar una sentencia vacía a la base.
      if (!filas || filas.length === 0) {
        return NextResponse.json({ error: 'El orden no coincide con los pasos de este journey' }, { status: 400 })
      }

      const porId = new Map(delJourney.map((p) => [p.id, p]))
      const ahora = new Date().toISOString()
      // Un solo UPSERT: las N posiciones entran en la misma sentencia, así que el catálogo no queda a medias. Las filas
      // se construyen desde lo leído, no desde el cuerpo, para que ningún id ajeno pueda colarse en el conflicto.
      const { error } = await sb.from('student_journey_steps').upsert(
        filas.flatMap(({ id, position }) => {
          const paso = porId.get(id)
          if (!paso) return []
          return [
            {
              id,
              tenant_id: t.tenantId,
              journey: paso.journey,
              category: paso.category,
              slug: paso.slug,
              name: paso.name,
              position,
              is_terminal: paso.is_terminal,
              updated_at: ahora,
            },
          ]
        }),
        { onConflict: 'id' }
      )
      if (error) return NextResponse.json({ error: `No se pudo reordenar: ${error.message}` }, { status: 500 })

      await auditar(sb, t, {
        action: 'student_journey_step_reordered',
        entityId: journey,
        newValues: { journey, order: filas.map((f) => f.id) },
      })
    } else {
      const id = typeof body?.id === 'string' && UUID.test(body.id) ? body.id : null
      const nombre = texto(body?.name)
      if (!id) return NextResponse.json({ error: 'Falta el paso a renombrar' }, { status: 400 })
      if (!nombre) {
        return NextResponse.json({ error: 'El nombre del paso es obligatorio (1–80 caracteres)' }, { status: 400 })
      }

      const { data: fila, error: lecturaError } = await sb
        .from('student_journey_steps')
        .select(CAMPOS)
        .eq('tenant_id', t.tenantId)
        .eq('id', id)
        .maybeSingle()
      if (lecturaError) {
        return NextResponse.json({ error: `No se pudo leer el paso: ${lecturaError.message}` }, { status: 500 })
      }
      if (!fila) return NextResponse.json({ error: 'Paso no encontrado en esta subcuenta' }, { status: 404 })
      const paso = fila as PasoJourney

      const { data: hermanos, error: hermanosError } = await sb
        .from('student_journey_steps')
        .select('id, name')
        .eq('tenant_id', t.tenantId)
        .eq('journey', paso.journey)
        .neq('id', id)
      if (hermanosError) {
        return NextResponse.json({ error: `No se pudo leer el catálogo: ${hermanosError.message}` }, { status: 500 })
      }
      const repetido = ((hermanos ?? []) as { name: string }[]).some(
        (h) => h.name.trim().toLowerCase() === nombre.toLowerCase()
      )
      if (repetido)
        return NextResponse.json({ error: 'Ya hay un paso con ese nombre en este journey' }, { status: 409 })

      const { error } = await sb
        .from('student_journey_steps')
        .update({ name: nombre, updated_at: new Date().toISOString() })
        .eq('tenant_id', t.tenantId)
        .eq('id', id)
      if (error) return NextResponse.json({ error: `No se pudo renombrar el paso: ${error.message}` }, { status: 500 })

      await auditar(sb, t, {
        action: 'student_journey_step_renamed',
        entityId: id,
        oldValues: { name: paso.name },
        newValues: { name: nombre },
      })
    }

    const despues = await catalogo(sb, t.tenantId)
    if (!despues.steps) {
      return NextResponse.json(
        { error: `El cambio se guardó, pero no se pudo releer el catálogo: ${despues.error}` },
        { status: 500 }
      )
    }
    return NextResponse.json({ steps: despues.steps })
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 })
  }
}
