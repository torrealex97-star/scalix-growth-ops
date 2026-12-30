// Mapa de navegación del panel — fuente única para el Sidebar y para la búsqueda global (la lupa
// de la cabecera). Estaba solo dentro de Sidebar.tsx; al compartirlo, la lupa encuentra
// exactamente las mismas pantallas que el usuario tiene permitidas, sin listas paralelas.
import {
  LayoutDashboard,
  Users,
  Calendar,
  Mic,
  ShoppingCart,
  DollarSign,
  RotateCcw,
  TrendingUp,
  Target,
  ClipboardList,
  Shield,
  Settings,
  Package,
  Percent,
  UserCog,
  FileText,
  Megaphone,
  ListChecks,
  Clapperboard,
  Radio,
  GraduationCap,
  BookOpen,
  UserMinus,
  Wallet,
  PieChart,
  CalendarRange,
  Receipt,
  Gauge,
  AlertTriangle,
  BarChart3,
  PhoneCall,
  CreditCard,
  Link2,
  Video,
  Camera,
  Radar,
  Lightbulb,
  Plug,
  Layers,
  LineChart,
  Activity,
  Images,
  Award,
  Bot,
  UserRound,
  Wrench,
  Scale,
  Filter,
  FileAudio,
  Handshake,
  Globe,
  MessageSquare,
  Rocket,
  Smartphone,
  MonitorPlay,
  Sparkles,
  Type,
  Send,
  Workflow,
} from 'lucide-react'
import {
  ajustesDePersona,
  allowedPrefixesFor,
  departamentosComoZonas,
  ROLE_LABELS,
  tienePanel,
  type AppRole,
  type Department,
} from '@/lib/auth/permissions'

export interface NavItem {
  label: string
  href: string
  icon: React.ElementType
  roles?: AppRole[]
  children?: NavItem[]
}

export interface NavSection {
  dept: Department | null // null = ítems sueltos arriba (Dashboard)
  items: NavItem[]
}

const LEAD: AppRole[] = ['admin', 'director', 'manager']
const TODOS_LOS_ROLES = Object.keys(ROLE_LABELS) as AppRole[]

