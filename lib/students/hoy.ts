// «Quién necesita algo hoy»: un motivo y una acción por alumno, a partir de su venta y de su seguimiento.
// Módulo puro. Sin dato no hay motivo: nunca se inventa una alerta.
import type { ClavePlantilla, Senal } from './seguimiento'

export const HORAS_PARA_EMPEZAR = 48
export const DIAS_AVISO_RENOVAR = 30
/** Tras escribirle, se le deja contestar antes de volver a ponerlo en la lista. */
export const DIAS_PARA_CONTESTAR = 3

export type AccionHoy = 'escribir' | 'renovar' | 'testimonio' | 'ficha'
export type GrupoHoy = 'activo' | 'terminado' | 'baja'

export type EntradaHoy = {
  /** Paso y contactos: sin leerlos no se puede decir que alguien no ha empezado ni que nadie le ha escrito. */
  seguimiento: 'leido' | 'leyendo' | 'ilegible'
  estadoVenta: string
  fechaVenta: string
  onboarded: boolean
  terminado: boolean
  /** Sesión de onboarding ya puesta en agenda. */
  sesionOnboarding: string | null
  diasParaAcabar: number | null
  promesa: string | null
  /** Señales en alerta de su ficha. Vacío si aún no tiene ficha. */
  motivos: readonly Pick<Senal, 'clave' | 'dias' | 'detalle'>[]
  contactos: readonly { template_key: string; outcome: string; contacted_at: string }[]
  ahora: Date
}

export type Hoy = {
  texto: string
  tono: 'rojo' | 'ambar' | 'azul' | 'verde' | 'neutro'
  accion: AccionHoy
  plantilla: ClavePlantilla | null
  grupo: GrupoHoy
  /** Entra en «Hay que escribirles». */
  pendiente: boolean
}

const DIA = 86_400_000
const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`

function diasDesde(iso: string, ahora: Date): number | null {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? Math.max(0, Math.floor((ahora.getTime() - t) / DIA)) : null
}

/** Pasadas 48 h desde la compra y sin onboarding. */
export function sinEmpezar(e: Pick<EntradaHoy, 'estadoVenta' | 'fechaVenta' | 'onboarded' | 'terminado' | 'ahora'>) {
  if (esBaja(e.estadoVenta) || e.onboarded || e.terminado) return false
  const t = Date.parse(e.fechaVenta)
  return Number.isFinite(t) && e.ahora.getTime() - t >= HORAS_PARA_EMPEZAR * 3_600_000
}

export const esBaja = (estado: string) => !['active', 'partial_refund'].includes(estado)

export function hoyDeAlumno(e: EntradaHoy): Hoy {
  const nada = (texto: string, grupo: GrupoHoy = 'activo'): Hoy => ({
    texto,
    tono: 'neutro',
    accion: 'ficha',
    plantilla: null,
    grupo,
    pendiente: false,
  })
  if (esBaja(e.estadoVenta)) return nada('Baja o devolución', 'baja')
  if (e.seguimiento !== 'leido') return nada(e.seguimiento === 'leyendo' ? 'Leyendo…' : 'Sin datos')

  const contactos = [...e.contactos].sort((a, b) => Date.parse(b.contacted_at) - Date.parse(a.contacted_at))
  if (e.terminado) {
    const yaPedido = contactos.some((c) => c.template_key === 'testimonio')
    if (yaPedido || e.promesa === 'no') return nada(yaPedido ? 'Terminó · testimonio pedido' : 'Terminó', 'terminado')
    return {
      texto: 'Terminó: pedir testimonio',
      tono: 'verde',
      accion: 'testimonio',
      plantilla: 'testimonio',
      grupo: 'terminado',
      pendiente: true,
    }
  }

  // La deuda manda y no se esconde aunque se le haya escrito: se resuelve en su ficha, con sus pagos.
  if (e.motivos.some((m) => m.clave === 'impago')) return { ...nada('Cuota vencida'), tono: 'ambar', pendiente: true }

  const ultimo = contactos[0]
  if (ultimo) {
    if (ultimo.outcome === 'no_interesado') return nada('Dijo que no')
    const hace = diasDesde(ultimo.contacted_at, e.ahora)
    if (hace !== null && hace < DIAS_PARA_CONTESTAR)
      return nada(hace === 0 ? 'Escrito hoy' : `Escrito hace ${dias(hace)}`)
  }

  if (e.diasParaAcabar !== null && e.diasParaAcabar <= DIAS_AVISO_RENOVAR) {
    const n = e.diasParaAcabar
    return {
      texto: n > 0 ? `Acaba en ${dias(n)}` : n === 0 ? 'Acaba hoy' : `Acabó hace ${dias(-n)}`,
      tono: 'azul',
      accion: 'renovar',
      plantilla: 'renovacion',
      grupo: 'activo',
      pendiente: true,
    }
  }

  const escribir = (texto: string, tono: Hoy['tono'], plantilla: ClavePlantilla | null): Hoy => ({
    texto,
    tono,
    accion: 'escribir',
    plantilla,
    grupo: 'activo',
    pendiente: true,
  })
  if (!e.onboarded) {
    if (e.sesionOnboarding && Date.parse(e.sesionOnboarding) > e.ahora.getTime()) return nada('Onboarding agendado')
    if (sinEmpezar(e))
      return escribir(`${dias(diasDesde(e.fechaVenta, e.ahora) ?? 2)} sin empezar`, 'rojo', 'onboarding')
    return nada('Acaba de entrar')
  }

  const parado = e.motivos.find((m) => m.clave === 'sin_avanzar')
  if (parado) return escribir(`${dias(parado.dias ?? 0)} en el mismo paso`, 'rojo', null)
  const otro = e.motivos[0]
  if (otro) return escribir(otro.detalle, 'ambar', null)
  return nada('Al día')
}
