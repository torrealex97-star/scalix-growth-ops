import type { SupabaseClient } from '@supabase/supabase-js'
import { asignarRoundRobin } from './asignar'
import { CLAVE_CONFIG_AGENTE, leerConfigAgente } from './config'
import { registrarMensaje } from './persistir'
import { estadoVentana } from './ventana'
import {
  dentroDeVentanaSeguimiento,
  MAX_CLAIM_SEGUIMIENTO_MS,
  MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT,
  programarSeguimiento,
} from './seguimientos'
import {
  automatizacionManejaMensaje,
  elegirAutomatizacion,
  leerAutomatizacion,
  MAX_AUTOMATIZACIONES_POR_TENANT,
  minutosDeEspera,
  nombreDePila,
  renderizarMensaje,
  type AccionAutomatizacion,
  type DisparadorAutomatizacion,
  type VariablesMensaje,
} from './automatizaciones'

// EJECUCIÓN DE AUTOMATIZACIONES Y COLA DE ESPERAS (servidor, service role).
//
// El motor puro decide QUÉ regla casa y QUÉ acciones toca; aquí se lee/escribe la BD y se envía por el adaptador
// del canal (hoy GHL, inyectado en `deps.enviar`). Reglas duras:
//   · Idempotencia: una fila por (subcuenta, regla, conversación, mensaje disparador); un reintento no repite.
//   · Antes de enviar se comprueba ventana de 24 h, `no-contactar`, estado resuelto y (en esperas) que el lead no
//     haya contestado ni una persona haya tomado la conversación.
//   · El paso con espera se reclama de forma atómica en `conversation_outbox` antes de ejecutarse.
//   · Un fallo de envío no se reintenta a ciegas: la ejecución queda en error y la conversación pasa a una persona.

const TABLA_AUTOMATIZACIONES = 'conversation_automations'
const TABLA_RUNS = 'conversation_automation_runs'
const TABLA_OUTBOX = 'conversation_outbox'
const LIMITE_LISTADO = 100
const MAX_OUTBOX_POR_PASADA = 25
const MAX_ETIQUETAS = 12

const tablaAusente = (e: { code?: string } | null) => e?.code === '42P01' || e?.code === 'PGRST205'
const svcError = (e: { message?: string } | null | undefined) => e?.message ?? 'error desconocido'

export type FilaAutomatizacionGuardada = {
  id: string
  nombre: string
  activa: boolean
  prioridad: number
  disparador: DisparadorAutomatizacion
  acciones: AccionAutomatizacion[]
  creadoEn?: string
}

type FilaAutomatizacionBd = {
  id: string
  nombre: string
  activa: boolean
  prioridad: number
  disparador: unknown
  acciones: unknown
  created_at?: string | null
}

type FilaConv = {
  id: string
  external_id: string
  channel: string
  status: string
  ai_mode: string
  contact_id: string | null
  contact_external_id: string | null
  labels: string[] | null
  last_inbound_at: string | null
  assignee_id: string | null
}

type FilaRun = {
  id: string
  automation_id: string
  conversation_id: string
  estado: string
  paso: number
  ultimo_entrante_en: string | null
  datos: Record<string, unknown> | null
}

type FilaOutbox = {
  id: string
  conversation_id: string
  run_id: string
  paso?: number
  solo_si_sin_respuesta: boolean
  base_inbound_at: string | null
}

export type DepsAutomatizacion = {
  enviar: (p: {
    conversationExternalId: string
    contactExternalId: string
    canal: string
    texto: string
  }) => Promise<{ messageId: string | null }>
  ahora?: () => Date
}

function interpretarFila(fila: FilaAutomatizacionBd): FilaAutomatizacionGuardada | null {
  const leida = leerAutomatizacion({
    nombre: fila.nombre,
    activa: fila.activa,
    prioridad: fila.prioridad,
    disparador: fila.disparador,
    acciones: fila.acciones,
  })
  if (!leida.ok) return null
  return { id: fila.id, ...leida.valor, ...(fila.created_at ? { creadoEn: fila.created_at } : {}) }
}

function ordenarReglas(reglas: FilaAutomatizacionGuardada[]): FilaAutomatizacionGuardada[] {
  return [...reglas].sort((a, b) => b.prioridad - a.prioridad || (a.creadoEn ?? '').localeCompare(b.creadoEn ?? ''))
}

export type ResultadoListado =
  { ok: true; automatizaciones: FilaAutomatizacionGuardada[]; sinMigracion?: boolean } | { ok: false; error: string }

export async function listarAutomatizaciones(sb: SupabaseClient, tenantId: string): Promise<ResultadoListado> {
  const { data, error } = await sb
    .from(TABLA_AUTOMATIZACIONES)
    .select('id,nombre,activa,prioridad,disparador,acciones,created_at')
    .eq('tenant_id', tenantId)
    .limit(LIMITE_LISTADO)
  if (tablaAusente(error)) return { ok: true, automatizaciones: [], sinMigracion: true }
  if (error) return { ok: false, error: 'No se pudieron leer las automatizaciones' }
  const reglas = ((data ?? []) as FilaAutomatizacionBd[])
    .map(interpretarFila)
    .filter((r): r is FilaAutomatizacionGuardada => r !== null)
  return { ok: true, automatizaciones: ordenarReglas(reglas) }
}

export type ResultadoGuardado =
  | { ok: true; automatizacion: FilaAutomatizacionGuardada }
  | { ok: false; status: 400 | 404 | 409 | 500 | 503; error: string }

