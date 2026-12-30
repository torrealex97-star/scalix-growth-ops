import { LEGACY_MARKETING_ROUTES } from '@/lib/marketing-navigation'

export type AppRole =
  | 'admin'
  | 'director'
  | 'manager'
  | 'setter'
  | 'closer'
  | 'triager'
  | 'cold_caller'
  | 'cold_calling_manager'
  | 'affiliate'
  | 'marketing'
  | 'adscripcion'
  | 'editor'
  | 'csm'
  | 'cobros'
  | 'gestoria'

export type Department = 'ventas' | 'marketing' | 'producto' | 'finanzas' | 'sistema'

export const DEPARTMENT_LABELS: Record<Department, string> = {
  ventas: 'Ventas',
  marketing: 'Marketing',
  producto: 'Producto / Clientes',
  finanzas: 'Finanzas',
  sistema: 'Sistema',
}

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: 'Administrador',
  director: 'Director',
  manager: 'Manager',
  setter: 'Setter',
  closer: 'Closer',
  triager: 'Triager',
  cold_caller: 'Cold Caller',
  cold_calling_manager: 'Manager de Cold Calling',
  affiliate: 'Colaborador',
  marketing: 'Marketing',
  adscripcion: 'Adscripción',
  editor: 'Editor',
  csm: 'Customer Success',
  cobros: 'Cobros / Morosidad',
  gestoria: 'Gestoría',
}

export const ROLE_COLORS: Record<AppRole, string> = {
  admin: 'bg-brand-500/20 text-brand-400 border-brand-500/30',
  director: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  manager: 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30',
  setter: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  closer: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  triager: 'bg-yellow-500/20 text-yellow-400 border-yellow-500/30',
  cold_caller: 'bg-lime-500/20 text-lime-400 border-lime-500/30',
  cold_calling_manager: 'bg-green-500/20 text-green-400 border-green-500/30',
  affiliate: 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30',
  marketing: 'bg-orange-500/20 text-orange-400 border-orange-500/30',
  adscripcion: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30',
  editor: 'bg-pink-500/20 text-pink-400 border-pink-500/30',
  csm: 'bg-teal-500/20 text-teal-400 border-teal-500/30',
  cobros: 'bg-rose-500/20 text-rose-400 border-rose-500/30',
  gestoria: 'bg-slate-500/20 text-slate-300 border-slate-500/30',
}

// Roles con visión global (liderazgo)
const LEADERSHIP: AppRole[] = ['admin', 'director', 'manager']
export const isLeadership = (role: AppRole) => LEADERSHIP.includes(role)

// ---- Departamentos que cada rol puede ver ----
const ROLE_DEPARTMENTS: Record<AppRole, Department[]> = {
  admin: ['ventas', 'marketing', 'producto', 'finanzas', 'sistema'],
  director: ['ventas', 'marketing', 'producto', 'finanzas', 'sistema'],
  manager: ['ventas', 'marketing', 'producto', 'finanzas'],
  setter: ['ventas'],
  closer: ['ventas'],
  triager: ['ventas'],
  cold_caller: ['ventas'],
  // Supervisa cold calling. NO es liderazgo (`isLeadership`): no recibe finanzas, ni comisiones
  // ajenas fuera de su panel, ni administración.
  cold_calling_manager: ['ventas'],
  affiliate: ['ventas'],
  marketing: ['marketing'],
  adscripcion: ['marketing'],
  editor: ['marketing'],
  csm: ['producto'],
  cobros: ['finanzas'],
  gestoria: ['finanzas'],
}

/** Roles que trabajan en un único departamento, este. Dirección y manager, que abarcan varios, no cuentan. */
export const rolesDeDepartamento = (dept: Department): AppRole[] =>
  (Object.keys(ROLE_DEPARTMENTS) as AppRole[]).filter(
    (r) => ROLE_DEPARTMENTS[r].length === 1 && ROLE_DEPARTMENTS[r][0] === dept
  )

/**
 * `users.dept_overrides` como límite de pantallas. En un MANAGER no lo es: ahí dice qué departamento dirige (para
 * gestionar su formación) y asignárselo no puede quitarle pantallas del menú.
 */
export const departamentosComoZonas = (role: AppRole, deptOverrides?: string[] | null): string[] | null =>
  role === 'manager' ? null : (deptOverrides ?? null)

