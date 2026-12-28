/**
 * Quién gestiona qué formación (ficha C-13). Quien administra la subcuenta y un manager, toda la de la
 * subcuenta: elige en cada curso qué roles lo ven. El manager de cold calling, solo los de sus cold callers.
 * El resto, ninguna. Módulo puro: la API decide con él y la pantalla pinta lo que la API le dice.
 */
import type { AppRole, Department } from '@/lib/auth/permissions'

export type GestionFormacion = {
  /** Roles cuyos cursos puede crear, editar y borrar. `null` = todos, incluidos los de «todo el equipo». */
  roles: AppRole[] | null
  /** Qué se está gestionando, para decirlo en la pantalla. `null` = toda la subcuenta. */
  ambito: string | null
}

/** Departamentos que un manager puede dirigir. «Sistema» es de administración. */
export const DEPARTAMENTOS_DIRIGIBLES: readonly Department[] = ['ventas', 'marketing', 'producto', 'finanzas']

export function gestionFormacion(p: {
  administra: boolean
  rol: string | null
  /** Se conserva por compatibilidad de llamada; el manager ya no depende de su departamento. */
  departamentos?: readonly string[] | null | undefined
}): GestionFormacion | null {
  if (p.administra) return { roles: null, ambito: null }
  if (p.rol === 'cold_calling_manager') return { roles: ['cold_caller'], ambito: 'cold calling' }
  // Un manager gestiona toda la formación de la subcuenta y elige los roles que la ven, igual que admin.
  if (p.rol === 'manager') return { roles: null, ambito: null }
  return null
}

/** ¿Puede gestionar un curso con este público? Un manager de cold calling, solo los de sus cold callers. */
export function puedeGestionarCurso(g: GestionFormacion, publico: readonly string[] | null | undefined): boolean {
  if (g.roles === null) return true
  const roles: readonly string[] = g.roles
  return !!publico && publico.length > 0 && publico.every((r) => roles.includes(r))
}
