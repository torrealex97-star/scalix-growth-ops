// ACCESO A UN REGISTRO CONCRETO (cita, venta) CUANDO LA RUTA USA SERVICE-ROLE.
//
// El cliente service-role se salta el RLS: una ruta que lee/escribe «la cita X» por id solo con el filtro de subcuenta
// deja que CUALQUIER miembro (un afiliado, un editor) toque la cita o la venta de otra persona con solo conocer el id.
// Este predicado repite en servidor la regla de visibilidad del RLS (liderazgo, visibilidad de equipo o ser el setter /
// el closer de la fila) para esas rutas.

export const LIDERAZGO = ['admin', 'director', 'manager'] as const
const ROLES_COMERCIALES = ['closer', 'setter', 'cold_caller', 'cold_calling_manager'] as const

/** `cold_caller_id` es opcional: solo las citas lo llevan (las ventas no). */
export type FilaConResponsables = {
  setter_id: string | null
  closer_id: string | null
  cold_caller_id?: string | null
}

export function puedeAccederAFila(
  quien: { userId: string; role: string | null; isSuperAdmin: boolean; dataScope: string | null },
  fila: FilaConResponsables
): boolean {
  if (quien.isSuperAdmin) return true
  const rol = quien.role ?? ''
  if ((LIDERAZGO as readonly string[]).includes(rol)) return true
  if (!(ROLES_COMERCIALES as readonly string[]).includes(rol)) return false
  if (quien.dataScope === 'team') return true
  // La cita que generó un cold caller es suya aunque no figure como setter (misma regla que el RLS,
  // migración 20261110110000).
  return fila.setter_id === quien.userId || fila.closer_id === quien.userId || fila.cold_caller_id === quien.userId
}

/** Roles que pueden ver contratos ajenos (misma lista que la política `contracts_select` del RLS). */
export const ROLES_VER_CONTRATOS = ['admin', 'director', 'manager', 'gestoria', 'csm'] as const

/** Puestos que solo ven lo suyo en toda la app, tengan lo que tengan en `data_scope`. Regla del dueño (dic-2026). */
export const ROLES_SOLO_LO_SUYO: readonly string[] = ['setter', 'closer', 'affiliate']

/**
 * LA REGLA de «lo mío», la misma en pantallas y servidor: soy su setter, su closer o quien lo agendó en frío, o el
 * contacto está atribuido a mi ficha de colaboradora. Las cuatro suman: un closer con ficha ve sus cierres Y sus captados.
 *
 * `atribuidos`: contactos de su ficha (`contactosAtribuidos`), o `null` si no tiene ficha.
 */
export function esAjena(
  quien: { userId: string; role: string | null; isSuperAdmin: boolean },
  fila: Partial<FilaConResponsables> & { contact_id?: string | null },
  atribuidos: ReadonlySet<string> | null
): boolean {
  if (quien.isSuperAdmin) return false
  if (!atribuidos && !ROLES_SOLO_LO_SUYO.includes(quien.role ?? '')) return false
  if ([fila.setter_id, fila.closer_id, fila.cold_caller_id].includes(quien.userId)) return false
  return !(fila.contact_id && atribuidos?.has(fila.contact_id))
}
