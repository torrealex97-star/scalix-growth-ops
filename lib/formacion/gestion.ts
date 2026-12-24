/**
 * Quién gestiona qué formación (ficha C-13). Quien administra la subcuenta, toda. Un manager, solo los cursos
 * dirigidos a roles del departamento que dirige; el de cold calling, los de sus cold callers. El resto, ninguna.
 * Módulo puro: la API decide con él y la pantalla pinta lo que la API le dice.
 */
import { DEPARTMENT_LABELS, rolesDeDepartamento, type AppRole, type Department } from '@/lib/auth/permissions'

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
  departamentos: readonly string[] | null | undefined
}): GestionFormacion | null {
  if (p.administra) return { roles: null, ambito: null }
  if (p.rol === 'cold_calling_manager') return { roles: ['cold_caller'], ambito: 'cold calling' }
  if (p.rol !== 'manager') return null
  const deptos = DEPARTAMENTOS_DIRIGIBLES.filter((d) => p.departamentos?.includes(d))
  if (deptos.length === 0) return null
  return {
    roles: deptos.flatMap(rolesDeDepartamento),
    ambito: deptos.map((d) => DEPARTMENT_LABELS[d]).join(' y '),
  }
}

/** ¿Puede gestionar un curso con este público? Un curso compartido con otro departamento o con todo el equipo, no. */
export function puedeGestionarCurso(g: GestionFormacion, publico: readonly string[] | null | undefined): boolean {
  if (g.roles === null) return true
  const roles: readonly string[] = g.roles
  return !!publico && publico.length > 0 && publico.every((r) => roles.includes(r))
}
