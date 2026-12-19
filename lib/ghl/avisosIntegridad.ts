import { anadirEtiquetasGhl, etiquetaDeHallazgo, GhlEtiquetasError } from './etiquetas'
import type { Hallazgo } from '@/lib/finance/integrityAudit'

// AVISOS A GHL: convierte los hallazgos de la auditoría de integridad en etiquetas sobre la ficha del contacto en GHL.
// Los workflows de GHL (disparador «Etiqueta añadida») hacen el resto: WhatsApp, SMS, email, tarea al closer…
// A GHL solo viaja la etiqueta y el id de su propio contacto: nada de importes ni de datos del cobro.

export type AvisoPlan = { contactId: string; ghlContactId: string; etiqueta: string }

export type PlanAvisos = {
  avisos: AvisoPlan[]
  /** Hallazgos con acción definida pero cuyo contacto no está enlazado con una ficha de GHL. */
  sinFichaGhl: number
  /** Hallazgos con acción definida a los que no se pudo atar un contacto (p. ej. suscripción sin cliente enlazado). */
  sinContacto: number
  porEtiqueta: Record<string, number>
}

/** Un aviso por contacto y etiqueta, aunque tenga varias cuotas vencidas: GHL solo dispara una vez por etiqueta. */
export function planificarAvisos(
  hallazgos: readonly Hallazgo[],
  ghlIdPorContacto: ReadonlyMap<string, string | null>
): PlanAvisos {
  const vistos = new Set<string>()
  const avisos: AvisoPlan[] = []
  const porEtiqueta: Record<string, number> = {}
  let sinFichaGhl = 0
  let sinContacto = 0
  for (const h of hallazgos) {
    const etiqueta = etiquetaDeHallazgo(h.tipo)
    if (!etiqueta) continue
    if (!h.contactId) {
      sinContacto++
      continue
    }
    const clave = `${h.contactId}|${etiqueta}`
    if (vistos.has(clave)) continue
    vistos.add(clave)
    const ghlContactId = ghlIdPorContacto.get(h.contactId)
    if (!ghlContactId) {
      sinFichaGhl++
      continue
    }
    avisos.push({ contactId: h.contactId, ghlContactId, etiqueta })
    porEtiqueta[etiqueta] = (porEtiqueta[etiqueta] ?? 0) + 1
  }
  return { avisos, sinFichaGhl, sinContacto, porEtiqueta }
}

export type ResultadoAvisos = {
  aplicados: number
  fallidos: { contactId: string; error: string }[]
  /** Quedaron avisos sin intentar (tope por llamada, tiempo agotado o token sin permiso). */
  pendientes: number
  parada: 'tope' | 'tiempo' | 'sin_permiso' | null
}

export async function aplicarAvisos(
  avisos: readonly AvisoPlan[],
  o: { token: string; tope: number; deadline: number; fetchImpl?: typeof fetch }
): Promise<ResultadoAvisos> {
  const res: ResultadoAvisos = { aplicados: 0, fallidos: [], pendientes: 0, parada: null }
  let i = 0
  for (; i < avisos.length; i++) {
    if (i >= o.tope) {
      res.parada = 'tope'
      break
    }
    if (Date.now() > o.deadline) {
      res.parada = 'tiempo'
      break
    }
    const a = avisos[i]
    try {
      await anadirEtiquetasGhl({
        token: o.token,
        contactId: a.ghlContactId,
        tags: [a.etiqueta],
        fetchImpl: o.fetchImpl,
      })
      res.aplicados++
    } catch (e) {
      const status = e instanceof GhlEtiquetasError ? e.status : 0
      res.fallidos.push({ contactId: a.contactId, error: e instanceof Error ? e.message : 'error' })
      // Sin permiso: todos los siguientes fallarían igual; se para en vez de martillear a GHL.
      if (status === 401 || status === 403) {
        res.parada = 'sin_permiso'
        i++
        break
      }
    }
  }
  res.pendientes = Math.max(0, avisos.length - i)
  return res
}