export const NAV_SECTIONS: NavSection[] = [
  {
    dept: null,
    items: [
      {
        label: 'Dashboard',
        href: '/dashboard',
        icon: LayoutDashboard,
        roles: [...LEAD, 'setter', 'closer', 'affiliate'],
      },
      // Formación va justo debajo del Dashboard y la ve todo el equipo: para quien entra por primera vez es lo primero.
      { label: 'Formación', href: '/formacion', icon: GraduationCap, roles: TODOS_LOS_ROLES },
      { label: 'Métricas', href: '/unit-economics', icon: BarChart3, roles: LEAD },
      // Funnels va arriba y no dentro de "Analítica de ventas" a propósito: cruza marketing y
      // ventas (impresiones de Meta, visitas, leads, agendas, cierres), así que no pertenece a un
      // solo departamento.
      { label: 'Funnels', href: '/funnels', icon: Filter, roles: [...LEAD, 'marketing', 'adscripcion'] },
      // Un solo lugar para todo lo que la app hace sola, por departamento: enlaces a las
      // automatizaciones de conversaciones y a los toques automáticos de clientes.
      { label: 'Automatizaciones', href: '/automatizaciones', icon: Workflow, roles: [...LEAD, 'csm'] },
      {
        label: 'Tareas',
        href: '/tasks',
        icon: ListChecks,
        roles: [...LEAD, 'setter', 'closer', 'triager', 'cold_caller', 'cold_calling_manager', 'affiliate'],
      },
    ],
  },
  {
    dept: 'ventas',
    items: [
      // Llamadas es UNA pantalla: para quien llama es su lista del día y para quien supervisa,
      // el panel del equipo (misma entrada, sin dos secciones separadas).
      {
        label: 'Llamadas',
        href: '/llamadas',
        icon: PhoneCall,
        roles: [...LEAD, 'cold_calling_manager', 'cold_caller'],
      },
      {
        // La agenda es la pantalla de cada mañana, así que es el destino por defecto del CRM y el
        // primer hijo. /crm redirige aquí en servidor (ver app/[tenant]/crm/page.tsx).
        label: 'CRM',
        href: '/crm/agendas',
        icon: Users,
        roles: [...LEAD, 'setter', 'closer', 'triager', 'cold_caller', 'cold_calling_manager', 'affiliate'],
        children: [
          {
            label: 'Agendas',
            href: '/crm/agendas',
            icon: Calendar,
            roles: [...LEAD, 'setter', 'closer', 'triager', 'cold_caller', 'cold_calling_manager', 'affiliate'],
          },
          {
            // El pipeline comercial. No es una pantalla nueva: es la vista kanban que ya vivía en
            // Seguimiento, sobre appointments.followup_stage. Se enlaza directa con ?view=kanban y
            // se coloca detrás de Agendas porque ese es el recorrido del día: qué tengo hoy, y en
            // qué estado está cada oportunidad. Contactos es una consulta, así que va después.
            label: 'Pipeline',
            href: '/crm/seguimiento?view=kanban',
            icon: ClipboardList,
            roles: [...LEAD, 'setter', 'closer', 'cold_caller', 'cold_calling_manager', 'affiliate'],
          },
          {
            label: 'Contactos',
            href: '/crm/contactos',
            icon: UserRound,
            roles: [...LEAD, 'setter', 'closer', 'triager', 'cold_caller', 'cold_calling_manager', 'affiliate'],
          },
          {
            // Cola de reuniones de Fathom que el sync no pudo atribuir sin adivinar. Está en el menú
            // y no solo enlazada desde Agendas porque una cola que nadie ve se queda sin vaciar, que
            // es como estaba: los casos se anotaban y solo se podían resolver tocando la tabla.
            label: 'Llamadas sin atribuir',
            href: '/crm/fathom-revision',
            icon: Mic,
            roles: ['admin', 'director'],
          },
        ],
      },
      {
        // Primero lo analítico: entrar en Ventas debe responder "¿cómo vamos y dónde está el
        // cuello de botella?". El registro y los cobros son la operativa y quedan justo debajo.
        label: 'Métricas y KPIs',
        href: '/analitica/embudo',
        icon: BarChart3,
        roles: [...LEAD, 'setter', 'closer', 'triager', 'cold_caller', 'cold_calling_manager'],
        children: [
          {
            label: 'Embudo',
            href: '/analitica/embudo',
            icon: BarChart3,
            roles: [...LEAD, 'setter', 'closer', 'triager', 'cold_caller', 'cold_calling_manager'],
          },
          {
            label: 'Ranking',
            href: '/analitica/ranking',
            icon: Gauge,
            roles: [...LEAD, 'setter', 'closer', 'triager', 'cold_caller', 'cold_calling_manager'],
          },
          {
            label: 'Actividad',
            href: '/analitica/actividad',
            icon: PhoneCall,
            roles: [...LEAD, 'triager', 'cold_caller', 'cold_calling_manager'],
          },
          {
            label: 'KPI Diario',
            href: '/analitica/actividad?kpi=1',
            icon: ClipboardList,
            roles: [...LEAD, 'setter', 'closer', 'triager', 'cold_caller', 'cold_calling_manager'],
          },
        ],
      },
      {
        label: 'Ventas & Cobros',
        href: '/ventas/registro',
        icon: ShoppingCart,
        roles: [...LEAD, 'setter', 'closer', 'cobros', 'affiliate'],
        children: [
          {
            label: 'Registro',
            href: '/ventas/registro',
            icon: ShoppingCart,
            roles: [...LEAD, 'setter', 'closer', 'affiliate'],
          },
          {
            label: 'Cobros',
            href: '/ventas/pagos',
            icon: Wallet,
            roles: [...LEAD, 'setter', 'closer', 'cobros', 'affiliate'],
          },
          {
            label: 'Reservas',
            href: '/ventas/reservas',
            icon: CreditCard,
            roles: [...LEAD, 'setter', 'closer', 'affiliate'],
          },
        ],
      },
      {
        label: 'Comisiones',
        href: '/comisiones',
        icon: TrendingUp,
        roles: [...LEAD, 'setter', 'closer', 'cold_caller'],
      },
      {
        label: 'Recursos de venta',
        href: '/recursos/enlaces',
        icon: Wrench,
        roles: [
          ...LEAD,
          'setter',
          'closer',
          'triager',
          'cold_caller',
          'cold_calling_manager',
          'affiliate',
          'csm',
          'marketing',
          'editor',
        ],
        children: [
          {
            label: 'Enlaces',
            href: '/recursos/enlaces',
            icon: Link2,
            roles: [...LEAD, 'setter', 'closer', 'cold_caller', 'cold_calling_manager', 'affiliate'],
          },
          {
            label: 'Biblioteca',
            href: '/recursos/biblioteca',
            icon: Video,
            roles: [...LEAD, 'setter', 'closer', 'cold_caller', 'cold_calling_manager'],
          },
          {
            label: 'Testimonios',
            href: '/recursos/testimonios',
            icon: Award,
            roles: [
              ...LEAD,
              'setter',
              'closer',
              'triager',
              'cold_caller',
              'cold_calling_manager',
              'csm',
              'marketing',
              'editor',
            ],
          },
          {
            label: 'Grabaciones',
            href: '/recursos/grabaciones',
            icon: FileAudio,
            roles: [...LEAD, 'setter', 'closer', 'triager', 'cold_caller', 'cold_calling_manager'],
          },
          { label: 'Contratos', href: '/recursos/contratos-producto', icon: FileText, roles: [...LEAD, 'closer'] },
        ],
      },
    ],
  },
  {
    dept: 'marketing',
    items: [
      {
        // El hub entra directo al Análisis Meta (la vista que decide inversión); Campañas y
        // Atribución quedan como pestañas hijas.
        label: 'Métricas y KPIs',
        href: '/marketing/adquisicion/campanas?view=meta',
        icon: BarChart3,
        roles: [...LEAD, 'marketing', 'adscripcion', 'editor'],
        children: [
          {
            label: 'Campañas',
            href: '/marketing/adquisicion/campanas',
            icon: Radio,
            roles: [...LEAD, 'marketing', 'adscripcion'],
          },
          {
            label: 'Atribución',
            href: '/marketing/adquisicion/atribucion',
            icon: Megaphone,
            roles: [...LEAD, 'marketing', 'adscripcion'],
          },
          { label: 'VSL', href: '/marketing/adquisicion/vsl', icon: Video, roles: [...LEAD, 'marketing', 'editor'] },
          {
            label: 'Funnel por eventos',
            href: '/marketing/adquisicion/funnel-eventos',
            icon: Radio,
            roles: [...LEAD, 'marketing'],
          },
          {
            label: 'Tráfico web',
            href: '/marketing/adquisicion/trafico-web',
            icon: Globe,
            roles: [...LEAD, 'marketing'],
          },
        ],
      },
      {
        // Lanzamiento activo: los leads del webhook de GHL se apuntan al abierto más reciente y este
        // es el panel donde se abre el siguiente (claim atómico en lib/launch/lanzamientos.ts).
        label: 'Lanzamientos',
        href: '/lanzamiento',
        icon: Rocket,
        roles: [...LEAD, 'marketing'],
      },
      {
        // Contenido es el único hub de creación: contenido corto, largo, rendimiento, carruseles,
        // flyers y radar viven aquí dentro y no como secciones sueltas por red social.
        label: 'Contenido',
        href: '/marketing/contenido',
        icon: Clapperboard,
        roles: [...LEAD, 'marketing', 'editor'],
        children: [
          {
            label: 'Contenido',
            href: '/marketing/contenido',
            icon: Clapperboard,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Rendimiento (Instagram)',
            href: '/instagram',
            icon: Camera,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Radar de contenido',
            href: '/instagram/radar',
            icon: Radar,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Analizar reel',
            href: '/instagram/investigacion',
            icon: Sparkles,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Carruseles y Flyers',
            href: '/instagram/carruseles',
            icon: Images,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Vídeos cortos',
            href: '/videos-cortos',
            icon: Smartphone,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Mi estilo (vídeos cortos)',
            href: '/videos-cortos/estilo',
            icon: Sparkles,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Shorts en YouTube',
            href: '/videos-cortos/youtube',
            icon: MonitorPlay,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Probar hooks (vídeos cortos)',
            href: '/videos-cortos/hooks',
            icon: Type,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Long form',
            href: '/long-form',
            icon: MonitorPlay,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Título y miniatura',
            href: '/long-form/titulos',
            icon: Type,
            roles: [...LEAD, 'marketing', 'editor'],
          },
          {
            label: 'Probar hooks (long form)',
            href: '/long-form/hooks',
            icon: Sparkles,
            roles: [...LEAD, 'marketing', 'editor'],
          },
        ],
      },
      {
        label: 'Formularios',
        href: '/marketing/formularios',
        icon: ClipboardList,
        roles: [...LEAD, 'marketing'],
        children: [
          {
            label: 'Mis formularios',
            href: '/marketing/formularios',
            icon: ClipboardList,
            roles: [...LEAD, 'marketing'],
          },
          {
            label: 'Plantillas',
            href: '/marketing/formularios/plantillas',
            icon: FileText,
            roles: [...LEAD, 'marketing'],
          },
        ],
      },
      {
        label: 'Colaboradoras',
        href: '/marketing/afiliados/afiliados',
        icon: TrendingUp,
        roles: [...LEAD, 'affiliate'],
        children: [
          {
            label: 'Colaboradoras',
            href: '/marketing/afiliados/afiliados',
            icon: TrendingUp,
            roles: [...LEAD, 'affiliate'],
          },
          { label: 'Campañas', href: '/marketing/afiliados/campanas', icon: Megaphone, roles: LEAD },
          {
            label: 'Búsqueda',
            href: '/marketing/afiliados/buscar',
            icon: Radar,
            roles: [...LEAD, 'marketing', 'setter'],
          },
        ],
      },
      {
        label: 'Conversaciones',
        href: '/conversaciones',
        icon: MessageSquare,
        roles: [...LEAD, 'setter', 'marketing'],
      },
    ],
  },
  {
    dept: 'producto',
    items: [
      { label: 'Clientes', href: '/students', icon: GraduationCap, roles: [...LEAD, 'csm'] },
      { label: 'Formaciones y hubs', href: '/students/formaciones', icon: BookOpen, roles: [...LEAD, 'csm'] },
      { label: 'Atención', href: '/students/atencion', icon: ListChecks, roles: [...LEAD, 'csm'] },
      { label: 'Calidad de clases', href: '/students/calidad', icon: Award, roles: [...LEAD, 'csm'] },
      { label: 'Gamificación', href: '/students/gamificacion', icon: Sparkles, roles: [...LEAD, 'csm'] },
      { label: 'Reseñas y referidos', href: '/students/resenas', icon: MessageSquare, roles: [...LEAD, 'csm'] },
      { label: 'KPIs por cohorte', href: '/students/kpis', icon: BarChart3, roles: [...LEAD, 'csm'] },
      {
        label: 'Feedback',
        href: '/students/feedback',
        icon: Award,
        roles: [...LEAD, 'csm'],
        children: [
          { label: 'Resumen', href: '/students/feedback', icon: Award, roles: [...LEAD, 'csm'] },
          { label: 'Profesores', href: '/students/feedback/profesores', icon: GraduationCap, roles: [...LEAD, 'csm'] },
          { label: 'Respuestas', href: '/students/feedback/respuestas', icon: ClipboardList, roles: [...LEAD, 'csm'] },
        ],
      },
      { label: 'Cancelaciones', href: '/drops', icon: UserMinus, roles: [...LEAD, 'csm'] },
      { label: 'Contratos de clientes', href: '/contratos', icon: FileText, roles: [...LEAD, 'csm', 'gestoria'] },
      { label: 'Contratos de equipo', href: '/contratos/equipo', icon: Shield, roles: LEAD },
    ],
  },
  {
    dept: 'finanzas',
    items: [
      {
        label: 'Analítica financiera',
        href: '/finanzas/analitica/resumen',
        icon: PieChart,
        roles: [...LEAD, 'gestoria'],
        children: [
          { label: 'Resumen', href: '/finanzas/analitica/resumen', icon: PieChart, roles: [...LEAD, 'gestoria'] },
          { label: 'Proyección de caja', href: '/finanzas/analitica/proyeccion', icon: LineChart, roles: LEAD },
          { label: 'I&G (P&L)', href: '/finanzas/analitica/pnl', icon: Receipt, roles: [...LEAD, 'gestoria'] },
          { label: 'Cohortes', href: '/finanzas/analitica/cohortes', icon: CalendarRange, roles: LEAD },
          // Ganancias REALES de los socios (% sobre Pre-Tax Profit, no comisión de venta — ver
          // lib/finance/socios.ts y docs/MONEY.md D9). Visible por rol para dirección; un socio sin
          // rol de dirección llega vía su propio page_overrides (Configuración > Usuarios), y el
          // endpoint que alimenta esta pantalla comprueba aparte que sea realmente un socio.
          { label: 'Socios', href: '/finanzas/socios', icon: Handshake, roles: LEAD },
        ],
      },
      {
        label: 'Gastos & Facturas',
        href: '/finanzas/gastos-facturas/gastos',
        icon: Wallet,
        roles: [...LEAD, 'gestoria'],
        children: [
          { label: 'Gastos', href: '/finanzas/gastos-facturas/gastos', icon: Wallet, roles: LEAD },
          {
            label: 'Facturas',
            href: '/finanzas/gastos-facturas/facturas',
            icon: FileText,
            roles: [...LEAD, 'gestoria'],
          },
          {
            label: 'Export gestoría',
            href: '/finanzas/gastos-facturas/gestoria',
            icon: Receipt,
            roles: [...LEAD, 'gestoria'],
          },
        ],
      },
      {
        label: 'Cobros & Conciliación',
        href: '/finanzas/cobros/cobros',
        icon: DollarSign,
        roles: [...LEAD, 'cobros'],
        children: [
          { label: 'Cobros', href: '/finanzas/cobros/cobros', icon: DollarSign, roles: [...LEAD, 'cobros'] },
          { label: 'Devoluciones', href: '/finanzas/cobros/devoluciones', icon: RotateCcw, roles: LEAD },
          { label: 'Conciliación', href: '/finanzas/cobros/conciliacion', icon: Scale, roles: [...LEAD, 'cobros'] },
        ],
      },
      {
        label: 'Morosidad',
        href: '/finanzas/morosidad',
        icon: AlertTriangle,
        roles: [...LEAD, 'cobros'],
        children: [{ label: 'Recobro', href: '/finanzas/morosidad/recobro', icon: Scale, roles: [...LEAD, 'cobros'] }],
      },
    ],
  },
  {
    dept: 'sistema',
    items: [
      // Auditoría baja de primer nivel a Configuración: es la única trazabilidad de quién tocó un
      // dato financiero (no se borra), pero es una pantalla de consulta puntual y solo para
      // admin/director — no merecía un hueco permanente en la navegación principal.
      {
        label: 'Configuración',
        href: '/settings',
        icon: Settings,
        roles: LEAD,
        children: [
          { label: 'General', href: '/settings', icon: Settings, roles: ['admin'] },
          {
            label: 'Data Health',
            href: '/settings/data-health',
            icon: Activity,
            roles: [...LEAD, 'marketing', 'adscripcion'],
          },
          { label: 'Productos', href: '/settings/products', icon: Package, roles: ['admin'] },
          { label: 'Reglas Comisión', href: '/settings/commission-rules', icon: Percent, roles: ['admin'] },
          { label: 'Usuarios', href: '/settings/users', icon: UserCog, roles: ['admin'] },
          { label: 'Tramos', href: '/settings/tramos', icon: Layers, roles: ['admin'] },
          {
            label: 'Plantillas de contratos',
            href: '/contratos/plantillas',
            icon: FileText,
            roles: ['admin', 'director'],
          },
          { label: 'Integraciones', href: '/settings/integraciones', icon: Plug, roles: ['admin'] },
          {
            // Inspector del RAG que consulta el agente (mismo endpoint/RPC): el admin ve qué
            // recupera la búsqueda y CON QUÉ RAMA — el indicador semántica/léxica deja visible
            // una clave de embeddings caducada, que de otro modo pasaría inadvertida.
            label: 'Conocimiento IA',
            href: '/settings/ai-knowledge',
            icon: Bot,
            roles: ['admin', 'director'],
          },
          { label: 'Formularios KPI', href: '/kpi/templates', icon: FileText, roles: ['admin', 'director'] },
          { label: 'Auditoría', href: '/audit', icon: Shield, roles: ['admin', 'director'] },
          { label: 'Actividad', href: '/actividad', icon: Activity, roles: ['admin', 'director'] },
          { label: 'Sugerencias', href: '/settings/sugerencias', icon: Lightbulb, roles: ['admin', 'director'] },
        ],
      },
    ],
  },
]

