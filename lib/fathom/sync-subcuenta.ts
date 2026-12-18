// SINCRONIZACIÓN DE FATHOM CON LA CLAVE DE LA SUBCUENTA: una sola implementación para las DOS
// entradas que la usan — el botón de histórico (history-sync, que pagina todo) y el cron
// `cron/fathom-closers`, que trae solo lo reciente.
//
// POR QUÉ EXISTE. La clave de la subcuenta (`FATHOM_API_KEY`) solo se usaba desde el botón manual:
// las reuniones nuevas que no llegaban por el webhook se quedaban sin importar hasta que alguien
// pulsara el botón, y las citas con reunión hecha aparecían sin grabación ni transcripción. El cron
// reutiliza esta función con un presupuesto corto; la ingesta por reunión sigue siendo la canónica
// (`procesarMeetingFathom`): matcher + cola de revisión, nunca una escritura a ciegas.

import type { SupabaseClient } from '@supabase/supabase-js'
import { procesarMeetingFathom } from '@/lib/fathom/ingesta'
import { fetchMeetingsPage, meetingId } from '@/lib/fathom/meetings'

export type ResumenSyncFathomSubcuenta = {
  pages: number
  emparejadas: number
  ya_importadas: number
  a_revision_ambiguas: number
  a_revision_sin_candidatos: number
  // Ya estaban en la cola de una pasada anterior: ni se reprocesan ni se vuelven a anotar.
  ya_en_revision: number
  sin_identificador: number
  // Una reunión que falla no tumba la pasada: se cuenta y se sigue con las demás.
  fallidas: number
  // Se agotó el presupuesto antes de recorrer todo lo pedido. Lo hecho queda guardado e idempotente.
  cortado: boolean
  // Muestra de lo que haría el dry-run, para que sea legible y no solo un recuento.
  muestra: Array<{ reunion: string; decision: string; detalle?: string }>
}

export async function sincronizarFathomSubcuenta(
  sb: SupabaseClient,
  tenantId: string,
  apiKey: string,
  opts: { dryRun?: boolean; paginas?: number; porPagina?: number; deadlineMs?: number } = {}
): Promise<ResumenSyncFathomSubcuenta> {
  const dryRun = opts.dryRun === true
  const maxPaginas = Math.max(1, opts.paginas ?? 100)
  const porPagina = Math.max(1, Math.min(opts.porPagina ?? 100, 100))
  let cursor = ''
  let pages = 0
  let cortado = false
  const resumen: ResumenSyncFathomSubcuenta = {
    pages: 0,
    emparejadas: 0,
    ya_importadas: 0,
    a_revision_ambiguas: 0,
    a_revision_sin_candidatos: 0,
    ya_en_revision: 0,
    sin_identificador: 0,
    fallidas: 0,
    cortado: false,
    muestra: [],
  }

  while (pages < maxPaginas) {
    if (opts.deadlineMs && Date.now() >= opts.deadlineMs) {
      cortado = true
      break
    }
    const { items, nextCursor } = await fetchMeetingsPage(apiKey, cursor, { limit: porPagina })
    pages++

    for (const meeting of items) {
      if (opts.deadlineMs && Date.now() >= opts.deadlineMs) {
        cortado = true
        break
      }
      const fathomMeetingId = meetingId(meeting)
      if (!fathomMeetingId) {
        // Sin identificador estable no hay forma de ser idempotente ni de anotar el caso en la cola
        // sin duplicarlo en cada pasada, así que se cuenta y se deja fuera.
        resumen.sin_identificador++
        continue
      }
      try {
        const resultado = await procesarMeetingFathom(sb, tenantId, meeting, { dryRun })
        // Los contadores y las escrituras los lleva la ingesta por reunión (misma lógica que usa el
        // webhook entrante): aquí solo se anotan, con el porqué en la muestra cuando el caso acaba
        // en la cola de revisión.
        if (resultado.kind === 'ya_en_revision') resumen.ya_en_revision++
        if (resultado.kind === 'ya_importadas') resumen.ya_importadas++
        if (resultado.kind === 'emparejadas') {
          resumen.emparejadas++
          if (resumen.muestra.length < 20)
            resumen.muestra.push({ reunion: fathomMeetingId, decision: `emparejada (${resultado.via ?? 'via'})` })
        }
        if (resultado.kind === 'a_revision_ambiguas') {
          resumen.a_revision_ambiguas++
          if (resumen.muestra.length < 20)
            resumen.muestra.push({ reunion: fathomMeetingId, decision: 'ambigua', detalle: resultado.razon })
        }
        if (resultado.kind === 'a_revision_sin_candidatos') {
          resumen.a_revision_sin_candidatos++
          if (resumen.muestra.length < 20)
            resumen.muestra.push({ reunion: fathomMeetingId, decision: 'sin_candidatos', detalle: resultado.razon })
        }
      } catch (e) {
        resumen.fallidas++
        console.warn('[fathom] una reunión no se pudo procesar:', e instanceof Error ? e.message : e)
      }
    }

    if (cortado) break
    cursor = nextCursor
    if (!cursor) break
  }

  resumen.pages = pages
  resumen.cortado = cortado
  return resumen
}
