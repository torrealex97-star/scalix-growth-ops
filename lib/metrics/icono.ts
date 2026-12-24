import {
  AlertTriangle,
  BarChart3,
  CalendarCheck,
  CalendarDays,
  ClipboardList,
  Clock,
  Eye,
  Filter,
  Globe,
  Handshake,
  Heart,
  Megaphone,
  MessageSquare,
  Percent,
  Phone,
  Receipt,
  RotateCcw,
  ShoppingCart,
  Star,
  Users,
  Video,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

// UN ICONO Y UN COLOR POR TIPO DE MÉTRICA, decididos aquí y no en cada pantalla: así «Cash Collected» se reconoce
// igual en el dashboard, en Finanzas y en Métricas. El color va por familia; lo que no es dinero, coste ni riesgo
// lleva el de la marca de la subcuenta.

export type FamiliaMetrica = 'marca' | 'dinero' | 'coste' | 'riesgo' | 'personas' | 'social'

/** Círculo teñido + icono. Clases enteras: Tailwind solo genera las que ve escritas. */
export const CLASE_FAMILIA: Record<FamiliaMetrica, string> = {
  marca: 'bg-brand-500/15 text-brand-400',
  dinero: 'bg-serie-3/15 text-serie-3',
  coste: 'bg-serie-4/15 text-serie-4',
  riesgo: 'bg-red-400/15 text-red-400',
  personas: 'bg-serie-6/15 text-serie-6',
  social: 'bg-serie-5/15 text-serie-5',
}

// El orden manda: gana la primera que encaja («Coste por agenda» es un coste, no una agenda).
const REGLAS: [RegExp, LucideIcon, FamiliaMetrica][] = [
  [/devoluci|refund|devuelta/, RotateCcw, 'riesgo'],
  [
    /mora|impago|riesgo|fallid|abandono|cancela|no-show|churn|rebote|valoraciones bajas|sin ficha/,
    AlertTriangle,
    'riesgo',
  ],
  [/^coste|\bcp[lcma]\b|\bcac\b/, Receipt, 'coste'],
  [
    /inversi|gasto|adspend|ad spend|publicitari|salario|\biva\b|tax|fees|comisiones? (de )?plataforma/,
    Megaphone,
    'coste',
  ],
  [/roas|\bmer\b|margen|ltv|descuento|discount/, BarChart3, 'dinero'],
  [
    /cash|cobro|cobrad|ingreso|revenue|facturaci|facturado|ticket|pipeline|pipe value|dep[oó]sito|comisi|\bnr\b|\bgr\b|payment|suscripci/,
    Wallet,
    'dinero',
  ],
  [/cierre|cerrad/, Handshake, 'marca'],
  [/asistencia|show|confirmad/, CalendarCheck, 'marca'],
  [/agenda|cita|reserva|pr[oó]ximos/, CalendarDays, 'marca'],
  [/ventas?\b|compra/, ShoppingCart, 'marca'],
  [/ctr|conversi|clic|→/, Filter, 'marca'],
  [/typeform|form\.|formulario|respuesta/, ClipboardList, 'marca'],
  [/like|seguidor|crecimiento/, Heart, 'social'],
  [/reel|short|v[ií]deo|publicad|hook|packaging/, Video, 'social'],
  [/view|alcance|impresi|impression/, Eye, 'social'],
  [/conversaci|mensaje|seguimiento/, MessageSquare, 'marca'],
  [/llamar|intento|llamada/, Phone, 'marca'],
  [/visita|sesi|p[aá]gina|tr[aá]fico|utm/, Globe, 'marca'],
  [/tiempo|horas|ciclo|speed/, Clock, 'personas'],
  [/nps|valoraci|calidad|satisfacci|clases|profesor|nota/, Star, 'coste'],
  [/lead|contacto|cliente|alumno|persona|colaborador/, Users, 'personas'],
  [/^%|tasa|ratio/, Percent, 'marca'],
]

export function iconoDeMetrica(nombre: string): { Icono: LucideIcon; familia: FamiliaMetrica } {
  const n = nombre.toLowerCase()
  const regla = REGLAS.find(([patron]) => patron.test(n))
  return regla ? { Icono: regla[1], familia: regla[2] } : { Icono: BarChart3, familia: 'marca' }
}
