// QUÉ CLIENTES TIENEN DERECHO DE ACCESO. Puro: lo leen la API y el MCP de «Conectar otra app».
//
// Dice en qué estado está cada persona, no qué hacer con ella: los días de margen los pone la app que consulta.
// No sale ningún importe, nombre ni teléfono. Dinero (docs/MONEY.md): el impago es el de D14 (caja real, no el
// `status` de la cuota), manda lo que el equipo
// decidió al revisarlo (D15) y una reserva abierta no es cliente (D8).

export type EstadoCliente = 'al_dia' | 'impago' | 'reserva' | 'contracargo' | 'devolucion' | 'cancelacion'

export type VentaAcceso = {
  id: string
  status: string
  email: string | null
  reservaAbierta: boolean
  /** El equipo la marcó «Es baja» al revisar el impago (D15): la venta sigue activa, el derecho de acceso no. */
  esBaja: boolean
  /** Alguien del equipo o el recobro le ha quitado el acceso al curso. */
  accesoRetirado: boolean
  /** Vencimiento más antiguo que sigue sin pagar, o null si no debe nada. */
  debeDesde: string | null
}

export type ClienteAcceso = {
  email: string
  estado: EstadoCliente
  /** Días desde el vencimiento impagado más antiguo. 0 si está al día. */
  dias_impago: number
  acceso_retirado: boolean
}

// Con varias ventas: deber en una viva pesa más que otra al día, y una viva pesa más que cualquier baja antigua.
const ORDEN: EstadoCliente[] = ['impago', 'al_dia', 'reserva', 'contracargo', 'devolucion', 'cancelacion']
const BAJAS: Record<string, EstadoCliente> = {
  chargeback: 'contracargo',
  refunded: 'devolucion',
  cancelled: 'cancelacion',
}

export const normalizarEmail = (email: string | null | undefined): string | null => {
  const limpio = (email ?? '').trim().toLowerCase()
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(limpio) ? limpio : null
}

export function diasEntre(desde: string, hoy: string): number {
  const ms = Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${desde.slice(0, 10)}T00:00:00Z`)
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86_400_000)) : 0
}

export function clientesConAcceso(
  ventas: readonly VentaAcceso[],
  /** Impagos con la financiera, por email: los cobra ella, no hay cuota nuestra que mirar. */
  financiera: ReadonlyMap<string, string>,
  hoy: string
): { clientes: ClienteAcceso[]; sinEmail: number } {
  const porEmail = new Map<string, ClienteAcceso>()
  let sinEmail = 0
  for (const v of ventas) {
    const email = normalizarEmail(v.email)
    if (!email) {
      sinEmail++
      continue
    }
    const baja = BAJAS[v.status] ?? (v.esBaja ? 'cancelacion' : undefined)
    let estado = baja
    let dias = 0
    if (!estado) {
      const vencimientos = [v.debeDesde, financiera.get(email)].filter((d): d is string => !!d).sort()
      estado = v.reservaAbierta ? 'reserva' : vencimientos.length ? 'impago' : 'al_dia'
      if (estado === 'impago') dias = diasEntre(vencimientos[0], hoy)
    }
    const nueva = { email, estado, dias_impago: dias, acceso_retirado: v.accesoRetirado && !baja }
    const previa = porEmail.get(email)
    if (!previa) porEmail.set(email, nueva)
    else {
      const manda = ORDEN.indexOf(nueva.estado) < ORDEN.indexOf(previa.estado) ? nueva : previa
      porEmail.set(email, {
        ...manda,
        dias_impago: Math.max(nueva.dias_impago, previa.dias_impago),
        acceso_retirado: nueva.acceso_retirado || previa.acceso_retirado,
      })
    }
  }
  return { clientes: [...porEmail.values()].sort((a, b) => a.email.localeCompare(b.email)), sinEmail }
}