async function auditar(
  sb: SupabaseClient,
  tenantId: string,
  userId: string | null,
  accion: 'create' | 'update' | 'delete',
  entidadId: string,
  valores: Record<string, unknown>
): Promise<void> {
  const { error } = await sb.from('audit_logs').insert({
    tenant_id: tenantId,
    actor_user_id: userId,
    entity_type: 'conversaciones_automatizaciones',
    entity_id: entidadId,
    action: accion,
    new_values: valores,
  })
  if (error) console.error('[automatizaciones] guardado sin auditoría:', error.message)
}

export async function crearAutomatizacion(
  sb: SupabaseClient,
  tenantId: string,
  userId: string | null,
  entrada: unknown
): Promise<ResultadoGuardado> {
  const leida = leerAutomatizacion(entrada)
  if (!leida.ok) return { ok: false, status: 400, error: leida.error }
  const { count, error: countErr } = await sb
    .from(TABLA_AUTOMATIZACIONES)
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
  if (tablaAusente(countErr))
    return { ok: false, status: 503, error: 'Las automatizaciones aún no están activas en la base de datos' }
  if (countErr) return { ok: false, status: 500, error: 'No se pudieron contar las automatizaciones' }
  if ((count ?? 0) >= MAX_AUTOMATIZACIONES_POR_TENANT)
    return {
      ok: false,
      status: 409,
      error: `Ya hay ${MAX_AUTOMATIZACIONES_POR_TENANT} automatizaciones: borra o desactiva alguna`,
    }
  const { data, error } = await sb
    .from(TABLA_AUTOMATIZACIONES)
    .insert({ tenant_id: tenantId, creado_por: userId, ...leida.valor })
    .select('id,nombre,activa,prioridad,disparador,acciones,created_at')
    .single()
  if (error || !data) return { ok: false, status: 500, error: `No se pudo crear la automatización: ${svcError(error)}` }
  const fila = data as FilaAutomatizacionBd
  await auditar(sb, tenantId, userId, 'create', fila.id, {
    nombre: leida.valor.nombre,
    disparador: leida.valor.disparador.tipo,
    acciones: leida.valor.acciones.length,
  })
  const guardada = interpretarFila(fila)
  if (!guardada) return { ok: false, status: 500, error: 'La automatización guardada no se pudo leer' }
  return { ok: true, automatizacion: guardada }
}

export async function actualizarAutomatizacion(
  sb: SupabaseClient,
  tenantId: string,
  userId: string | null,
  id: string,
  entrada: unknown
): Promise<ResultadoGuardado> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, status: 400, error: 'Automatización no válida' }
  const leida = leerAutomatizacion(entrada)
  if (!leida.ok) return { ok: false, status: 400, error: leida.error }
  const { data: previa, error: errPrevia } = await sb
    .from(TABLA_AUTOMATIZACIONES)
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (errPrevia) {
    if (tablaAusente(errPrevia))
      return { ok: false, status: 503, error: 'Las automatizaciones aún no están activas en la base de datos' }
    return { ok: false, status: 500, error: 'No se pudo leer la automatización' }
  }
  if (!previa) return { ok: false, status: 404, error: 'Automatización no encontrada' }
  const { data, error } = await sb
    .from(TABLA_AUTOMATIZACIONES)
    .update({ ...leida.valor, updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .select('id,nombre,activa,prioridad,disparador,acciones,created_at')
    .single()
  if (error || !data)
    return { ok: false, status: 500, error: `No se pudo guardar la automatización: ${svcError(error)}` }
  const fila = data as FilaAutomatizacionBd
  await auditar(sb, tenantId, userId, 'update', fila.id, {
    nombre: leida.valor.nombre,
    disparador: leida.valor.disparador.tipo,
    acciones: leida.valor.acciones.length,
    activa: leida.valor.activa,
  })
  const guardada = interpretarFila(fila)
  if (!guardada) return { ok: false, status: 500, error: 'La automatización guardada no se pudo leer' }
  return { ok: true, automatizacion: guardada }
}

export async function eliminarAutomatizacion(
  sb: SupabaseClient,
  tenantId: string,
  userId: string | null,
  id: string
): Promise<{ ok: true } | { ok: false; status: 400 | 404 | 500 | 503; error: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, status: 400, error: 'Automatización no válida' }
  const { data: previa, error: errPrevia } = await sb
    .from(TABLA_AUTOMATIZACIONES)
    .select('id,nombre')
    .eq('tenant_id', tenantId)
    .eq('id', id)
    .maybeSingle()
  if (errPrevia) {
    if (tablaAusente(errPrevia))
      return { ok: false, status: 503, error: 'Las automatizaciones aún no están activas en la base de datos' }
    return { ok: false, status: 500, error: 'No se pudo leer la automatización' }
  }
  if (!previa) return { ok: false, status: 404, error: 'Automatización no encontrada' }
  const { error } = await sb.from(TABLA_AUTOMATIZACIONES).delete().eq('tenant_id', tenantId).eq('id', id)
  if (error) return { ok: false, status: 500, error: `No se pudo borrar la automatización: ${svcError(error)}` }
  await auditar(sb, tenantId, userId, 'delete', id, { nombre: (previa as { nombre?: string }).nombre ?? '' })
  return { ok: true }
}

async function registrarEvento(
  sb: SupabaseClient,
  tenantId: string,
  conversationId: string,
  kind: string,
  data: Record<string, unknown>
): Promise<boolean> {
  const { error } = await sb
    .from('conversation_events')
    .insert({ tenant_id: tenantId, conversation_id: conversationId, kind, data })
  if (error) console.error(`[automatizaciones] no se pudo registrar el evento '${kind}':`, error.message)
  return !error
}

