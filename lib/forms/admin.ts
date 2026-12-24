// Autorización y utilidades de las rutas de ADMINISTRACIÓN de formularios (requieren sesión).
// Las escrituras usan service role, así que el control de rol vive aquí y no en RLS.

import { NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { serviceClient } from './server'

const READ_ROLES = ['admin', 'director', 'manager', 'marketing', 'csm']
const WRITE_ROLES = ['admin', 'director', 'marketing']

/** Quién puede tocar una RESPUESTA (revisarla o vincularla con una ficha). Una sola lista: la leen la
 * ruta de feedback (para pintar «Asignar»), la búsqueda de fichas y el PATCH de la respuesta. */
export const ROLES_ASIGNAR_RESPUESTA = ['admin', 'director', 'manager', 'marketing'] as const

export async function authorizeForms(tenant: string, write: boolean, rolesLecturaExtra: readonly string[] = []) {
  const auth = await requireTenant(tenant)
  if ('error' in auth) return { error: auth.error }
  const allowed = write ? WRITE_ROLES : [...READ_ROLES, ...rolesLecturaExtra]
  if (!auth.role || !allowed.includes(auth.role)) {
    return { error: NextResponse.json({ error: 'No tienes permiso para esta acción' }, { status: 403 }) }
  }
  return { auth, sb: serviceClient() }
}

export function slugify(text: string): string {
  const s = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '')
  return s.length >= 3 ? s : `formulario-${s || 'nuevo'}`.slice(0, 60)
}

/**
 * El rol csm solo ve formularios de audiencia 'alumnos' (feedback): las candidaturas de empleados y
 * las cualificaciones de clientes llevan PII ajena a su trabajo. Devuelve una respuesta de error si
 * el formulario no es visible para ese rol, o null si puede continuar.
 */
export async function denyIfNotVisible(
  sb: import('@supabase/supabase-js').SupabaseClient,
  tenantId: string,
  role: string | null,
  formId: string
): Promise<NextResponse | null> {
  if (role !== 'csm') return null
  const { data, error } = await sb
    .from('forms')
    .select('audience')
    .eq('tenant_id', tenantId)
    .eq('id', formId)
    .maybeSingle()
  if (error) return NextResponse.json({ error: 'No se pudo comprobar el formulario' }, { status: 500 })
  return data?.audience === 'alumnos' ? null : NextResponse.json({ error: 'Formulario no encontrado' }, { status: 404 })
}