// Prefijos de ruta por departamento (para acceso configurable por usuario)
const DEPARTMENT_PREFIXES: Record<Department, string[]> = {
  // '/llamadas' (lista de la cold caller) y '/cold-calling' (panel del manager) cuelgan de ventas.
  ventas: ['/crm', '/ventas', '/analitica', '/comisiones', '/recursos', '/tasks', '/llamadas', '/cold-calling'],
  // '/marketing/afiliados' se añade aquí porque Afiliados se movió a Marketing (antes vivía
  // bajo el departamento 'finanzas', ver DEPARTMENT_PREFIXES.finanzas más abajo).
  // '/funnels' cuelga de marketing porque es una vista de captación (impresiones, visitas, leads),
  // aunque sus últimas etapas sean de ventas. Sin registrarlo aquí, el filtro del menú lo
  // escondería para TODOS los roles: `inZones` exige que la ruta case con algún prefijo.
  marketing: [
    '/marketing/adquisicion',
    '/marketing/afiliados',
    '/marketing/contenido',
    '/marketing/formularios',
    '/instagram',
    '/videos-cortos',
    '/long-form',
    '/setting-ai',
    '/conversaciones',
    '/funnels',
    // Panel de lanzamientos: el calendario/activo vive por subcuenta y el webhook de GHL apunta
    // leads al lanzamiento abierto. Sin prefijo, el filtro del menú lo escondería para todos.
    '/lanzamiento',
  ],
  producto: [
    '/students',
    '/students/atencion',
    '/students/calidad',
    '/students/gamificacion',
    '/students/resenas',
    '/students/kpis',
    '/drops',
    '/contratos',
  ],
  // '/dashboard' y '/unit-economics' viven aquí porque la sección "Dirección" se disolvió: sus
  // páginas (Cohortes, I&G) ya viven bajo /finanzas/analitica, y el resto de KPIs generales de
  // liderazgo (Dashboard, Unit Economics) se agrupan con Finanzas a efectos de permisos.
  finanzas: ['/finanzas', '/dashboard', '/unit-economics'],
  // '/kpi' (Formularios KPI) faltaba: la entrada existía en el menú de Configuración pero no casaba
  // con ningún prefijo, así que el filtro la escondía del sidebar para TODOS los roles. Se llegaba
  // solo por la tarjeta de la rejilla de Configuración, que no pasa por este filtro — por eso no se
  // notó. Lo detectó el test de tests/funnels-section.test.mjs.
  sistema: [
    '/actividad',
    '/audit',
    '/settings',
    '/contratos/equipo',
    '/contratos/plantillas',
    '/kpi',
    '/automatizaciones',
  ],
}

