// Acceso de servidor a la calidad de clases y profesores (Producto P3).
// Cliente service-role: TODA consulta filtra por `tenant_id` explícito. Las tablas tienen además
// RLS RESTRICTIVE por subcuenta y ningún grant a anon/authenticated.

import type { SupabaseClient } from '@supabase/supabase-js'
import { fetchAllRows } from '@/lib/supabase/paginate'
import {
  resumenCalidad,
  type ChecklistCalidad,
  type ResumenCalidad,
  type SesionCalidad,
  type TipoSesion,
  type ValoracionCalidad,
} from './calidad'

export type FormacionOpcion = { id: string; program_name: string }

export type CargaCalidad =
  | {
      ok: true
      resumen: ResumenCalidad
      formaciones: FormacionOpcion[]
      /** `true` si alguna consulta alcanzó el tope de páginas y PUEDE faltar información. */
      truncada: boolean
    }
  | { ok: false; error: string }

type FormacionFila = { id: string; program_name: string }
type SesionFila = {
  id: string
  formation_id: string
  title: string
  kind: string
  module: string | null
  teacher: string | null
  held_at: string
  url: string | null
}

/** Carga sesiones, valoraciones y checklists de la subcuenta y calcula el resumen. */
export async function cargarCalidad(
  sb: SupabaseClient,
  tenantId: string,
  ahora: number = Date.now()
): Promise<CargaCalidad> {
  const [formacionesRes, sesionesRes, valoracionesRes, checklistsRes] = await Promise.all([
    fetchAllRows<FormacionFila>(() =>
      sb
        .from('student_formations')
        .select('id, program_name')
        .eq('tenant_id', tenantId)
        .order('program_name', { ascending: true })
        .order('id', { ascending: true })
    ),
    fetchAllRows<SesionFila>(() =>
      sb
        .from('student_sessions')
        .select('id, formation_id, title, kind, module, teacher, held_at, url')
        .eq('tenant_id', tenantId)
        .order('held_at', { ascending: false })
        .order('id', { ascending: true })
    ),
    fetchAllRows<ValoracionCalidad>(() =>
      sb
        .from('student_session_ratings')
        .select('session_id, formation_id, class_rating, teacher_rating, comment, created_at')
        .eq('tenant_id', tenantId)
        .order('created_at', { ascending: false })
    ),
    fetchAllRows<ChecklistCalidad>(() =>
      sb
        .from('student_session_quality')
        .select('session_id, audio, imagen, orden, claridad, materiales, notes, reviewed_at')
        .eq('tenant_id', tenantId)
        .order('reviewed_at', { ascending: false })
    ),
  ])

  if (formacionesRes.error || sesionesRes.error || valoracionesRes.error || checklistsRes.error) {
    return { ok: false, error: 'No se pudo cargar la calidad de clases' }
  }

  const formaciones: FormacionOpcion[] = formacionesRes.rows.map((f) => ({
    id: f.id,
    program_name: f.program_name,
  }))
  const nombrePorFormacion = new Map(formaciones.map((f) => [f.id, f.program_name]))
  const sesiones: SesionCalidad[] = sesionesRes.rows.map((s) => ({
    id: s.id,
    formation_id: s.formation_id,
    program_name: nombrePorFormacion.get(s.formation_id) ?? 'Formación',
    title: s.title,
    kind: (s.kind === 'grabada' ? 'grabada' : 'directa') as TipoSesion,
    module: s.module,
    teacher: s.teacher,
    held_at: s.held_at,
    url: s.url,
  }))

  const resumen = resumenCalidad(sesiones, valoracionesRes.rows, checklistsRes.rows, ahora)
  return {
    ok: true,
    resumen,
    formaciones,
    truncada: formacionesRes.truncated || sesionesRes.truncated || valoracionesRes.truncated || checklistsRes.truncated,
  }
}
