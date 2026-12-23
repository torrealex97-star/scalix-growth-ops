// SINCRONIZACIÓN DE FATHOM: una sola implementación para las TRES entradas que la usan — el botón
// de histórico (history-sync, que pagina todo), las conexiones personales de cada closer y el cron
// `cron/fathom-closers`, que trae lo reciente y recupera el atraso con un cursor guardado.
//
// POR QUÉ EXISTE. La clave de la subcuenta (`FATHOM_API_KEY`) solo se usaba desde el botón manual:
// las reuniones nuevas que no llegaban por el webhook se quedaban sin importar hasta que alguien
// pulsara el botón, y las citas con reunión hecha aparecían sin grabación ni transcripción. La
// ingesta por reunión sigue siendo la canónica (`procesarMeetingFathom`): matcher + cola de
// revisión, nunca una escritura a ciegas. Lo único que cambia entre entradas es de dónde sale la
// clave, cuántas páginas se piden, si las reuniones sin cita candidata se omiten (clave personal)
// y si los candidatos se limitan al closer dueño de una conexión personal.

import type { SupabaseClient } from '@supabase/supabase-js'
import { procesarMeetingFathom } from '@/lib/fathom/ingesta'
import { cargarDominiosInternos } from '@/lib/fathom/invitados'
import { fetchMeetingsPage, meetingId, type FathomPacer, type FathomRateLimit } from '@/lib/fathom/meetings'

export type ResumenSyncFathomSubcuenta = {
  // Reuniones devueltas por Fathom en las páginas recorridas (con o sin identificador).
  vistas: number
  pages: number
  emparejadas: number
  ya_importadas: number
  a_revision_ambiguas: number
  a_revision_sin_candidatos: number
  // Reuniones omitidas sin encolar: sin cita candidata en clave personal, o sin invitado externo
  // (reunión interna o sin invitados).
  omitidas: number
  // Ya estaban en la cola de una pasada anterior: ni se reprocesan ni se vuelven a anotar.
  ya_en_revision: number
  sin_identificador: number
  // Una reunión que falla no tumba la pasada: se cuenta y se sigue con las demás.
  fallidas: number
  // Se agotó el presupuesto antes de recorrer todo lo pedido. Lo hecho queda guardado e idempotente.
  cortado: boolean
  // Fathom pidió esperar (429) y no quedó presupuesto para la espera: pausa, no error.
  pausadoPorLimite: boolean
  // Error de Fathom/BD que no es una pausa por límite. Conserva el cursor de la página fallida.
  error: { message: string; code: string | null } | null
  // Cursor de la próxima página que falta por recorrer. `null` = se llegó al final (no queda atraso
  // pendiente por este recorrido). El cron lo guarda en el historial para continuar en la siguiente
  // pasada; si el corte ocurre a mitad de una página se guarda el cursor de ESA página para
  // reintentarla (la ingesta es idempotente y salta las reuniones ya importadas).
  siguienteCursor: string | null
  // Muestra de lo que haría el dry-run, para que sea legible y no solo un recuento.
  muestra: Array<{ reunion: string; decision: string; detalle?: string }>
  // Última info de rate limit de Fathom (para diagnóstico/tests).
  rateLimit?: FathomRateLimit
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)))

function codeOf(e: unknown): string | null {
  const code = (e as { code?: unknown })?.code
  return typeof code === 'string' ? code : null
}