// Catálogo de páginas navegables agrupadas por departamento. Es la fuente para el selector de
// visibilidad página-a-página (on/off individual) y para filtrar el menú.
export const NAV_PAGES: { href: string; label: string; dept: Department }[] = [
  { href: '/dashboard', label: 'Dashboard', dept: 'finanzas' },
  { href: '/unit-economics', label: 'Unit Economics', dept: 'finanzas' },
  { href: '/crm/contactos', label: 'CRM · Contactos', dept: 'ventas' },
  { href: '/crm/agendas', label: 'CRM · Agendas', dept: 'ventas' },
  { href: '/crm/seguimiento', label: 'CRM · Seguimiento', dept: 'ventas' },
  { href: '/crm/fathom-revision', label: 'CRM · Llamadas sin atribuir', dept: 'ventas' },
  { href: '/ventas/registro', label: 'Ventas & Cobros · Registro', dept: 'ventas' },
  { href: '/ventas/pagos', label: 'Ventas & Cobros · Cobros', dept: 'ventas' },
  { href: '/ventas/reservas', label: 'Ventas & Cobros · Reservas', dept: 'ventas' },
  { href: '/analitica/embudo', label: 'Analítica · Embudo', dept: 'ventas' },
  { href: '/analitica/ranking', label: 'Analítica · Ranking', dept: 'ventas' },
  { href: '/analitica/actividad', label: 'Analítica · Actividad (+ KPI diario)', dept: 'ventas' },
  { href: '/comisiones', label: 'Comisiones', dept: 'ventas' },
  { href: '/llamadas', label: 'Llamadas', dept: 'ventas' },
  { href: '/cold-calling', label: 'Llamadas · panel del equipo', dept: 'ventas' },
  { href: '/tasks', label: 'Tareas', dept: 'ventas' },
  { href: '/recursos/enlaces', label: 'Recursos de venta · Enlaces', dept: 'ventas' },
  { href: '/recursos/biblioteca', label: 'Recursos de venta · Biblioteca', dept: 'ventas' },
  { href: '/recursos/testimonios', label: 'Recursos de venta · Testimonios', dept: 'ventas' },
  { href: '/recursos/grabaciones', label: 'Recursos de venta · Grabaciones', dept: 'ventas' },
  { href: '/recursos/contratos-producto', label: 'Recursos de venta · Contratos de producto', dept: 'ventas' },
  { href: '/funnels', label: 'Funnels', dept: 'marketing' },
  { href: '/lanzamiento', label: 'Lanzamientos', dept: 'marketing' },
  { href: '/marketing/adquisicion/campanas', label: 'Adquisición · Campañas', dept: 'marketing' },
  { href: '/marketing/adquisicion/atribucion', label: 'Adquisición · Atribución', dept: 'marketing' },
  { href: '/marketing/adquisicion/vsl', label: 'Adquisición · VSL', dept: 'marketing' },
  { href: '/marketing/adquisicion/funnel-eventos', label: 'Adquisición · Funnel por eventos', dept: 'marketing' },
  { href: '/marketing/adquisicion/trafico-web', label: 'Adquisición · Tráfico web', dept: 'marketing' },
  { href: '/instagram', label: 'Instagram · Rendimiento', dept: 'marketing' },
  { href: '/instagram/radar', label: 'Instagram · Radar de contenido', dept: 'marketing' },
  { href: '/instagram/carruseles', label: 'Instagram · Carruseles y Flyers', dept: 'marketing' },
  { href: '/videos-cortos', label: 'Vídeos cortos · Rendimiento', dept: 'marketing' },
  { href: '/videos-cortos/estilo', label: 'Vídeos cortos · Mi estilo', dept: 'marketing' },
  { href: '/videos-cortos/youtube', label: 'Vídeos cortos · Shorts en YouTube', dept: 'marketing' },
  { href: '/videos-cortos/hooks', label: 'Vídeos cortos · Probar hooks', dept: 'marketing' },
  { href: '/long-form', label: 'Long form · Rendimiento', dept: 'marketing' },
  { href: '/long-form/titulos', label: 'Long form · Título y miniatura', dept: 'marketing' },
  { href: '/long-form/hooks', label: 'Long form · Probar hooks', dept: 'marketing' },
  { href: '/marketing/contenido', label: 'Contenido', dept: 'marketing' },
  { href: '/marketing/formularios', label: 'Formularios', dept: 'marketing' },
  { href: '/marketing/formularios/plantillas', label: 'Formularios · Plantillas', dept: 'marketing' },
  { href: '/setting-ai', label: 'Setting AI', dept: 'marketing' },
  { href: '/conversaciones', label: 'Conversaciones', dept: 'marketing' },
  { href: '/students', label: 'Clientes', dept: 'producto' },
  { href: '/students/formaciones', label: 'Formaciones y hubs', dept: 'producto' },
  { href: '/students/atencion', label: 'Atención de clientes', dept: 'producto' },
  { href: '/students/calidad', label: 'Calidad de clases', dept: 'producto' },
  { href: '/students/resenas', label: 'Reseñas y referidos', dept: 'producto' },
  { href: '/students/gamificacion', label: 'Gamificación', dept: 'producto' },
  { href: '/students/kpis', label: 'KPIs por cohorte', dept: 'producto' },
  { href: '/students/feedback', label: 'Feedback de clientes', dept: 'producto' },
  { href: '/students/feedback/profesores', label: 'Feedback · Profesores', dept: 'producto' },
  { href: '/students/feedback/respuestas', label: 'Feedback · Respuestas', dept: 'producto' },
  { href: '/drops', label: 'Cancelaciones', dept: 'producto' },
  { href: '/contratos', label: 'Contratos', dept: 'producto' },
  { href: '/finanzas/analitica/resumen', label: 'Analítica financiera · Resumen', dept: 'finanzas' },
  { href: '/finanzas/analitica/proyeccion', label: 'Analítica financiera · Proyección de caja', dept: 'finanzas' },
  { href: '/finanzas/analitica/pnl', label: 'Analítica financiera · I&G (P&L)', dept: 'finanzas' },
  { href: '/finanzas/analitica/cohortes', label: 'Analítica financiera · Cohortes', dept: 'finanzas' },
  { href: '/finanzas/gastos-facturas/gastos', label: 'Gastos & Facturas · Gastos', dept: 'finanzas' },
  { href: '/finanzas/gastos-facturas/facturas', label: 'Gastos & Facturas · Facturas', dept: 'finanzas' },
  { href: '/finanzas/gastos-facturas/gestoria', label: 'Gastos & Facturas · Export gestoría', dept: 'finanzas' },
  { href: '/finanzas/cobros/cobros', label: 'Cobros & Conciliación · Cobros', dept: 'finanzas' },
  { href: '/finanzas/cobros/devoluciones', label: 'Cobros & Conciliación · Devoluciones', dept: 'finanzas' },
  { href: '/finanzas/cobros/conciliacion', label: 'Cobros & Conciliación · Conciliación', dept: 'finanzas' },
  { href: '/finanzas/morosidad', label: 'Morosidad', dept: 'finanzas' },
  { href: '/marketing/afiliados/afiliados', label: 'Colaboradores · Gestión', dept: 'marketing' },
  { href: '/marketing/afiliados/campanas', label: 'Colaboradores · Campañas', dept: 'marketing' },
  { href: '/marketing/afiliados/buscar', label: 'Colaboradores · Búsqueda', dept: 'marketing' },
  { href: '/contratos/equipo', label: 'Contratos de equipo (confidencial)', dept: 'sistema' },
  { href: '/contratos/plantillas', label: 'Plantillas de contratos', dept: 'sistema' },
  { href: '/actividad', label: 'Actividad', dept: 'sistema' },
  { href: '/automatizaciones', label: 'Automatizaciones', dept: 'sistema' },
  { href: '/audit', label: 'Auditoría', dept: 'sistema' },
  { href: '/settings', label: 'Configuración', dept: 'sistema' },
  { href: '/settings/data-health', label: 'Data Health', dept: 'sistema' },
]

