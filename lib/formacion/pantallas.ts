/**
 * Pantallas de la formación: los paneles de la propia app (dashboard, CRM, comisiones…) que el admin adjunta a una
 * lección para que la persona los abra mientras la sigue. El catálogo NO es una lista nueva: sale de `NAV_PAGES`, el
 * mismo que usan el menú y el selector de permisos por página, así que una pantalla que existe en el menú se puede
 * enseñar y una que no existe no se puede inventar. Módulo puro (sin React): la API lo usa para validar y la UI para
 * pintar el selector.
 */

import { allowedPrefixesFor, DEPARTMENT_LABELS, NAV_PAGES, type Department } from '@/lib/auth/permissions'

/** Tope por lección: una lección que manda a abrir 12 pantallas ya no se sigue. Igual que el CHECK de la migración. */
export const MAX_PANTALLAS_POR_LECCION = 12

export interface PantallaFormacion {
  /** Ruta interna, relativa a la subcuenta: `/comisiones`. */
  href: string
  /** Etiqueta completa del catálogo: «CRM · Agendas». */
  label: string
  /** Etiqueta para botones: «Agendas». */
  corto: string
  depto: Department
  /** Cabecera del selector: «Ventas», «Finanzas»… */
  grupo: string
}

const cortoDe = (label: string) => {
  const i = label.lastIndexOf(' · ')
  return i >= 0 ? label.slice(i + 3) : label
}

export const PANTALLAS: readonly PantallaFormacion[] = NAV_PAGES.map((p) => ({
  href: p.href,
  label: p.label,
  corto: cortoDe(p.label),
  depto: p.dept,
  grupo: DEPARTMENT_LABELS[p.dept],
}))

const POR_HREF = new Map(PANTALLAS.map((p) => [p.href, p]))

const esPantalla = (href: unknown): href is string => typeof href === 'string' && POR_HREF.has(href)

/** Etiquetas de una ruta guardada; si el catálogo cambió, se muestra la propia ruta en vez de nada. */
export function etiquetaPantalla(href: string): { label: string; corto: string } {
  const p = POR_HREF.get(href)
  return p ? { label: p.label, corto: p.corto } : { label: href, corto: href }
}

/**
 * Público del curso → pantallas que ese público puede abrir de verdad. Sin público (todo el equipo) se ofrecen todas.
 * Un panel que el rol no puede abrir no se enseña: la persona acabaría rebotada a su inicio a mitad de la lección.
 */
export function catalogoParaRoles(roles: readonly (string | null | undefined)[]): readonly PantallaFormacion[] {
  const limpios = roles.filter((r): r is string => typeof r === 'string' && r.trim() !== '')
  if (limpios.length === 0) return PANTALLAS
  return PANTALLAS.filter((p) => limpios.some((rol) => pantallaVisibleParaRol(p.href, rol)))
}

/** Mismo criterio que el menú (`allowedPrefixesFor`): prefijo permitido, o la pantalla es padre de uno permitido. */
export function pantallaVisibleParaRol(href: string, rol: string): boolean {
  // `undefined` = sin restricción (liderazgo y roles de plataforma).
  const zonas = allowedPrefixesFor(rol as Parameters<typeof allowedPrefixesFor>[0], null, null)
  if (!zonas || zonas.length === 0) return true
  return zonas.some((z) => href.startsWith(z) || z.startsWith(href))
}

/**
 * Valida lo que llega de la API. `null` = sin pantallas (ausente, nulo o lista vacía); `'invalido'` si algo no es una
 * ruta del catálogo, hay duplicados raros, tipos que no son cadenas o se pasa del tope. Rechaza en vez de recortar en
 * silencio: un panel que desaparece sin avisar es peor que un error al guardar.
 */
export function validarPantallas(valor: unknown): string[] | null | 'invalido' {
  if (valor === undefined || valor === null) return null
  if (!Array.isArray(valor)) return 'invalido'
  if (valor.some((v) => typeof v !== 'string')) return 'invalido'
  const hrefs = [...new Set((valor as string[]).map((v) => v.trim()))]
  if (hrefs.length === 0) return null
  if (hrefs.length > MAX_PANTALLAS_POR_LECCION) return 'invalido'
  if (hrefs.some((h) => !esPantalla(h))) return 'invalido'
  return hrefs
}