// Filtro de visibilidad por rol + zonas permitidas + overrides explícitos del admin.
// Mismo criterio que usaba el Sidebar: con override explícito el acceso es ADITIVO.
const GRUPO_GASTOS = '/finanzas/gastos-facturas/gastos'

export function makeNavFilter(
  role: AppRole,
  deptOverrides?: string[] | null,
  pageOverrides?: string[] | null,
  isSuperAdmin = false,
  tambienCsm = false
): (item: NavItem) => boolean {
  // El superadmin es un rol de plataforma, no el rol funcional guardado en `users`. El layout ya
  // le permite entrar en cualquier ruta; el menú y la búsqueda deben reflejar ese mismo permiso en
  // vez de esconder páginas por el rol/overrides de su perfil dentro de una subcuenta concreta.
  if (isSuperAdmin) return () => true

  const zones = allowedPrefixesFor(role, deptOverrides, pageOverrides, tambienCsm)
  const zonasDept = departamentosComoZonas(role, deptOverrides)
  const hasExplicitOverride = !!((pageOverrides && pageOverrides.length) || (zonasDept && zonasDept.length))
  // Puesto con panel: lo suyo se decide por puesto y pantalla; lo añadido a la persona entra aunque no sea de su puesto.
  const anadidas = ajustesDePersona(role, pageOverrides)?.anadidas ?? []
  const conPanel = tienePanel(role) && !(zonasDept && zonasDept.length)
  const visible = (item: NavItem) => {
    if (conPanel && anadidas.includes(item.href.split('?')[0])) return true
    const inZones =
      !zones || zones.length === 0 || zones.some((z) => item.href.startsWith(z) || z.startsWith(item.href))
    if (hasExplicitOverride && !conPanel) return inZones
    if (item.roles && !item.roles.includes(role) && !(tambienCsm && item.roles.includes('csm'))) return false
    return inZones
  }
  // Gestoría puede abrir Facturas y Export, pero no Gastos, que es a donde enlaza su grupo: al ocultarse el grupo se
  // perdían las dos (ficha C-17). Para ella, un grupo se ve si se ve alguna de sus pantallas.
  if (role !== 'gestoria' && !conPanel) return visible
  return (item) => visible(item) || !!item.children?.some(visible)
}

