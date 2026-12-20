// SUGERENCIA DE SETTER (pura): propone quién agendó una cita a partir de lo que se puede demostrar.
// Nunca asigna: devuelve una sugerencia con motivos y confianza, y una persona de liderazgo la confirma.
// Reglas, por orden de fuerza:
//   1. Enlace personal (utm_term → tracking_code): es el dato declarado; confianza alta.
//   2. Quién escribió a mano al lead en la conversación antes de crearse la agenda (remitente de GHL
//      mapeado a un usuario de la app). Sin remitente conocido no se sugiere nada: no se adivina.

export type Confianza = 'alta' | 'media' | 'baja'

export type MensajeSaliente = {
  enviadoEn: string
  /** Id del usuario de GHL que escribió el mensaje; `null` si el origen no lo informó. */
  enviadoPorExterno: string | null
  autor: 'humano' | 'ia' | 'sistema'
}

export type SugerenciaSetter = {
  setterId: string
  confianza: Confianza
  motivos: string[]
} | null

export type EntradaSugerencia = {
  agendaCreadaEn: string
  /** Setter ya resuelto por el enlace personal de la cita (utm_term), si lo hubo. */
  setterPorEnlace?: string | null
  mensajes: readonly MensajeSaliente[]
  /** ghl_user_id → id de usuario de la app (solo los que un admin confirmó). */
  mapaUsuariosGhl: ReadonlyMap<string, string>
  /** Cuántos días antes de la agenda cuentan los mensajes (por defecto 14). */
  ventanaDias?: number
}

const DIA_MS = 86_400_000

export function sugerirSetter(e: EntradaSugerencia): SugerenciaSetter {
  if (e.setterPorEnlace) {
    return { setterId: e.setterPorEnlace, confianza: 'alta', motivos: ['Reservó con el enlace personal del setter'] }
  }
  const fin = Date.parse(e.agendaCreadaEn)
  if (!Number.isFinite(fin)) return null
  const inicio = fin - (e.ventanaDias ?? 14) * DIA_MS

  const porSetter = new Map<string, number>()
  let total = 0
  for (const m of e.mensajes) {
    if (m.autor !== 'humano' || !m.enviadoPorExterno) continue
    const t = Date.parse(m.enviadoEn)
    if (!Number.isFinite(t) || t < inicio || t > fin) continue
    const usuario = e.mapaUsuariosGhl.get(m.enviadoPorExterno)
    if (!usuario) continue
    porSetter.set(usuario, (porSetter.get(usuario) ?? 0) + 1)
    total += 1
  }
  if (total === 0) return null

  const orden = [...porSetter.entries()].sort((a, b) => b[1] - a[1])
  const [setterId, n] = orden[0]
  // Empate en cabeza: no se elige a ninguno.
  if (orden.length > 1 && orden[1][1] === n) return null

  const cuota = n / total
  const confianza: Confianza = cuota >= 0.8 && n >= 3 ? 'alta' : cuota >= 0.6 ? 'media' : 'baja'
  return {
    setterId,
    confianza,
    motivos: [
      `Escribió ${n} de ${total} mensajes manuales al lead en los ${e.ventanaDias ?? 14} días previos a la agenda`,
    ],
  }
}
