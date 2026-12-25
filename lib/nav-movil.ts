import type { AppRole } from '@/lib/auth/permissions'
import { NAV_SECTIONS, navHrefForRole, navItemForRole, type NavItem } from '@/lib/nav'

/**
 * Accesos de la barra inferior del móvil: lo que cada rol abre a diario (docs/superpowers/informes/roles.md).
 * Son entradas del menú de siempre; el resto sigue en «Menú».
 */
const A_DIARIO: Record<AppRole, string[]> = {
  admin: ['/dashboard', '/crm/agendas', '/ventas/registro', '/finanzas/analitica/resumen'],
  director: ['/dashboard', '/crm/agendas', '/ventas/registro', '/finanzas/analitica/resumen'],
  manager: ['/dashboard', '/crm/agendas', '/analitica/ranking', '/ventas/registro'],
  closer: ['/dashboard', '/crm/agendas', '/crm/contactos', '/ventas/registro'],
  setter: ['/dashboard', '/crm/agendas', '/crm/contactos', '/tasks'],
  triager: ['/crm/agendas', '/crm/contactos', '/llamadas', '/tasks'],
  cold_caller: ['/llamadas', '/crm/agendas', '/crm/contactos', '/tasks'],
  cold_calling_manager: ['/llamadas', '/crm/agendas', '/analitica/ranking', '/tasks'],
  affiliate: ['/dashboard', '/marketing/afiliados/afiliados', '/crm/agendas', '/comisiones'],
  marketing: ['/dashboard', '/marketing/adquisicion/campanas', '/marketing/contenido', '/funnels'],
  adscripcion: ['/dashboard', '/crm/contactos', '/funnels', '/tasks'],
  editor: ['/marketing/contenido', '/instagram/radar', '/videos-cortos', '/tasks'],
  csm: ['/dashboard', '/students', '/students/atencion', '/tasks'],
  cobros: ['/finanzas/morosidad', '/finanzas/cobros/cobros', '/crm/contactos', '/tasks'],
  gestoria: ['/finanzas/gastos-facturas/facturas', '/finanzas/gastos-facturas/gestoria', '/contratos', '/dashboard'],
}

/** Etiqueta corta cuando la del menú solo se entiende dentro de su grupo. */
const CORTA: Record<string, string> = {
  '/ventas/registro': 'Ventas',
  '/finanzas/analitica/resumen': 'Finanzas',
  '/finanzas/gastos-facturas/gestoria': 'Gestoría',
  '/instagram/radar': 'Radar',
}

/** Accesos que representan a toda su sección: en Devoluciones sigue encendido «Finanzas». */
const SECCION: Record<string, string> = {
  '/ventas/registro': '/ventas',
  '/finanzas/analitica/resumen': '/finanzas',
}

export const MAX_ACCESOS = 4

export function accesosMovil(role: AppRole, esVisible: (item: NavItem) => boolean): NavItem[] {
  const padres = NAV_SECTIONS.flatMap((s) => s.items.filter(esVisible).map((i) => navItemForRole(i, role, esVisible)))
  const todos = padres.flatMap((i) => [...(i.children ?? []).filter(esVisible), i])
  const elegidos: NavItem[] = []
  const anadir = (item: NavItem | undefined) => {
    if (!item || elegidos.length >= MAX_ACCESOS) return
    const href = navHrefForRole(item, role)
    if (!elegidos.some((e) => e.href === href)) elegidos.push({ ...item, href, label: CORTA[href] ?? item.label })
  }
  for (const href of A_DIARIO[role] ?? []) anadir(todos.find((i) => i.href === href))
  // Con «Páginas que puede ver» a medida pueden faltar: se completa con lo primero de su menú.
  for (const item of padres) anadir(item)
  return elegidos
}

/** El acceso encendido es el más concreto: Contactos no enciende también CRM. */
export function accesoActivo(accesos: NavItem[], ruta: string): string | null {
  const dentro = accesos
    .map((a) => a.href.split('?')[0])
    .filter((h) => ruta === h || ruta.startsWith(`${h}/`))
    .sort((a, b) => b.length - a.length)
  const dueno = accesos.find((a) => SECCION[a.href] && ruta.startsWith(`${SECCION[a.href]}/`))
  return dentro[0] ?? dueno?.href ?? null
}
