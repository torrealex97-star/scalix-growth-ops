// Toques automáticos a clientes (P7-bis) — módulo PURO, sin Supabase ni Node.
//
// Tres correos por cliente a partir de la fecha de inicio de su formación:
//   · día 1 (fecha de inicio): bienvenida.
//   · día 3 (+2 días): mensaje humano.
//   · día 7 (+6 días): recordatorio.
//
// «Día 1» es el día de inicio; por eso día 3 = inicio + 2 y día 7 = inicio + 6. Si la ficha no
// tiene `start_date`, se usa el día UTC de `created_at` (mismo respaldo que los KPIs).
//
// Reglas fail-closed:
//   · Sin interruptor global activo no se planifica nada.
//   · Un cliente con `autoTouchesActivo = false`, sin email válido o sin hub visible no recibe toque.
//   · Solo se envía el toque cuya fecha coincide con HOY (cron diario). Si un toque se pierde, no se
//     manda tarde junto a los siguientes: cada día de la secuencia es independiente.

import { addDaysYmd, parseYmd } from '@/lib/dates/business'

export type ClaveToque = 'day_1' | 'day_3' | 'day_7'
export type PlantillaToque = 'student_touch_day_1' | 'student_touch_day_3' | 'student_touch_day_7'

export type DefinicionToque = {
  clave: ClaveToque
  dia: number
  /** Días que se suman a la fecha de inicio (día 1 = el mismo día de inicio). */
  diasDesdeInicio: number
  plantilla: PlantillaToque
  nombre: string
  descripcion: string
}

export const TOQUES: readonly DefinicionToque[] = [
  {
    clave: 'day_1',
    dia: 1,
    diasDesdeInicio: 0,
    plantilla: 'student_touch_day_1',
    nombre: 'Bienvenida',
    descripcion: 'Día 1 · correo de bienvenida con el enlace a su hub.',
  },
  {
    clave: 'day_3',
    dia: 3,
    diasDesdeInicio: 2,
    plantilla: 'student_touch_day_3',
    nombre: 'Mensaje humano',
    descripcion: 'Día 3 · mensaje cercano del equipo para preguntar cómo va.',
  },
  {
    clave: 'day_7',
    dia: 7,
    diasDesdeInicio: 6,
    plantilla: 'student_touch_day_7',
    nombre: 'Recordatorio',
    descripcion: 'Día 7 · recordatorio con el siguiente paso en su hub.',
  },
] as const

export const CLAVES_TOQUE: readonly ClaveToque[] = TOQUES.map((t) => t.clave)

export function esClaveToque(valor: unknown): valor is ClaveToque {
  return typeof valor === 'string' && (CLAVES_TOQUE as readonly string[]).includes(valor)
}

export function definicionToque(clave: ClaveToque): DefinicionToque {
  return TOQUES.find((t) => t.clave === clave) as DefinicionToque
}

export function plantillaDeToque(clave: ClaveToque): PlantillaToque {
  return definicionToque(clave).plantilla
}

function fechaDia(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  const fecha = valor.trim()
  return parseYmd(fecha) ? fecha : null
}

/** Fecha de inicio efectiva: `start_date` válida o, si falta, el día de `created_at` (ISO). */
export function fechaInicioCliente(cliente: { startDate?: string | null; createdAt?: string | null }): string | null {
  const directa = fechaDia(cliente.startDate)
  if (directa) return directa
  const creado = typeof cliente.createdAt === 'string' ? cliente.createdAt.trim().slice(0, 10) : ''
  return fechaDia(creado)
}

/** Fecha (AAAA-MM-DD) en la que toca un toque, o null si la fecha de inicio no es válida. */
export function fechaDeToque(inicio: string, clave: ClaveToque): string | null {
  if (!fechaDia(inicio)) return null
  return addDaysYmd(inicio, definicionToque(clave).diasDesdeInicio)
}

/** Calendario de los tres toques para un cliente (fechas nulas si no tiene inicio válido). */
export function calendarioToques(inicio: string | null): { clave: ClaveToque; dia: number; fecha: string | null }[] {
  return TOQUES.map((t) => ({
    clave: t.clave,
    dia: t.dia,
    fecha: inicio ? fechaDeToque(inicio, t.clave) : null,
  }))
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function emailValido(email: string | null | undefined): email is string {
  return typeof email === 'string' && EMAIL_RE.test(email.trim())
}

export type ClienteToque = {
  formacionId: string
  programa: string
  cohorte: string | null
  startDate: string | null
  createdAt: string
  /** Opt-out por cliente. Si es false, no recibe ningún toque aunque el global esté activo. */
  autoTouchesActivo: boolean
  email: string | null
  nombreContacto: string | null
  /** El hub debe estar visible (acceso activo, venta no cancelada ni revocada) para enlazarlo. */
  hubVisible: boolean
  hubToken: string
}

export type ToquePendiente = {
  formacionId: string
  clave: ClaveToque
  plantilla: PlantillaToque
  programa: string
  cohorte: string | null
  fechaInicio: string
  fechaToque: string
  email: string
  nombre: string
  hubToken: string
}

export type PlanificacionToques = {
  pendientes: ToquePendiente[]
  /** Clientes que no reciben hoy el toque por falta de email, hub no visible o inicio inválido. */
  motivos: { formacionId: string; motivo: 'sin_email' | 'sin_fecha_inicio' | 'hub_no_visible' }[]
}

/**
 * Selecciona los toques que tocan HOY. Puro y determinista para probar el calendario sin BD.
 * `yaEnviados` permite excluir claves `formacionId:clave` ya registradas (la BD lo vuelve a
 * garantizar con el unique y la reclamación atómica antes de enviar).
 */
export function planificarToques(opts: {
  hoy: string
  globalActivo: boolean
  clientes: readonly ClienteToque[]
  yaEnviados?: ReadonlySet<string>
}): PlanificacionToques {
  const pendientes: ToquePendiente[] = []
  const motivos: PlanificacionToques['motivos'] = []
  if (!opts.globalActivo || !fechaDia(opts.hoy)) return { pendientes, motivos }

  for (const c of opts.clientes) {
    if (!c.autoTouchesActivo) continue
    if (!c.hubVisible) {
      motivos.push({ formacionId: c.formacionId, motivo: 'hub_no_visible' })
      continue
    }
    if (!emailValido(c.email)) {
      motivos.push({ formacionId: c.formacionId, motivo: 'sin_email' })
      continue
    }
    const inicio = fechaInicioCliente(c)
    if (!inicio) {
      motivos.push({ formacionId: c.formacionId, motivo: 'sin_fecha_inicio' })
      continue
    }
    for (const t of TOQUES) {
      if (fechaDeToque(inicio, t.clave) !== opts.hoy) continue
      const idClave = `${c.formacionId}:${t.clave}`
      if (opts.yaEnviados?.has(idClave)) continue
      pendientes.push({
        formacionId: c.formacionId,
        clave: t.clave,
        plantilla: t.plantilla,
        programa: c.programa,
        cohorte: c.cohorte,
        fechaInicio: inicio,
        fechaToque: opts.hoy,
        email: c.email.trim().toLowerCase(),
        nombre: c.nombreContacto?.trim() || 'cliente',
        hubToken: c.hubToken,
      })
    }
  }
  return { pendientes, motivos }
}
