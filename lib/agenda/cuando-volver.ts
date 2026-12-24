// CUÁNDO TOCA VOLVER A HABLAR (appointments.followup_at). Puro: lo comparten el tablero, la tabla y la campana.
// Todo en el día del negocio: «hoy» es hoy en España, abra quien abra la pantalla.
import { addDaysYmd, businessInstant, businessToday } from '@/lib/dates/business'

/** `atrasado`, `hoy`, un día (YYYY-MM-DD) de los seis siguientes, `despues` o `sin_fecha`. */
export type CuboSeguimiento = string

const DIAS_VISIBLES = 6
const ZONA = 'Europe/Madrid'

/** Las que ya no piden nada: ni se cuentan ni avisan. */
export const ETAPAS_TERMINADAS = ['cerrado', 'descualificado']

export function cuboDe(cuando: string | null | undefined, now = new Date()): CuboSeguimiento {
  if (!cuando) return 'sin_fecha'
  const hoy = businessToday(now)
  const dia = businessToday(new Date(cuando))
  if (dia < hoy) return 'atrasado'
  if (dia === hoy) return 'hoy'
  return dia <= addDaysYmd(hoy, DIAS_VISIBLES) ? dia : 'despues'
}

const utc = (ymd: string) => new Date(`${ymd}T00:00:00Z`)
const diaCorto = (ymd: string) =>
  `${utc(ymd).toLocaleDateString('es-ES', { weekday: 'short', timeZone: 'UTC' }).replace('.', '')} ${Number(ymd.slice(8))}`
const horaDe = (d: Date) =>
  d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: ZONA })

export function textoCuando(cuando: string | null | undefined, now = new Date()): string {
  if (!cuando) return 'Poner fecha'
  const cubo = cuboDe(cuando, now)
  const d = new Date(cuando)
  const dia = businessToday(d)
  if (cubo === 'atrasado') {
    const n = Math.round((utc(businessToday(now)).getTime() - utc(dia).getTime()) / 86_400_000)
    return `Atrasado ${n === 1 ? '1 día' : `${n} días`}`
  }
  if (cubo === 'hoy') return `Hoy ${horaDe(d)}`
  if (cubo !== 'despues') return `${diaCorto(dia)} · ${horaDe(d)}`
  return `${d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', timeZone: ZONA })} · ${horaDe(d)}`
}

export function tiraDeDias(
  fechas: readonly (string | null | undefined)[],
  now = new Date()
): { cubo: CuboSeguimiento; nombre: string; n: number }[] {
  const hoy = businessToday(now)
  const n = new Map<string, number>()
  for (const f of fechas) {
    const c = cuboDe(f, now)
    n.set(c, (n.get(c) ?? 0) + 1)
  }
  return [
    ['atrasado', 'Atrasados'],
    ['hoy', 'Hoy'],
    ...Array.from({ length: DIAS_VISIBLES }, (_, i) => addDaysYmd(hoy, i + 1)).map((d) => [d, diaCorto(d)]),
    ['despues', 'Después'],
    ['sin_fecha', 'Sin fecha'],
  ].map(([cubo, nombre]) => ({ cubo, nombre, n: n.get(cubo) ?? 0 }))
}

/** Los cuatro plazos que se eligen en un clic. Nunca uno que ya ha pasado ni dos que caen el mismo día. */
export function atajosDeFecha(now = new Date()): { texto: string; cuando: string }[] {
  const hoy = businessToday(now)
  const alLunes = (8 - utc(hoy).getUTCDay()) % 7 || 7
  const opciones: [string, number, string][] = [
    ['Hoy 18:00', 0, '18:00'],
    ['Mañana 10:00', 1, '10:00'],
    ['En 3 días', 3, '10:00'],
    ['Lunes 10:00', alLunes, '10:00'],
    ['En una semana', 7, '10:00'],
    ['En dos semanas', 14, '10:00'],
  ]
  const dias = new Set<number>()
  const salida: { texto: string; cuando: string }[] = []
  for (const [texto, mas, hora] of opciones) {
    const d = businessInstant(addDaysYmd(hoy, mas), hora)
    if (!d || d <= now || dias.has(mas) || salida.length === 4) continue
    dias.add(mas)
    salida.push({ texto, cuando: d.toISOString() })
  }
  return salida
}
