import type { SupabaseClient } from '@supabase/supabase-js'

// DATOS PRIVADOS DE UNA PERSONA (sueldo, fijo, meta, DNI, dirección, email personal).
//
// Viven en `user_private` (1:1 con `users`), no en `users`: `users_select` deja leer la fila ENTERA a cualquier
// miembro de la subcuenta, y un closer con alcance de equipo veía el sueldo y el DNI de sus compañeros. En
// `user_private` solo lee la propia persona y quien administra una subcuenta que comparte con ella.
//
// Los lectores NO piden estas columnas a `users`: llaman a `anexarPrivados`, que las trae de `user_private` y las
// deja en el mismo objeto (así las pantallas no cambian de forma). Si `user_private` aún no existe (migración sin
// aplicar), se vuelve a lo que traiga `users`: el código es seguro de desplegar antes o después de la migración.

export const CAMPOS_PRIVADOS = [
  'base_salary',
  'fijo_unlock_type',
  'fijo_min_sales',
  'fijo_min_revenue',
  'monthly_goal',
  'dni',
  'address',
  'personal_email',
] as const

export type CampoPrivado = (typeof CAMPOS_PRIVADOS)[number]
export type DatosPrivados = Partial<Record<CampoPrivado, string | number | null>>

const LOTE = 200
const SELECT_PRIVADOS = ['user_id', ...CAMPOS_PRIVADOS].join(',')

/** `true` si el error significa «la tabla user_private no existe todavía» (migración sin aplicar). */
export function faltaTablaPrivada(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  return (
    error.code === '42P01' ||
    error.code === 'PGRST205' ||
    (/user_private/.test(error.message ?? '') && /(does not exist|schema cache|not find)/i.test(error.message ?? ''))
  )
}

/** Trae los datos privados de varias personas y los mezcla en sus filas (los de `user_private` mandan). */
export async function anexarPrivados<T extends { id: string }>(sb: SupabaseClient, filas: readonly T[]): Promise<T[]> {
  const ids = [...new Set(filas.map((f) => f.id))]
  if (ids.length === 0) return [...filas]
  const privados = new Map<string, Record<string, unknown>>()
  for (let i = 0; i < ids.length; i += LOTE) {
    const { data, error } = await sb
      .from('user_private')
      .select(SELECT_PRIVADOS)
      .in('user_id', ids.slice(i, i + LOTE))
    if (error) {
      if (!faltaTablaPrivada(error))
        console.warn('[user_private] no se pudieron leer los datos privados:', error.message)
      return [...filas]
    }
    for (const r of (data ?? []) as unknown as Record<string, unknown>[]) privados.set(r.user_id as string, r)
  }
  return filas.map((f) => {
    const p = privados.get(f.id)
    if (!p) return f
    const mezcla: Record<string, unknown> = { ...f }
    for (const c of CAMPOS_PRIVADOS) if (c in p) mezcla[c] = p[c]
    return mezcla as T
  })
}

/**
 * Guarda datos privados de una persona (solo los campos que vengan). Si `user_private` no existe todavía, los
 * escribe en `users` como hasta ahora, para que guardar nunca falle por el orden del despliegue.
 */
export async function guardarPrivados(
  sb: SupabaseClient,
  userId: string,
  datos: DatosPrivados
): Promise<{ error: { message: string } | null }> {
  const campos = Object.keys(datos).filter((k) => (CAMPOS_PRIVADOS as readonly string[]).includes(k))
  if (campos.length === 0) return { error: null }
  const limpio: Record<string, unknown> = {}
  for (const k of campos) limpio[k] = (datos as Record<string, unknown>)[k]
  const { error } = await sb
    .from('user_private')
    .upsert({ user_id: userId, ...limpio, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
  if (!error) return { error: null }
  if (faltaTablaPrivada(error)) {
    const { error: errLegado } = await sb.from('users').update(limpio).eq('id', userId)
    if (errLegado) return { error: { message: errLegado.message } }
    return { error: null }
  }
  return { error: { message: error.message } }
}
