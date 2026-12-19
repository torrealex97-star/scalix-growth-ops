// ANÁLISIS DIARIO DE CONVERSACIONES REALES (servidor, service role): lee cada conversación con mensajes del lead
// del último día, la analiza con la IA de la subcuenta y guarda el resultado en `conversation_analyses` (una fila
// por conversación y día de Madrid). No filtra por `ai_mode`: también analiza lo que atienden setters humanos.

import type { SupabaseClient } from '@supabase/supabase-js'
import { tenantAiEnv } from '@/lib/ai/provider'
import { CLAVE_CONFIG_AGENTE, leerConfigAgente } from './config'
import { diaMadrid } from './embudo'
import { analizarConversacionReal, turnosParaAnalisis } from './analisis-ia'

/** Tope de conversaciones intentadas por subcuenta y pasada: acota el coste de IA; lo que no entra sigue pendiente. */
export const MAX_ANALISIS_POR_RUN = 12
/** Tope de conversaciones candidatas (las más recientes) por pasada. */
const TOPE_CANDIDATAS = 150
const TOPE_MENSAJES = 80

const tablaAusente = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205'

/** ¿La subcuenta tiene algún motor de IA con clave? Sin ninguna no se intenta analizar (evita errores repetidos). */
function hayMotorIa(env: Record<string, string | undefined>): boolean {
  return Boolean(env.ANTHROPIC_API_KEY?.trim() || env.DEEPSEEK_API_KEY?.trim() || env.GROQ_API_KEY?.trim())
}

export type ResultadoAnalisisTenant = {
  analizadas: number
  errores: number
  pendientes: number
  /** La tabla aún no existe (migración sin aplicar): no es un fallo de la IA. */
  sinMigracion?: boolean
  /** La subcuenta no tiene IA conectada: no se llama al modelo. */
  sinIa?: boolean
}

export async function analizarConversacionesTenant(
  sb: SupabaseClient,
  tenantId: string,
  opts: { deadline: number; ahora?: Date }
): Promise<ResultadoAnalisisTenant> {
  const ahora = opts.ahora ?? new Date()
  const hoy = diaMadrid(ahora)
  if (!hoy) throw new Error('Fecha actual no válida')
  const desde = new Date(ahora.getTime() - 24 * 3_600_000).toISOString()

  // Solo conversaciones con mensaje del lead en la ventana: un hilo donde solo escribimos nosotros no se analiza.
  const { data: convs, error } = await sb
    .from('conversations')
    .select('id')
    .eq('tenant_id', tenantId)
    .gte('last_message_at', desde)
    .gte('last_inbound_at', desde)
    .order('last_message_at', { ascending: false })
    .limit(TOPE_CANDIDATAS)
  if (error) throw new Error(`No se pudieron leer las conversaciones: ${error.message}`)
  const candidatas = (convs ?? []) as { id: string }[]
  if (candidatas.length === 0) return { analizadas: 0, errores: 0, pendientes: 0 }

  const ids = candidatas.map((c) => c.id)
  const { data: hechos, error: errHechos } = await sb
    .from('conversation_analyses')
    .select('conversation_id')
    .eq('tenant_id', tenantId)
    .eq('dia', hoy)
    .in('conversation_id', ids)
    .limit(ids.length)
  if (tablaAusente(errHechos)) return { analizadas: 0, errores: 0, pendientes: candidatas.length, sinMigracion: true }
  if (errHechos) throw new Error(`No se pudieron leer los análisis de hoy: ${errHechos.message}`)
  const ya = new Set(((hechos ?? []) as { conversation_id: string }[]).map((h) => h.conversation_id))
  const pendientes = candidatas.filter((c) => !ya.has(c.id))
  if (pendientes.length === 0) return { analizadas: 0, errores: 0, pendientes: 0 }

  const aiEnv = await tenantAiEnv(tenantId)
  if (!hayMotorIa(aiEnv)) return { analizadas: 0, errores: 0, pendientes: pendientes.length, sinIa: true }

  const { data: cfgRow } = await sb
    .from('integration_settings')
    .select('value')
    .eq('tenant_id', tenantId)
    .eq('key', CLAVE_CONFIG_AGENTE)
    .maybeSingle()
  const { guion } = leerConfigAgente((cfgRow as { value?: string } | null)?.value ?? null)
  const contexto = { avatar: guion.avatar ?? null, oferta: guion.oferta ?? null, llamada: guion.llamada ?? null }

  let analizadas = 0
  let errores = 0
  let procesadas = 0
  for (const c of pendientes) {
    if (procesadas >= MAX_ANALISIS_POR_RUN || Date.now() >= opts.deadline) break
    // Los últimos 80 mensajes (no los primeros): si la persona agendó al final, la IA tiene que verlo.
    const { data: msgs, error: errMsgs } = await sb
      .from('conversation_messages')
      .select('direction,author,body')
      .eq('tenant_id', tenantId)
      .eq('conversation_id', c.id)
      .order('sent_at', { ascending: false })
      .limit(TOPE_MENSAJES)
    if (errMsgs) {
      procesadas++
      errores++
      continue
    }
    const turnos = turnosParaAnalisis(
      ((msgs ?? []) as { direction: string; author: string; body: string }[]).slice().reverse()
    )
    if (!turnos.some((t) => t.autor === 'LEAD')) continue // sin mensaje del lead no hay nada que analizar
    procesadas++
    try {
      const r = await analizarConversacionReal(turnos, contexto, aiEnv)
      if (!r) {
        errores++
        continue
      }
      const { error: errUp } = await sb.from('conversation_analyses').upsert(
        {
          tenant_id: tenantId,
          conversation_id: c.id,
          dia: hoy,
          es_perfil: r.es_perfil,
          motivo_perfil: r.motivo_perfil,
          agendo: r.agendo,
          motivo_agenda: r.motivo_agenda,
          fase: r.fase,
          resumen: r.resumen,
          recomendacion: r.recomendacion,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'conversation_id,dia' }
      )
      if (errUp) errores++
      else analizadas++
    } catch {
      errores++
    }
  }
  return { analizadas, errores, pendientes: Math.max(pendientes.length - procesadas, 0) }
}
