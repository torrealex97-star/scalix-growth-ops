// Acceso de servidor a la ficha del alumno y su hub (Producto P1).
// Cliente service-role: TODA consulta filtra por `tenant_id` explícitamente. Las tablas tienen
// además RLS RESTRICTIVE por subcuenta y ningún grant a anon/authenticated.

import { createClient } from '@supabase/supabase-js'
import { hubVisible, type Plataforma } from './formaciones'

export function servicioFormaciones() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
}

export type Relacion<T> = T | T[] | null | undefined

/** Supabase devuelve objeto o array según la relación; aquí se normaliza sin asumir la forma. */
export function primero<T>(valor: Relacion<T>): T | null {
  if (Array.isArray(valor)) return valor[0] ?? null
  return valor ?? null
}

export const CAMPOS_FORMACION =
  'id, tenant_id, sale_id, program_name, edition, cohort, start_date, source_platform, access_url, access_active, hub_token, created_at, updated_at, sales!inner(id, tenant_id, status, course_access_granted_at, course_access_revoked_at, contacts!inner(id, full_name, email, tenant_id), products!inner(name, tenant_id))'

export type FormacionCruda = {
  id: string
  tenant_id: string
  sale_id: string
  program_name: string
  edition: string | null
  cohort: string | null
  start_date: string | null
  source_platform: Plataforma
  access_url: string | null
  access_active: boolean
  hub_token: string
  created_at: string
  updated_at: string
  sales?: Relacion<{
    id: string
    tenant_id: string
    status: string | null
    course_access_granted_at: string | null
    course_access_revoked_at: string | null
    contacts?: Relacion<{ id: string; full_name: string | null; email: string | null; tenant_id: string }>
    products?: Relacion<{ name: string | null; tenant_id: string }>
  }>
}

export type FormacionApi = {
  id: string
  sale_id: string
  program_name: string
  edition: string | null
  cohort: string | null
  start_date: string | null
  source_platform: Plataforma
  access_url: string | null
  access_active: boolean
  hub_token: string
  hub_visible: boolean
  created_at: string
  updated_at: string
  alumno: {
    contacto_id: string | null
    nombre: string
    email: string | null
    producto: string | null
    venta_estado: string | null
  }
}

/** Mapea una formación para la pantalla de gestión (incluye el token privado: solo va a usuarios autorizados). */
export function mapearFormacion(f: FormacionCruda): FormacionApi {
  const ventaRaw = primero(f.sales)
  const venta = ventaRaw && ventaRaw.tenant_id === f.tenant_id ? ventaRaw : null
  const contactoRaw = primero(venta?.contacts)
  const contacto = contactoRaw && contactoRaw.tenant_id === f.tenant_id ? contactoRaw : null
  const productoRaw = primero(venta?.products)
  const producto = productoRaw && productoRaw.tenant_id === f.tenant_id ? productoRaw : null
  return {
    id: f.id,
    sale_id: f.sale_id,
    program_name: f.program_name,
    edition: f.edition,
    cohort: f.cohort,
    start_date: f.start_date,
    source_platform: f.source_platform,
    access_url: f.access_url,
    access_active: f.access_active,
    hub_token: f.hub_token,
    hub_visible: hubVisible(
      { accessActive: f.access_active },
      {
        status: venta?.status ?? null,
        courseAccessGrantedAt: venta?.course_access_granted_at ?? null,
        courseAccessRevokedAt: venta?.course_access_revoked_at ?? null,
      }
    ),
    created_at: f.created_at,
    updated_at: f.updated_at,
    alumno: {
      contacto_id: contacto?.id ?? null,
      nombre: contacto?.full_name?.trim() || 'Cliente sin nombre',
      email: contacto?.email ?? null,
      producto: producto?.name ?? null,
      venta_estado: venta?.status ?? null,
    },
  }
}