// Lista plana (padres + hijos) de todas las pantallas visibles para el usuario, para la lupa.
export function visibleNavItems(filter: (item: NavItem) => boolean): NavItem[] {
  const out: NavItem[] = []
  for (const section of NAV_SECTIONS) {
    for (const item of section.items) {
      if (!filter(item)) continue
      out.push(item)
      for (const child of item.children ?? []) if (filter(child)) out.push(child)
    }
  }
  return out
}

/** Nombre de una pantalla cuando sale suelta, sin el grupo que la explicaba. */
const SUELTA: Record<string, string> = {
  '/ventas/registro': 'Mis ventas',
  '/marketing/afiliados/buscar': 'Captar colaboradoras',
  '/marketing/afiliados/afiliados': 'Colaboradoras',
}

/** En un puesto con panel, un grupo con una sola pantalla es esa pantalla; con varias, enlaza a la primera que ve. */
function grupoDePanel(item: NavItem, visible: (item: NavItem) => boolean): NavItem {
  const hijos = (item.children ?? []).filter(visible)
  if (hijos.length === 1) return { ...hijos[0], label: SUELTA[hijos[0].href] ?? hijos[0].label }
  if (hijos.length === 0 || hijos.some((h) => h.href === item.href)) return item
  return { ...item, href: hijos[0].href }
}