async function cargarConversacion(
  sb: SupabaseClient,
  tenantId: string,
  conversationId: string
): Promise<{ ok: true; conv: FilaConv | null } | { ok: false; error: string }> {
  const { data, error } = await sb
    .from('conversations')
    .select('id,external_id,channel,status,ai_mode,contact_id,contact_external_id,labels,last_inbound_at,assignee_id')
    .eq('tenant_id', tenantId)
    .eq('id', conversationId)
    .maybeSingle()
  if (error) return { ok: false, error: `No se pudo leer la conversación: ${error.message}` }
  return { ok: true, conv: (data as FilaConv | null) ?? null }
}

async function cargarVariables(sb: SupabaseClient, tenantId: string, conv: FilaConv): Promise<VariablesMensaje> {
  let nombre = ''
  if (conv.contact_id) {
    const { data, error } = await sb
      .from('contacts')
      .select('full_name')
      .eq('tenant_id', tenantId)
      .eq('id', conv.contact_id)
      .maybeSingle()
    if (!error && data) nombre = nombreDePila((data as { full_name?: string | null }).full_name)
  }
  const { data: cfgRow } = await sb
    .from('integration_settings')
    .select('value')
    .eq('tenant_id', tenantId)
    .eq('key', CLAVE_CONFIG_AGENTE)
    .maybeSingle()
  const guion = leerConfigAgente((cfgRow as { value?: string } | null)?.value ?? null).guion
  return { nombre, negocio: guion.negocio, enlaceAgenda: guion.enlaceAgenda }
}

async function actualizarRun(
  sb: SupabaseClient,
  tenantId: string,
  runId: string,
  parche: Record<string, unknown>
): Promise<void> {
  const { error } = await sb
    .from(TABLA_RUNS)
    .update({ ...parche, updated_at: new Date().toISOString() })
    .eq('tenant_id', tenantId)
    .eq('id', runId)
  if (error) console.error('[automatizaciones] no se pudo actualizar la ejecución:', error.message)
}

type ResultadoEjecucion =
  | { ok: true; estado: 'completado' | 'esperando' | 'omitido'; paso: number; motivo?: string }
  | { ok: false; estado: 'error'; error: string }

async function omitirRun(
  sb: SupabaseClient,
  tenantId: string,
  run: FilaRun,
  conversationId: string,
  motivo: string,
  paso: number
): Promise<ResultadoEjecucion> {
  await actualizarRun(sb, tenantId, run.id, {
    estado: 'omitido',
    paso,
    datos: { ...(run.datos ?? {}), motivo },
  })
  await registrarEvento(sb, tenantId, conversationId, 'automatizacion_omitida', {
    run_id: run.id,
    automation_id: run.automation_id,
    motivo,
  })
  return { ok: true, estado: 'omitido', paso, motivo }
}