const normalizeAllowedPrefixes = (prefixes: string[]) =>
  prefixes.map((prefix) => {
    // Competencia ahora vive como una vista URL-backed dentro del Radar. Conservamos los overrides
    // históricos para que un usuario no pierda acceso al seguir un enlace guardado tras la fusión.
    if (prefix === '/instagram/competencia') return '/instagram/radar'
    return (LEGACY_MARKETING_ROUTES[prefix] ?? prefix).split('?')[0]
  })

// Prefijos permitidos para un usuario. Prioridad:
//   1) page_overrides → lista EXPLÍCITA de páginas (on/off una a una)
//   2) dept_overrides → todas las páginas de esos departamentos
//   3) por rol (undefined = liderazgo, sin restricción)
/** Roles con dashboard personal (inicio propio). Siempre pueden entrar a /dashboard. */
/** Pantallas a las que entra cualquier miembro del equipo, con o sin permisos a medida. */
export const PREFIJOS_UNIVERSALES: readonly string[] = ['/formacion']

const RUTA_CONTRATOS_ALUMNOS = '/contratos'

const PERSONAL_HOME_ROLES: ReadonlySet<AppRole> = new Set<AppRole>(['setter', 'closer', 'affiliate'])

/**
 * «También CSM»: una persona con rol funcional de ventas (p. ej. closer) que además hace el seguimiento de alumnos.
 * El rol funcional es único por persona, así que esto va aparte (`users.also_csm`, solo lo cambia un admin). Suma
 * las pantallas de Customer Success a las que ya tiene; no quita ninguna.
 */
export function allowedPrefixesFor(
  role: AppRole,
  deptOverrides?: string[] | null,
  pageOverrides?: string[] | null,
  tambienCsm = false
): string[] | undefined {
  const base = prefijosBase(role, deptOverrides, pageOverrides)
  if (!tambienCsm || !base || base.length === 0) return base
  // Sin Contratos: la base de datos los entrega por rol, y a un closer que «también es CSM» le saldría vacío.
  const deCsm = (ROLE_ALLOWED_PREFIXES.csm ?? []).filter((p) => p !== RUTA_CONTRATOS_ALUMNOS)
  return Array.from(new Set([...base, ...normalizeAllowedPrefixes(deCsm)]))
}

/** ¿Puede ver y mover el seguimiento de alumnos? Rol de gestión o capacidad «también CSM». */
export const ROLES_GESTION_ALUMNOS: readonly string[] = ['admin', 'director', 'manager', 'csm']
export const puedeGestionarAlumnos = (role: string | null | undefined, tambienCsm = false) =>
  tambienCsm || ROLES_GESTION_ALUMNOS.includes(role ?? '')