/** ¿Sale esta ruta como pestaña? La misma regla que el menú: una pestaña no enseña lo que el menú esconde. */
export function pestanaVisible(ruta: string, filtro: (item: NavItem) => boolean): boolean {
  const entradas = NAV_SECTIONS.flatMap((s) => s.items.flatMap((i) => i.children ?? [i]))
  const exacta = entradas.find((e) => e.href === ruta) ?? entradas.find((e) => e.href.split('?')[0] === ruta)
  return exacta ? filtro(exacta) : true
}

/** Entrada del menú tal como la ve el rol: a gestoría, el grupo de facturas le enlaza a la primera que puede abrir. */
export function navItemForRole(item: NavItem, role: AppRole, visible: (item: NavItem) => boolean): NavItem {
  if (tienePanel(role) && item.children) return grupoDePanel(item, visible)
  if (role !== 'gestoria' || item.href !== GRUPO_GASTOS) return item
  const primera = item.children?.find(visible)
  if (!primera || primera.href === GRUPO_GASTOS) return item
  return { ...item, label: 'Facturas y gestoría', href: primera.href }
}

export function navHrefForRole(item: NavItem, role: AppRole): string {
  if (item.href === '/settings' && (role === 'marketing' || role === 'adscripcion')) {
    return '/settings/data-health'
  }
  return item.href
}
