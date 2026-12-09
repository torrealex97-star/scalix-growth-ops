// «TAMBIÉN CSM»: capacidad por persona (`users.also_csm`, la cambia un admin en Ajustes → Usuarios).
//
// El rol funcional es único (`users.role_id`): Daniele-tipo —closer que además hace el seguimiento de alumnos—
// no cabe en uno solo. Esto suma las rutas de Customer Success a su rol sin quitarle las de ventas.
//
// SE LEE APARTE, NO EN `requireTenant`. `requireTenant` corre en las ~158 rutas API y falla con 500 si su lectura
// de `users` falla; pedir ahí una columna nueva tumbaría TODA la API si el código llega antes que la migración.
// Aquí un fallo (columna aún inexistente, red) devuelve `false`: la capacidad extra solo AMPLÍA acceso, así que
// ante la duda se deniega.

import type { SupabaseClient } from '@supabase/supabase-js'
import { puedeGestionarAlumnos } from './permissions'

export async function leerTambienCsm(sb: SupabaseClient, userId: string): Promise<boolean> {
  const { data, error } = await sb.from('users').select('also_csm').eq('id', userId).maybeSingle()
  if (error) return false
  return !!(data as { also_csm?: boolean | null } | null)?.also_csm
}

/** ¿Puede gestionar alumnos? Solo consulta la BD si el rol por sí solo no basta. */
export async function autorizaAlumnos(sb: SupabaseClient, role: string | null | undefined, userId: string) {
  if (puedeGestionarAlumnos(role)) return true
  return leerTambienCsm(sb, userId)
}