function prefijosBase(
  role: AppRole,
  deptOverrides?: string[] | null,
  pageOverrides?: string[] | null
): string[] | undefined {
  // El DASHBOARD PERSONAL es la pantalla de inicio de cada miembro (sus llamadas, lo que le falta por
  // marcar, sus ventas): no depende de una lista de páginas a medida. Antes, un closer con
  // `page_overrides` que no incluía /dashboard se quedaba sin ella y sin saber por qué.
  const inicio = PERSONAL_HOME_ROLES.has(role) ? ['/dashboard'] : []
  // Las pantallas UNIVERSALES (Formación: SOPs y vídeos de cómo proceder en cada rol) van SIEMPRE AL FINAL. El
  // layout redirige a `zones[0]` cuando la ruta no está permitida, así que añadirlas delante cambiaría a dónde
  // se manda a la persona (a Formación en vez de a su inicio).
  const ajustes = ajustesDePersona(role, pageOverrides)
  if (ajustes) {
    const panel = (ROLE_ALLOWED_PREFIXES[role] ?? []).filter((p) => !ajustes.ocultas.includes(p))
    // El inicio va primero: el layout manda a la primera zona a quien abre una pantalla que no es suya.
    return normalizeAllowedPrefixes(
      Array.from(new Set([...inicio, ...panel, ...ajustes.anadidas, ...PREFIJOS_UNIVERSALES]))
    )
  }
  if (pageOverrides && pageOverrides.length > 0)
    return normalizeAllowedPrefixes([
      // Las llamadas sin atribuir no son de nadie todavía: una lista guardada antes no se las devuelve.
      ...pageOverrides.filter((p) => !(PERSONAL_HOME_ROLES.has(role) && p === '/crm/fathom-revision')),
      ...inicio,
      ...PREFIJOS_UNIVERSALES,
    ])
  const zonasDept = departamentosComoZonas(role, deptOverrides)
  if (zonasDept && zonasDept.length > 0) {
    const set = new Set<string>(inicio)
    for (const d of zonasDept) (DEPARTMENT_PREFIXES[d as Department] || []).forEach((p) => set.add(p))
    PREFIJOS_UNIVERSALES.forEach((p) => set.add(p))
    return normalizeAllowedPrefixes(Array.from(set))
  }
  const rolePrefixes = ROLE_ALLOWED_PREFIXES[role]
  return rolePrefixes ? normalizeAllowedPrefixes([...rolePrefixes, ...PREFIJOS_UNIVERSALES]) : undefined
}

/**
 * PANEL DEL PUESTO + AÑADIDAS − OCULTAS.
 *
 * `users.page_overrides` guardaba la lista ENTERA de pantallas de una persona. Quien la tenía se quedaba con el menú del
 * día en que se guardó: quitarle algo a su puesto no le llegaba. En los puestos con panel se guarda solo la diferencia
 * (`+/ruta`, `-/ruta`) y lo demás sigue al puesto.
 *
 * Las listas antiguas se traducen al leerlas, sin tocar la base de datos: se comparan con lo que daba el puesto entonces
 * (`PANEL_ANTERIOR`). Lo que sobra lo añadió alguien a propósito; lo que falta, lo quitó.
 */
const PANEL_ANTERIOR: Partial<Record<AppRole, readonly string[]>> = {
  setter: [
    '/crm/contactos',
    '/crm/agendas',
    '/crm/seguimiento',
    '/crm/fathom-revision',
    '/ventas/registro',
    '/ventas/pagos',
    '/ventas/reservas',
    '/analitica/embudo',
    '/analitica/ranking',
    '/analitica/actividad',
    '/comisiones',
    '/tasks',
    '/recursos/enlaces',
    '/recursos/biblioteca',
    '/recursos/testimonios',
    '/setting-ai',
    '/conversaciones',
  ],
}

/** ¿El puesto tiene panel propio? Entonces de cada persona solo se guarda la diferencia. */
export const tienePanel = (role: AppRole) => role in PANEL_ANTERIOR

export type AjustesPersona = { anadidas: string[]; ocultas: string[] }