async function ejecutarAcciones(
  sb: SupabaseClient,
  tenantId: string,
  run: FilaRun,
  aut: FilaAutomatizacionGuardada,
  deps: DepsAutomatizacion
): Promise<ResultadoEjecucion> {
  const cargada = await cargarConversacion(sb, tenantId, run.conversation_id)
  if (!cargada.ok) return { ok: false, estado: 'error', error: cargada.error }
  const conv = cargada.conv
  if (!conv) return omitirRun(sb, tenantId, run, run.conversation_id, 'conversacion_no_encontrada', run.paso)
  let labelsActuales = Array.isArray(conv.labels) ? conv.labels : []
  if (labelsActuales.includes('no-contactar')) return omitirRun(sb, tenantId, run, conv.id, 'no_contactar', run.paso)
  if (conv.status === 'resuelta') return omitirRun(sb, tenantId, run, conv.id, 'resuelta', run.paso)

  const variables = await cargarVariables(sb, tenantId, conv)
  let paso = Math.max(0, run.paso)
  let falloEnvio = false

  for (let i = paso; i < aut.acciones.length; i++) {
    const accion = aut.acciones[i]
    const ahora = deps.ahora?.() ?? new Date()
    try {
      switch (accion.tipo) {
        case 'enviar_mensaje': {
          const ventana = estadoVentana(conv.channel, 'ia', conv.last_inbound_at, ahora)
          if (!ventana.abierta) return omitirRun(sb, tenantId, run, conv.id, 'ventana_cerrada', i)
          const texto = renderizarMensaje(accion.texto, variables)
          if (!texto) throw new Error('El mensaje de la automatización quedó vacío tras sustituir los datos que faltan')
          await registrarEvento(sb, tenantId, conv.id, 'automatizacion_intento', {
            run_id: run.id,
            automation_id: aut.id,
            paso: i,
            texto,
          })
          falloEnvio = true
          const { messageId } = await deps.enviar({
            conversationExternalId: conv.external_id,
            contactExternalId: conv.contact_external_id ?? '',
            canal: conv.channel,
            texto,
          })
          falloEnvio = false
          const reg = await registrarMensaje(sb, tenantId, {
            externalId: messageId ?? `auto-${run.id}-${i}`,
            conversationExternalId: conv.external_id,
            contactExternalId: conv.contact_external_id,
            canal: conv.channel,
            direccion: 'saliente',
            autor: 'ia',
            texto,
            enviadoEn: ahora.toISOString(),
          })
          if (!reg.ok) console.error('[automatizaciones] mensaje enviado sin guardar:', reg.error)
          await registrarEvento(sb, tenantId, conv.id, 'automatizacion_envio', {
            run_id: run.id,
            automation_id: aut.id,
            paso: i,
            message_id: messageId,
          })
          break
        }
        case 'etiquetar': {
          const fusion = [...new Set([...labelsActuales, ...accion.etiquetas])].slice(0, MAX_ETIQUETAS)
          if (fusion.length !== labelsActuales.length || fusion.some((e, idx) => e !== labelsActuales[idx])) {
            const { error } = await sb
              .from('conversations')
              .update({ labels: fusion, updated_at: new Date().toISOString() })
              .eq('tenant_id', tenantId)
              .eq('id', conv.id)
            if (error) throw new Error(`No se pudieron guardar las etiquetas: ${error.message}`)
            await registrarEvento(sb, tenantId, conv.id, 'etiquetas', {
              de: labelsActuales,
              a: fusion,
              por: 'automatizacion',
            })
            labelsActuales = fusion
            conv.labels = fusion
          }
          break
        }
        case 'pasar_a_ia': {
          const { error } = await sb
            .from('conversations')
            .update({ ai_mode: accion.modo, status: 'pendiente', snoozed_until: null, updated_at: ahora.toISOString() })
            .eq('tenant_id', tenantId)
            .eq('id', conv.id)
          if (error) throw new Error(`No se pudo pasar la conversación a la IA: ${error.message}`)
          await registrarEvento(sb, tenantId, conv.id, 'modo_ia', {
            de: conv.ai_mode,
            a: accion.modo,
            por: 'automatizacion',
          })
          conv.ai_mode = accion.modo
          conv.status = 'pendiente'
          break
        }
        case 'pausar_ia': {
          const estado = conv.status === 'pendiente' ? 'abierta' : conv.status
          const { error } = await sb
            .from('conversations')
            .update({ ai_mode: 'off', status: estado, updated_at: ahora.toISOString() })
            .eq('tenant_id', tenantId)
            .eq('id', conv.id)
          if (error) throw new Error(`No se pudo pausar la IA: ${error.message}`)
          await registrarEvento(sb, tenantId, conv.id, 'modo_ia', { de: conv.ai_mode, a: 'off', por: 'automatizacion' })
          conv.ai_mode = 'off'
          conv.status = estado
          if (accion.asignar && !conv.assignee_id) {
            const asignado = await asignarRoundRobin(sb, tenantId, conv.id)
            if (asignado) conv.assignee_id = asignado
          }
          break
        }
        case 'cambiar_estado': {
          const { error } = await sb
            .from('conversations')
            .update({
              status: accion.estado,
              ...(accion.estado === 'resuelta' ? { snoozed_until: null } : {}),
              updated_at: ahora.toISOString(),
            })
            .eq('tenant_id', tenantId)
            .eq('id', conv.id)
          if (error) throw new Error(`No se pudo cambiar el estado: ${error.message}`)
          await registrarEvento(sb, tenantId, conv.id, 'estado', {
            de: conv.status,
            a: accion.estado,
            por: 'automatizacion',
          })
          conv.status = accion.estado
          break
        }
        case 'esperar': {
          const minutos = minutosDeEspera(accion)
          // Solo se programa si el lead escribió y el envío cae dentro de su ventana de 24 h. Sin entrante no hay
          // seguimiento: nunca se escribe en frío.
          const programado = programarSeguimiento({
            baseInboundAt: conv.last_inbound_at,
            ahora,
            offsetMin: minutos,
          })
          if (!programado.ok) return omitirRun(sb, tenantId, run, conv.id, programado.motivo, i)

          // Límites (1 activo por conversación, 200 pendientes por subcuenta) e idempotencia se comprueban y
          // escriben dentro de `conversation_outbox_encolar`, con un candado por subcuenta en PostgreSQL: dos
          // peticiones concurrentes no pueden pasar ambas.
          const { data: resultado, error } = await sb.rpc('conversation_outbox_encolar', {
            p_tenant_id: tenantId,
            p_conversation_id: conv.id,
            p_run_id: run.id,
            p_paso: i,
            p_base_inbound_at: programado.baseInboundAt,
            p_due_at: programado.dueAt,
            p_solo_si_sin_respuesta: accion.solo_si_sin_respuesta,
          })
          if (error) throw new Error(`No se pudo programar el seguimiento: ${error.message}`)
          const estadoEncolado = typeof resultado === 'string' ? resultado : ''
          if (estadoEncolado === 'limite_conversacion' || estadoEncolado === 'limite_pendientes_tenant')
            return omitirRun(sb, tenantId, run, conv.id, estadoEncolado, i)
          if (estadoEncolado === 'no_encontrado')
            throw new Error('No se pudo programar el seguimiento: la ejecución no pertenece a la conversación')
          if (estadoEncolado === 'duplicado') {
            // Ya existía (corte entre el INSERT y el UPDATE del run): se reutiliza, nunca se duplica.
            const { data: existente, error: errExistente } = await sb
              .from(TABLA_OUTBOX)
              .select('estado')
              .eq('tenant_id', tenantId)
              .eq('run_id', run.id)
              .eq('paso', i)
              .maybeSingle()
            if (errExistente) throw new Error(`No se pudo comprobar el seguimiento existente: ${errExistente.message}`)
            const estadoExistente = (existente as { estado?: string } | null)?.estado
            if (estadoExistente && estadoExistente !== 'pendiente' && estadoExistente !== 'enviando')
              return omitirRun(sb, tenantId, run, conv.id, 'seguimiento_ya_resuelto', i)
          } else if (estadoEncolado !== 'ok') {
            throw new Error('No se pudo programar el seguimiento: respuesta inesperada')
          }
          paso = i + 1
          await actualizarRun(sb, tenantId, run.id, {
            estado: 'esperando',
            paso,
            ultimo_entrante_en: conv.last_inbound_at,
          })
          await registrarEvento(sb, tenantId, conv.id, 'automatizacion_espera', {
            run_id: run.id,
            automation_id: aut.id,
            paso: i,
            hasta: programado.dueAt,
            base_inbound_at: programado.baseInboundAt,
            solo_si_sin_respuesta: accion.solo_si_sin_respuesta,
          })
          return { ok: true, estado: 'esperando', paso }
        }
        default:
          throw new Error('Acción no válida')
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'error de automatización'
      await actualizarRun(sb, tenantId, run.id, {
        estado: 'error',
        paso: i,
        datos: { ...(run.datos ?? {}), error: msg },
      })
      await registrarEvento(sb, tenantId, conv.id, 'automatizacion_error', {
        run_id: run.id,
        automation_id: aut.id,
        paso: i,
        error: msg,
      })
      if (falloEnvio) {
        const { error: errTraspaso } = await sb
          .from('conversations')
          .update({ status: 'abierta', ai_mode: 'off', updated_at: new Date().toISOString() })
          .eq('tenant_id', tenantId)
          .eq('id', conv.id)
        if (errTraspaso)
          console.error('[automatizaciones] no se pudo traspasar tras fallo de envío:', errTraspaso.message)
        await registrarEvento(sb, tenantId, conv.id, 'traspaso', {
          motivo: `automatizacion_envio_error: ${msg}`.slice(0, 200),
          run_id: run.id,
        })
      }
      return { ok: false, estado: 'error', error: msg }
    }
  }

  await actualizarRun(sb, tenantId, run.id, { estado: 'completado', paso: aut.acciones.length })
  return { ok: true, estado: 'completado', paso: aut.acciones.length }
}

/**
 * Un mensaje nuevo del lead reinicia sus seguimientos: las esperas pendientes de esa conversación se omiten para
 * que no salga un mensaje viejo encima del nuevo contexto. Las que ya están en `enviando` no se tocan a mitad de
 * envío (las reclama un worker).
 */
async function cancelarSeguimientosPendientes(
  sb: SupabaseClient,
  tenantId: string,
  conversationId: string,
  motivo: string,
  mensajeId?: string
): Promise<void> {
  try {
    const { data, error } = await sb
      .from(TABLA_OUTBOX)
      .select('id,run_id')
      .eq('tenant_id', tenantId)
      .eq('conversation_id', conversationId)
      .eq('estado', 'pendiente')
      .limit(5)
    if (tablaAusente(error)) return
    if (error) {
      console.warn('[automatizaciones] no se pudieron cancelar seguimientos pendientes:', error.message)
      return
    }
    const pendientes = (data ?? []) as { id: string; run_id: string }[]
    if (pendientes.length === 0) return

    // Un reintento del mismo mensaje no cancela el seguimiento que ese mensaje ya programó.
    let delMismoMensaje = new Set<string>()
    if (mensajeId) {
      const runIds = [...new Set(pendientes.map((p) => p.run_id))]
      const { data: runs, error: errRuns } = await sb
        .from(TABLA_RUNS)
        .select('id,trigger_message_id')
        .eq('tenant_id', tenantId)
        .in('id', runIds)
      if (errRuns) {
        console.warn('[automatizaciones] no se pudieron comprobar los seguimientos pendientes:', errRuns.message)
        return
      }
      delMismoMensaje = new Set(
        ((runs ?? []) as { id: string; trigger_message_id?: string }[])
          .filter((r) => r.trigger_message_id === mensajeId)
          .map((r) => r.id)
      )
    }

    for (const fila of pendientes) {
      if (delMismoMensaje.has(fila.run_id)) continue
      // Condicional: si otro worker lo reclamó entre la lectura y esta escritura, no se toca a mitad de envío.
      const { data: cancelada, error: errCancel } = await sb
        .from(TABLA_OUTBOX)
        .update({ estado: 'omitido', motivo })
        .eq('tenant_id', tenantId)
        .eq('id', fila.id)
        .eq('estado', 'pendiente')
        .select('id')
        .maybeSingle()
      if (errCancel) {
        console.error('[automatizaciones] no se pudo cancelar un seguimiento pendiente:', errCancel.message)
        continue
      }
      if (!cancelada) continue
      await actualizarRun(sb, tenantId, fila.run_id, { estado: 'omitido' })
    }
  } catch (e) {
    console.warn(
      '[automatizaciones] no se pudieron cancelar seguimientos pendientes:',
      e instanceof Error ? e.message : e
    )
  }
}

export type EventoEntrante = { mensajeId: string; texto: string }

export type ResultadoAutomatizacionEntrante =
  | {
      ok: true
      maneja: boolean
      automatizacionId?: string
      estado?: string
      motivo?: string
      yaProcesado?: boolean
      sinMigracion?: boolean
      error?: string
    }
  | { ok: false; error: string }

/**
 * Evalúa las automatizaciones activas para un mensaje entrante nuevo. `deps.enviar` es el adaptador del canal.
 * Devuelve `maneja: true` cuando la regla respondió o tomó el control (el orquestador de IA debe callarse);
 * `maneja: false` cuando no hubo regla o solo etiquetó/cambió el modo (la IA puede seguir).
 */
export async function procesarAutomatizacionesEntrante(
  sb: SupabaseClient,
  tenantId: string,
  conversationId: string,
  evento: EventoEntrante,
  deps: DepsAutomatizacion
): Promise<ResultadoAutomatizacionEntrante> {
  await cancelarSeguimientosPendientes(sb, tenantId, conversationId, 'respondio_lead', evento.mensajeId)
  const { data: filas, error: errReglas } = await sb
    .from(TABLA_AUTOMATIZACIONES)
    .select('id,nombre,activa,prioridad,disparador,acciones,created_at')
    .eq('tenant_id', tenantId)
    .eq('activa', true)
    .limit(LIMITE_LISTADO)
  if (tablaAusente(errReglas)) return { ok: true, maneja: false, sinMigracion: true }
  if (errReglas) return { ok: false, error: 'No se pudieron leer las automatizaciones' }
  const reglas = ordenarReglas(
    ((filas ?? []) as FilaAutomatizacionBd[])
      .map(interpretarFila)
      .filter((r): r is FilaAutomatizacionGuardada => r !== null)
  )
  if (reglas.length === 0) return { ok: true, maneja: false }

  const cargada = await cargarConversacion(sb, tenantId, conversationId)
  if (!cargada.ok) return { ok: false, error: cargada.error }
  const conv = cargada.conv
  if (!conv) return { ok: false, error: 'conversación no encontrada' }
  const labels = Array.isArray(conv.labels) ? conv.labels : []
  if (labels.includes('no-contactar')) return { ok: true, maneja: false, motivo: 'no_contactar' }

  let esPrimerMensaje = false
  const necesitaPrimer = reglas.some((r) => r.disparador.tipo === 'primer_mensaje')
  if (necesitaPrimer) {
    const { count, error } = await sb
      .from('conversation_messages')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('conversation_id', conv.id)
      .eq('direction', 'entrante')
    if (!error && count === 1) esPrimerMensaje = true
  }

  let origen: string | null = null
  let publicacion: string | null = null
  const necesitaOrigen = reglas.some((r) => r.disparador.tipo === 'origen')
  if (necesitaOrigen) {
    const { data, error } = await sb
      .from('conversation_events')
      .select('data')
      .eq('tenant_id', tenantId)
      .eq('conversation_id', conv.id)
      .eq('kind', 'origen')
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle()
    if (!error && data) {
      const d = ((data as { data?: unknown }).data ?? {}) as Record<string, unknown>
      origen = typeof d.tipo === 'string' ? d.tipo : null
      publicacion = typeof d.publicacion === 'string' ? d.publicacion : null
    }
  }

  const aut = elegirAutomatizacion(reglas, {
    texto: evento.texto,
    canal: conv.channel,
    origen,
    publicacion,
    esPrimerMensaje,
  })
  if (!aut) return { ok: true, maneja: false }
  const maneja = automatizacionManejaMensaje(aut)

  const { data: runData, error: errRun } = await sb
    .from(TABLA_RUNS)
    .upsert(
      {
        tenant_id: tenantId,
        automation_id: aut.id,
        conversation_id: conv.id,
        trigger_message_id: evento.mensajeId,
        estado: 'en_curso',
        paso: 0,
        ultimo_entrante_en: conv.last_inbound_at,
        datos: {},
      },
      { onConflict: 'tenant_id,automation_id,conversation_id,trigger_message_id', ignoreDuplicates: true }
    )
    .select('id,automation_id,conversation_id,estado,paso,ultimo_entrante_en,datos')
    .maybeSingle()
  if (errRun) return { ok: false, error: `No se pudo registrar la ejecución: ${errRun.message}` }
  if (!runData) return { ok: true, maneja, automatizacionId: aut.id, yaProcesado: true }

  const run = runData as FilaRun
  const res = await ejecutarAcciones(sb, tenantId, run, aut, deps)
  if (!res.ok) {
    return { ok: true, maneja, automatizacionId: aut.id, estado: res.estado, error: res.error }
  }
  return {
    ok: true,
    maneja,
    automatizacionId: aut.id,
    estado: res.estado,
    ...(res.motivo ? { motivo: res.motivo } : {}),
  }
}

export type ResultadoOutbox =
  | {
      ok: true
      procesadas: number
      enviadas: number
      omitidas: number
      errores: number
      recuperadas?: number
      truncada?: boolean
      limiteDiario?: boolean
      sinMigracion?: boolean
    }
  | { ok: false; error: string }

async function marcarOutbox(
  sb: SupabaseClient,
  tenantId: string,
  id: string,
  parche: Record<string, unknown>
): Promise<void> {
  const { error } = await sb.from(TABLA_OUTBOX).update(parche).eq('tenant_id', tenantId).eq('id', id)
  if (error) console.error('[automatizaciones] no se pudo actualizar la cola:', error.message)
}

/**
 * Procesa los pasos con espera que ya tocan en esta subcuenta. Cada fila se reclama antes de ejecutarse; si el lead
 * contestó, una persona tomó la conversación, se marcó `no-contactar` o la ventana de 24 h se cerró, se omite.
 */
export async function procesarOutboxTenant(
  sb: SupabaseClient,
  tenantId: string,
  deps: DepsAutomatizacion,
  opts: { deadline: number; ahora?: Date; limite?: number }
): Promise<ResultadoOutbox> {
  const ahora = opts.ahora ?? deps.ahora?.() ?? new Date()
  const limite = Math.min(Math.max(opts.limite ?? MAX_OUTBOX_POR_PASADA, 1), MAX_OUTBOX_POR_PASADA)
  const resumen = {
    procesadas: 0,
    enviadas: 0,
    omitidas: 0,
    errores: 0,
    recuperadas: 0,
    truncada: false,
    limiteDiario: false,
  }

  // Claims vencidos: un worker pudo morir después de reclamar y antes de terminar. No se reintenta a ciegas
  // (podría duplicar el mensaje): la fila queda en error y la conversación pasa a una persona.
  const corteClaim = new Date(ahora.getTime() - MAX_CLAIM_SEGUIMIENTO_MS).toISOString()
  const { data: vencidas, error: errVencidas } = await sb
    .from(TABLA_OUTBOX)
    .select('id,conversation_id,run_id')
    .eq('tenant_id', tenantId)
    .eq('estado', 'enviando')
    .lte('claimed_at', corteClaim)
    .limit(limite)
  if (tablaAusente(errVencidas)) {
    return { ok: true, procesadas: 0, enviadas: 0, omitidas: 0, errores: 0, sinMigracion: true }
  }
  if (errVencidas) return { ok: false, error: `No se pudieron revisar los envíos trabados: ${errVencidas.message}` }
  for (const v of (vencidas ?? []) as { id: string; conversation_id: string; run_id: string }[]) {
    const { data: recuperada, error: errRecuperar } = await sb
      .from(TABLA_OUTBOX)
      .update({ estado: 'error', motivo: 'claim_vencido' })
      .eq('tenant_id', tenantId)
      .eq('id', v.id)
      .eq('estado', 'enviando')
      .lte('claimed_at', corteClaim)
      .select('id')
      .maybeSingle()
    if (errRecuperar) {
      console.error('[automatizaciones] no se pudo recuperar un claim vencido:', errRecuperar.message)
      resumen.errores++
      continue
    }
    if (!recuperada) continue // otro worker lo recuperó antes: no se duplica el traspaso
    await actualizarRun(sb, tenantId, v.run_id, { estado: 'error' })
    const { error: errTraspaso } = await sb
      .from('conversations')
      .update({ status: 'abierta', ai_mode: 'off', updated_at: ahora.toISOString() })
      .eq('tenant_id', tenantId)
      .eq('id', v.conversation_id)
    if (errTraspaso) console.error('[automatizaciones] no se pudo traspasar un claim vencido:', errTraspaso.message)
    await registrarEvento(sb, tenantId, v.conversation_id, 'traspaso', { motivo: 'seguimiento_claim_vencido' })
    resumen.recuperadas++
    resumen.errores++
  }

  // Límite diario por subcuenta: cuenta los pasos enviados hoy (día UTC). Si no se puede contar, no se envía.
  const inicioDiaMs = Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate())
  const { count: enviadasHoy, error: errHoy } = await sb
    .from(TABLA_OUTBOX)
    .select('id', { count: 'exact', head: true })
    .eq('tenant_id', tenantId)
    .eq('estado', 'enviado')
    .gte('sent_at', new Date(inicioDiaMs).toISOString())
    .lte('sent_at', new Date(inicioDiaMs + 86_400_000 - 1).toISOString())
  if (errHoy) return { ok: false, error: `No se pudieron contar los seguimientos de hoy: ${errHoy.message}` }
  let enviadasCuenta = enviadasHoy ?? 0

  const { data, error } = await sb
    .from(TABLA_OUTBOX)
    .select('id,conversation_id,run_id,paso,solo_si_sin_respuesta,base_inbound_at')
    .eq('tenant_id', tenantId)
    .eq('estado', 'pendiente')
    .lte('due_at', ahora.toISOString())
    .order('due_at', { ascending: true })
    .limit(limite)
  if (tablaAusente(error)) {
    return { ok: true, procesadas: 0, enviadas: 0, omitidas: 0, errores: 0, sinMigracion: true }
  }
  if (error) return { ok: false, error: `No se pudo leer la cola: ${error.message}` }

  const filas = (data ?? []) as FilaOutbox[]
  for (const fila of filas) {
    if (Date.now() >= opts.deadline) {
      resumen.truncada = true
      break
    }
    if (enviadasCuenta >= MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT) {
      resumen.truncada = true
      resumen.limiteDiario = true
      break
    }
    resumen.procesadas++
    // Reclamo y cupo diario van en la misma función SQL con candado por subcuenta: dos workers no pueden
    // reservar el mismo hueco del límite diario a la vez.
    const { data: resultadoClaim, error: errClaim } = await sb.rpc('conversation_outbox_reclamar', {
      p_tenant_id: tenantId,
      p_id: fila.id,
    })
    if (errClaim) {
      resumen.errores++
      continue
    }
    const estadoClaim = typeof resultadoClaim === 'string' ? resultadoClaim : ''
    if (estadoClaim === 'limite_diario') {
      resumen.truncada = true
      resumen.limiteDiario = true
      break
    }
    if (estadoClaim === 'no_reclamada') continue // otro worker la reclamó antes: no es error
    if (estadoClaim !== 'ok') {
      resumen.errores++
      continue
    }

    const { data: runData, error: errRun } = await sb
      .from(TABLA_RUNS)
      .select('id,automation_id,conversation_id,estado,paso,ultimo_entrante_en,datos')
      .eq('tenant_id', tenantId)
      .eq('id', fila.run_id)
      .maybeSingle()
    if (errRun || !runData) {
      await marcarOutbox(sb, tenantId, fila.id, {
        estado: 'error',
        motivo: 'No se pudo leer la ejecución de la automatización',
      })
      resumen.errores++
      continue
    }
    const run = runData as FilaRun
    if (run.estado !== 'esperando') {
      await marcarOutbox(sb, tenantId, fila.id, { estado: 'omitido', motivo: 'run_no_esperando' })
      resumen.omitidas++
      continue
    }

    const { data: autData, error: errAut } = await sb
      .from(TABLA_AUTOMATIZACIONES)
      .select('id,nombre,activa,prioridad,disparador,acciones,created_at')
      .eq('tenant_id', tenantId)
      .eq('id', run.automation_id)
      .maybeSingle()
    if (errAut || !autData) {
      await marcarOutbox(sb, tenantId, fila.id, {
        estado: 'error',
        motivo: 'No se pudo leer la automatización',
      })
      resumen.errores++
      continue
    }
    const aut = interpretarFila(autData as FilaAutomatizacionBd)
    if (!aut) {
      await marcarOutbox(sb, tenantId, fila.id, { estado: 'omitido', motivo: 'automatizacion_no_valida' })
      await actualizarRun(sb, tenantId, run.id, {
        estado: 'omitido',
        datos: { ...(run.datos ?? {}), motivo: 'automatizacion_no_valida' },
      })
      resumen.omitidas++
      continue
    }
    if (!aut.activa) {
      await marcarOutbox(sb, tenantId, fila.id, { estado: 'omitido', motivo: 'automatizacion_inactiva' })
      await actualizarRun(sb, tenantId, run.id, {
        estado: 'omitido',
        datos: { ...(run.datos ?? {}), motivo: 'automatizacion_inactiva' },
      })
      resumen.omitidas++
      continue
    }
    if (Number.isInteger(fila.paso) && aut.acciones[fila.paso as number]?.tipo !== 'esperar') {
      await marcarOutbox(sb, tenantId, fila.id, { estado: 'omitido', motivo: 'automatizacion_cambiada' })
      await actualizarRun(sb, tenantId, run.id, {
        estado: 'omitido',
        datos: { ...(run.datos ?? {}), motivo: 'automatizacion_cambiada' },
      })
      resumen.omitidas++
      continue
    }

    const cargada = await cargarConversacion(sb, tenantId, run.conversation_id)
    if (!cargada.ok) {
      await marcarOutbox(sb, tenantId, fila.id, { estado: 'error', motivo: 'No se pudo leer la conversación' })
      resumen.errores++
      continue
    }
    const conv = cargada.conv
    let motivo: string | null = null
    const base = fila.base_inbound_at ?? run.ultimo_entrante_en ?? conv?.last_inbound_at ?? null
    if (!conv) motivo = 'conversacion_no_encontrada'
    else if ((conv.labels ?? []).includes('no-contactar')) motivo = 'no_contactar'
    else if (conv.status === 'resuelta') motivo = 'resuelta'
    else if (!base || !Number.isFinite(Date.parse(base))) motivo = 'sin_entrante'
    else if (!dentroDeVentanaSeguimiento(base, ahora)) motivo = 'ventana_cerrada'
    else if (!estadoVentana(conv.channel, 'ia', conv.last_inbound_at, ahora).abierta) motivo = 'ventana_cerrada'
    else {
      // Se miran SIEMPRE los mensajes posteriores al entrante base: una persona que contesta cancela el seguimiento
      // aunque la espera se programara con `solo_si_sin_respuesta = false`. Conteos dirigidos: no se pierde una
      // respuesta humana o del lead aunque haya muchos mensajes en el hilo.
      const { count: humanos, error: errHumanos } = await sb
        .from('conversation_messages')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .eq('conversation_id', conv.id)
        .eq('author', 'humano')
        .gt('sent_at', base)
      if (errHumanos) motivo = 'no_comprobable'
      else if ((humanos ?? 0) > 0) motivo = 'humano_atiende'
      else if (fila.solo_si_sin_respuesta) {
        const { count: entrantes, error: errEntrantes } = await sb
          .from('conversation_messages')
          .select('id', { count: 'exact', head: true })
          .eq('tenant_id', tenantId)
          .eq('conversation_id', conv.id)
          .eq('direction', 'entrante')
          .gt('sent_at', base)
        if (errEntrantes) motivo = 'no_comprobable'
        else if ((entrantes ?? 0) > 0) motivo = 'respondio_lead'
      }
    }

    if (motivo) {
      await marcarOutbox(sb, tenantId, fila.id, { estado: 'omitido', motivo })
      await actualizarRun(sb, tenantId, run.id, {
        estado: 'omitido',
        datos: { ...(run.datos ?? {}), motivo },
      })
      await registrarEvento(sb, tenantId, fila.conversation_id, 'automatizacion_omitida', {
        run_id: run.id,
        automation_id: aut.id,
        motivo,
      })
      resumen.omitidas++
      continue
    }

    const res = await ejecutarAcciones(sb, tenantId, run, aut, deps)
    if (!res.ok) {
      await marcarOutbox(sb, tenantId, fila.id, {
        estado: 'error',
        motivo: res.error.slice(0, 200),
      })
      resumen.errores++
      continue
    }
    if (res.estado === 'omitido') {
      await marcarOutbox(sb, tenantId, fila.id, { estado: 'omitido', motivo: res.motivo ?? 'omitida' })
      resumen.omitidas++
      continue
    }
    await marcarOutbox(sb, tenantId, fila.id, {
      estado: 'enviado',
      sent_at: ahora.toISOString(),
    })
    resumen.enviadas++
    enviadasCuenta++
  }
  return { ok: true, ...resumen }
}