export async function sincronizarFathomSubcuenta(
  sb: SupabaseClient,
  tenantId: string,
  apiKey: string,
  opts: {
    dryRun?: boolean
    /** La clave PERSONAL trae reuniones ajenas al negocio: no encola las que no tienen cita candidata. */
    omitirSinCandidatos?: boolean
    /** Solo para conexiones personales: la reunión solo puede emparejarse con citas de ese closer. */
    closerId?: string
    paginas?: number
    porPagina?: number
    deadlineMs?: number
    cursor?: string
    pacer?: FathomPacer
  } = {}
): Promise<ResumenSyncFathomSubcuenta> {
  const dryRun = opts.dryRun === true
  const omitirSinCandidatos = opts.omitirSinCandidatos === true
  const maxPaginas = Math.max(1, opts.paginas ?? 100)
  const porPagina = Math.max(1, Math.min(opts.porPagina ?? 100, 100))
  const pacer: FathomPacer = opts.pacer ?? { nextAllowedAt: 0, intervaloMs: 0 }
  let cursor = opts.cursor ?? ''
  let siguienteCursor: string | null = cursor || null
  let pages = 0
  let cortado = false
  const resumen: ResumenSyncFathomSubcuenta = {
    vistas: 0,
    pages: 0,
    emparejadas: 0,
    ya_importadas: 0,
    a_revision_ambiguas: 0,
    a_revision_sin_candidatos: 0,
    omitidas: 0,
    ya_en_revision: 0,
    sin_identificador: 0,
    fallidas: 0,
    cortado: false,
    pausadoPorLimite: false,
    error: null,
    siguienteCursor,
    muestra: [],
  }

  // Los dominios internos se cargan UNA vez por pasada. Si falla la lectura no se asume lista vacía:
  // se devuelve error y el cursor queda donde estaba, sin encolar ruido interno.
  let dominiosInternos: ReadonlySet<string>
  try {
    dominiosInternos = await cargarDominiosInternos(sb, tenantId)
  } catch (e) {
    resumen.error = {
      message: e instanceof Error ? e.message : 'No se pudieron leer los usuarios de la subcuenta',
      code: 'usuarios',
    }
    return resumen
  }

  while (pages < maxPaginas) {
    if (opts.deadlineMs && Date.now() >= opts.deadlineMs) {
      cortado = true
      break
    }
    // Pacing entre páginas: si la anterior dijo cuándo podemos volver, no se pide antes.
    const esperaPacer = pacer.nextAllowedAt - Date.now()
    if (esperaPacer > 0) {
      if (opts.deadlineMs && Date.now() + esperaPacer >= opts.deadlineMs) {
        cortado = true
        break
      }
      await sleep(esperaPacer)
    }
    // El cursor con el que se PIDE la página. Si el corte llega a mitad de sus reuniones, se
    // guarda este (no el siguiente) para volver a pedir la misma página en la próxima pasada.
    const cursorPagina = cursor
    let page: Awaited<ReturnType<typeof fetchMeetingsPage>>
    try {
      page = await fetchMeetingsPage(apiKey, cursor, {
        limit: porPagina,
        deadlineMs: opts.deadlineMs,
        pacer,
      })
    } catch (e) {
      const code = codeOf(e)
      const message = e instanceof Error ? e.message : 'Error al leer Fathom'
      const sinTiempo = Boolean(opts.deadlineMs && Date.now() >= opts.deadlineMs)
      if (code === 'limite_de_uso' || (code === 'timeout' && sinTiempo)) {
        resumen.pausadoPorLimite = code === 'limite_de_uso'
      } else {
        resumen.error = { message, code }
      }
      cortado = true
      siguienteCursor = cursorPagina || null
      break
    }
    resumen.rateLimit = page.rateLimit
    const { items, nextCursor } = page
    pages++
    let paginaCompleta = true

    for (const meeting of items) {
      if (opts.deadlineMs && Date.now() >= opts.deadlineMs) {
        cortado = true
        paginaCompleta = false
        break
      }
      resumen.vistas++
      const fathomMeetingId = meetingId(meeting)
      if (!fathomMeetingId) {
        // Sin identificador estable no hay forma de ser idempotente ni de anotar el caso en la cola
        // sin duplicarlo en cada pasada, así que se cuenta y se deja fuera.
        resumen.sin_identificador++
        continue
      }
      try {
        const resultado = await procesarMeetingFathom(sb, tenantId, meeting, {
          dryRun,
          omitirSinCandidatos,
          closerId: opts.closerId,
          dominiosInternos,
        })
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
          if (resultado.omitida) {
            resumen.omitidas++
          } else {
            resumen.a_revision_sin_candidatos++
            if (resumen.muestra.length < 20)
              resumen.muestra.push({ reunion: fathomMeetingId, decision: 'sin_candidatos', detalle: resultado.razon })
          }
        }
      } catch (e) {
        resumen.fallidas++
        console.warn('[fathom] una reunión no se pudo procesar:', e instanceof Error ? e.message : e)
      }
    }

    if (cortado) {
      siguienteCursor = paginaCompleta ? nextCursor || null : cursorPagina || null
      break
    }
    cursor = nextCursor
    siguienteCursor = cursor || null
    if (!cursor) break
  }

  resumen.pages = pages
  resumen.cortado = cortado
  resumen.siguienteCursor = siguienteCursor
  return resumen
}