/** Lo añadido y lo oculto a una persona. `null`: sin ajustes, o un puesto que todavía guarda la lista entera. */
export function ajustesDePersona(role: AppRole, pageOverrides?: readonly string[] | null): AjustesPersona | null {
  const anterior = PANEL_ANTERIOR[role]
  if (!pageOverrides?.length || !anterior) return null
  if (pageOverrides.some((p) => /^[+-]\//.test(p)))
    return {
      anadidas: pageOverrides.filter((p) => p.startsWith('+/')).map((p) => p.slice(1)),
      ocultas: pageOverrides.filter((p) => p.startsWith('-/')).map((p) => p.slice(1)),
    }
  return {
    anadidas: pageOverrides.filter((p) => p !== '/dashboard' && !anterior.includes(p)),
    ocultas: anterior.filter((p) => !pageOverrides.includes(p)),
  }
}

/** Páginas del catálogo que ve una persona: su puesto con sus ajustes. Es lo que sale marcado en Usuarios. */
export function paginasDePersona(role: AppRole, pageOverrides: readonly string[]): string[] {
  const ajustes = ajustesDePersona(role, pageOverrides)
  if (!ajustes) return [...pageOverrides]
  return Array.from(new Set([...paginasPorDefectoDeRol(role), ...ajustes.anadidas])).filter(
    (p) => !ajustes.ocultas.includes(p)
  )
}

const hasDepartment = (role: AppRole, dept: Department) => ROLE_DEPARTMENTS[role]?.includes(dept) ?? false

// ---- Rutas permitidas por rol (para acotar el acceso en el layout) ----
// Los roles de liderazgo (admin/director/manager) no tienen restricción (undefined).
// NOTA sobre la reorganización de Ventas/Marketing (sept 2026): varias páginas antes sueltas se
// fusionaron en pantallas con pestañas bajo un prefijo común (/crm, /ventas, /analitica, /recursos,
// /marketing, /instagram). Cuando un rol tenía acceso a TODAS las páginas de un grupo, se le da el
// prefijo completo del grupo. Cuando solo tenía acceso a ALGUNAS (p.ej. cobros solo veía Pipeline de
// pagos, no Registro/Reservas), se usa el sub-prefijo exacto de esa pestaña para no ampliar el acceso
// más allá de lo que ya tenía. `/analitica/actividad` alberga ahora también el modal de KPI Diario,
// así que cualquier rol que antes pudiera enviar su KPI (setter/closer/triager/cold_caller) necesita
// ese sub-prefijo aunque antes no viera la propia página de Prospección.
const ROLE_ALLOWED_PREFIXES: Partial<Record<AppRole, string[]>> = {
  // Panel de setter (plan `2026-12-28-paneles-por-puesto`): sus conversaciones, sus agendas y su dinero, cobros y
  // reservas de sus leads incluidos. Sin llamadas sin atribuir ni embudo y ranking del equipo. `/analitica/actividad` es su KPI diario.
  setter: [
    '/dashboard',
    '/conversaciones',
    '/crm/agendas',
    '/crm/seguimiento',
    '/crm/contactos',
    '/ventas/registro',
    '/ventas/pagos',
    '/ventas/reservas',
    '/comisiones',
    '/analitica/actividad',
    '/tasks',
    '/recursos/enlaces',
    '/recursos/biblioteca',
    '/recursos/testimonios',
    // Captar colaboradoras: solo el buscador y su pipeline (sin Gestión ni Campañas: llevan ganancias y comisiones).
    '/marketing/afiliados/buscar',
  ],
  closer: ['/dashboard', '/crm', '/ventas', '/analitica', '/comisiones', '/tasks', '/recursos'],
  triager: ['/crm', '/analitica', '/tasks', '/recursos/testimonios'],
  // '/llamadas' va PRIMERO: es su pantalla de inicio (el layout manda al primer prefijo permitido).
  // '/comisiones' se abre porque la página ya le sirve SUS filas (autoservicio + RLS por user_id);
  // antes la contemplaba en código pero el menú y este listado se lo impedían.
  cold_caller: [
    '/llamadas',
    '/crm',
    '/analitica',
    '/comisiones',
    '/tasks',
    '/recursos/enlaces',
    '/recursos/biblioteca',
    '/recursos/testimonios',
  ],
  // Su panel primero. '/llamadas' para abrir la lista de una cold caller en solo lectura. Sin
  // '/comisiones' (el dinero del equipo lo ve en su panel) ni '/ventas'.
  cold_calling_manager: [
    '/cold-calling',
    '/llamadas',
    '/crm',
    '/analitica',
    '/tasks',
    '/recursos/enlaces',
    '/recursos/biblioteca',
    '/recursos/testimonios',
  ],
  affiliate: [
    '/dashboard', // comisiones, facturas, previsión y embudo del mes viven aquí
    '/marketing/afiliados',
    '/recursos/enlaces',
    '/tasks',
    // SOLO lo atribuido a ella: cada pantalla filtra por contactIdsDeScope (contactos, agendas, seguimiento,
    // registro, pagos y reservas). Sin /analitica ni /comisiones: el dashboard ya lo resume.
    '/crm',
    '/ventas',
  ],
  // gestoria antes veía el prefijo completo '/finanzas' (dashboard) + '/facturas' + '/gestoria' +
  // '/pnl' sueltos — ninguno de esos daba acceso a Gastos/Cobros/Devoluciones/Morosidad, así que al
  // anidar todo bajo /finanzas se usan sub-prefijos precisos para no ampliar su acceso.
  gestoria: [
    '/finanzas/analitica/resumen',
    '/finanzas/gastos-facturas/facturas',
    '/finanzas/gastos-facturas/gestoria',
    '/finanzas/analitica/pnl',
  ],
  // Data Health usa una ruta propia para no abrir el resto de /settings.
  // Adscripción y Editor conservan solo las pestañas a las que ya tenían acceso antes del cambio.
  marketing: [
    '/marketing/adquisicion',
    '/marketing/contenido',
    '/marketing/formularios',
    '/instagram',
    '/videos-cortos',
    '/long-form',
    '/settings/data-health',
    '/setting-ai',
    '/conversaciones',
    '/recursos/testimonios',
    // Al final: el layout manda a la primera zona, y su inicio sigue siendo Adquisición. Lanzamientos lo ve en
    // solo lectura: gestionarlo sigue siendo de dirección (`puedeGestionarLanzamiento`).
    '/funnels',
    '/lanzamiento',
  ],
  adscripcion: ['/marketing/adquisicion/campanas', '/marketing/adquisicion/atribucion', '/settings/data-health'],
  editor: [
    '/instagram',
    '/videos-cortos',
    '/long-form',
    '/marketing/contenido',
    '/marketing/adquisicion/vsl',
    '/recursos/testimonios',
  ],
  csm: [
    '/students',
    '/automatizaciones',
    '/students/atencion',
    '/students/calidad',
    '/students/gamificacion',
    '/students/resenas',
    '/students/kpis',
    '/drops',
    // Solo los de alumno. '/contratos/equipo' y '/contratos/plantillas' cuelgan de este prefijo, pero el layout las
    // reserva a liderazgo y la base de datos no entrega contratos de equipo a este rol.
    RUTA_CONTRATOS_ALUMNOS,
    '/recursos/testimonios',
  ],
  // cobros ganó acceso a la pestaña Conciliación (antes inexistente): cotejar SUS PROPIOS cobros
  // contra Stripe/seQura/transferencias es una extensión directa de gestionar Cobros, no un área
  // administrativa nueva — no gana Devoluciones, que siempre fue solo-liderazgo.
  cobros: ['/finanzas/morosidad', '/finanzas/cobros/cobros', '/finanzas/cobros/conciliacion', '/ventas/pagos'],
}

// NOTA DE NOMENCLATURA: "Colaborador" es el nombre visible del rol affiliate
// (migración Colaboradores 2026-09). Los identificadores internos
// (affiliate_id, affiliate_code, participant_type 'affiliate' legacy, rutas
// /marketing/afiliados) NO se renombran destructivamente: la UI habla de
// "Colaborador" y el modelo interno queda estable. El participant_type
// 'collaborator' nuevo convive con el 'affiliate' histórico (mismo motor).
export const PERMISSIONS = {
  // --- Ventas ---
  canViewAllSales: (role: AppRole) => isLeadership(role),
  canCreateSale: (role: AppRole) => ['admin', 'director', 'closer', 'setter'].includes(role),
  canEditSale: (role: AppRole) => ['admin', 'director'].includes(role),
  canViewContacts: (role: AppRole) => hasDepartment(role, 'ventas') || isLeadership(role),
  canViewAppointments: (role: AppRole) => hasDepartment(role, 'ventas') || isLeadership(role),
  canViewPipeline: (role: AppRole) => hasDepartment(role, 'ventas') || isLeadership(role),
  canViewPaymentPipeline: (role: AppRole) =>
    ['admin', 'director', 'manager', 'closer', 'setter', 'cobros'].includes(role),

  // --- Finanzas ---
  canRegisterCollection: (role: AppRole) => ['admin', 'director'].includes(role),
  canRegisterRefund: (role: AppRole) => ['admin', 'director'].includes(role),
  canViewCollections: (role: AppRole) => isLeadership(role),
  canViewRefunds: (role: AppRole) => isLeadership(role),
  canViewExpenses: (role: AppRole) => isLeadership(role),
  canManageExpenses: (role: AppRole) => ['admin', 'director'].includes(role),
  canViewMorosidad: (role: AppRole) => ['admin', 'director', 'manager', 'cobros'].includes(role),
  canManagePayments: (role: AppRole) => ['admin', 'director', 'cobros'].includes(role),
  canViewPnl: (role: AppRole) => isLeadership(role),

  // --- Marketing ---
  canViewCampaigns: (role: AppRole) => hasDepartment(role, 'marketing') || isLeadership(role),
  canManageCampaigns: (role: AppRole) => ['admin', 'director', 'marketing'].includes(role),
  canViewAttribution: (role: AppRole) => ['admin', 'director', 'manager', 'adscripcion', 'marketing'].includes(role),

  // --- Producto / Alumnos ---
  canViewStudents: (role: AppRole) => hasDepartment(role, 'producto') || isLeadership(role),
  canManageStudents: (role: AppRole) => ['admin', 'director', 'csm'].includes(role),
  canViewCsm: (role: AppRole) => ['admin', 'director', 'manager', 'csm'].includes(role),
  canManageCsm: (role: AppRole) => ['admin', 'director', 'csm'].includes(role),
  canViewDrops: (role: AppRole) => ['admin', 'director', 'manager', 'csm'].includes(role),

  // --- Resumen general (Dashboard / Unit Economics / Cohortes, antes agrupadas en "Dirección") ---
  canViewGlobalDashboard: (role: AppRole) => isLeadership(role),
  canViewUnitEconomics: (role: AppRole) => isLeadership(role),
  canViewCohorts: (role: AppRole) => isLeadership(role),

  // --- Comisiones / Objetivos / KPI ---
  canApproveCommissions: (role: AppRole) => ['admin', 'director'].includes(role),
  canManageKPITemplates: (role: AppRole) => ['admin', 'director'].includes(role),
  canViewKPITemplates: (role: AppRole) => ['admin', 'director'].includes(role),
  canSubmitKPI: (role: AppRole) => ['setter', 'closer', 'triager', 'cold_caller', 'csm'].includes(role),
  canViewTargets: (_role: AppRole) => true,
  canManageTargets: (role: AppRole) => ['admin', 'director'].includes(role),

  // --- Enlaces ---
  canViewLinks: (role: AppRole) =>
    ['admin', 'director', 'manager', 'setter', 'closer', 'cold_caller', 'affiliate'].includes(role),
  canManageLinkTemplates: (role: AppRole) => ['admin', 'director'].includes(role),

  // --- Programa de colaboradores (antes "afiliados"; los internos affiliate_ se
  // conservan por compatibilidad — columnas/endpoints intactos, solo cambió la UI) ---
  canManageAffiliateProgram: (role: AppRole) => ['admin', 'director'].includes(role),
  canManageAffiliateCampaigns: (role: AppRole) => ['admin', 'director'].includes(role),
  // Alias de nomenclatura nueva: mismos permisos, nombre del módulo nuevo.
  canManageCollaborators: (role: AppRole) => ['admin', 'director'].includes(role),
  canViewCollaborators: (role: AppRole) => ['admin', 'director', 'manager'].includes(role) || role === 'affiliate',

  // --- Sistema ---
  canManageUsers: (role: AppRole) => role === 'admin',
  canManageProducts: (role: AppRole) => role === 'admin',
  canViewAuditLog: (role: AppRole) => ['admin', 'director'].includes(role),
  canDeleteAuditLog: (_role: AppRole) => false,
  canViewSettings: (role: AppRole) => role === 'admin',
  canExportData: (role: AppRole) => ['admin', 'director'].includes(role),
}

/**
 * Páginas del catálogo que un rol ve POR DEFECTO, sin overrides. Es la preselección que el admin ve al
 * abrir a una persona en Configuración › Usuarios: lo que su posición le da, ya marcado.
 *
 * Roles de liderazgo (admin/director/manager) no tienen lista propia en `ROLE_ALLOWED_PREFIXES`:
 * `allowedPrefixesFor` devuelve `undefined` = sin restricción, y aquí eso significa todas las páginas.
 */
export function paginasPorDefectoDeRol(role: string | null | undefined): string[] {
  if (!role) return []
  const zonas = allowedPrefixesFor(role as AppRole, null, null)
  if (!zonas || zonas.length === 0) return NAV_PAGES.map((p) => p.href)
  return NAV_PAGES.filter((p) => zonas.some((z) => p.href === z || p.href.startsWith(z) || z.startsWith(p.href))).map(
    (p) => p.href
  )
}

/**
 * Selección del admin → valor que se guarda en `users.page_overrides`.
 *
 * En un puesto con panel (`tienePanel`) solo se guarda la diferencia. Si la lista es la misma que la de su rol (o está vacía), se guarda `null`: la persona sigue heredando
 * el rol y recoge sus cambios futuros. Solo se guarda una lista EXPLÍCITA cuando el admin añade o quita
 * algo, que es justo lo que pidió: el rol preselecciona, el admin ajusta.
 */
export function overrideDesdeSeleccion(role: string | null | undefined, seleccion: readonly string[]): string[] | null {
  const limpio = Array.from(new Set(seleccion.map((h) => h.trim()).filter(Boolean)))
  if (limpio.length === 0) return null
  const porDefecto = paginasPorDefectoDeRol(role)
  const mismaLista = limpio.length === porDefecto.length && limpio.every((h) => porDefecto.includes(h))
  if (mismaLista) return null
  if (!tienePanel(role as AppRole)) return limpio
  // El inicio no se puede quitar: guardarlo como oculto sería un ajuste que no hace nada.
  const ocultas = porDefecto.filter((h) => h !== '/dashboard' && !limpio.includes(h))
  const anadidas = limpio.filter((h) => !porDefecto.includes(h))
  const cambios = [...anadidas.map((h) => `+${h}`), ...ocultas.map((h) => `-${h}`)]
  return cambios.length ? cambios : null
}
