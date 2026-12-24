import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { cliente } from './fixtures/supabase-memoria.mjs'
import {
  automatizacionManejaMensaje,
  disparadorCoincide,
  elegirAutomatizacion,
  leerAutomatizacion,
  palabraCoincide,
  renderizarMensaje,
} from '../lib/conversaciones/automatizaciones.ts'
import {
  actualizarAutomatizacion,
  crearAutomatizacion,
  eliminarAutomatizacion,
  listarAutomatizaciones,
  procesarAutomatizacionesEntrante,
  procesarOutboxTenant,
} from '../lib/conversaciones/automatizaciones-bd.ts'
import {
  dentroDeVentanaSeguimiento,
  MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT,
  MAX_SEGUIMIENTOS_PENDIENTES_TENANT,
  programarSeguimiento,
} from '../lib/conversaciones/seguimientos.ts'

// Automatizaciones de conversaciones sobre GHL. Pruebas del motor puro, de la ejecución con base en memoria y de
// las invariantes de seguridad del SQL/rutas/UI (no hay navegador ni BD real en CI).

const T = 'T'
const OTRO = 'OTRO'
const AHORA = new Date('2026-12-18T12:00:00Z')
const hace = (h) => new Date(AHORA.getTime() - h * 3_600_000).toISOString()

const reglaBase = (extra = {}) => ({
  nombre: 'Guía por palabra clave',
  activa: true,
  prioridad: 100,
  disparador: { tipo: 'palabra_clave', palabras: ['guia'], coincidencia: 'contiene', canales: [] },
  acciones: [{ tipo: 'enviar_mensaje', texto: 'Hola {{nombre}}, te paso la guía de {{negocio}}.' }],
  ...extra,
})

// Simula las funciones SQL `conversation_outbox_encolar` y `conversation_outbox_reclamar`. El candado por
// subcuenta encadena las llamadas igual que `pg_advisory_xact_lock`: la segunda espera y ya ve la fila de la primera.
function rpcCola(db, ahora) {
  const colas = (db.__colas ??= new Map())
  const serializar = (tenantId, fn) => {
    const previa = colas.get(tenantId) ?? Promise.resolve()
    const turno = previa.then(fn, fn)
    colas.set(
      tenantId,
      turno.then(
        () => {},
        () => {}
      )
    )
    return turno
  }
  return (nombre, args) => {
    const tenantId = args.p_tenant_id
    return serializar(tenantId, () => {
      const outbox = (db.conversation_outbox ??= [])
      if (nombre === 'conversation_outbox_encolar') {
        if (outbox.some((r) => r.tenant_id === tenantId && r.run_id === args.p_run_id && r.paso === args.p_paso))
          return { data: 'duplicado', error: null }
        const run = (db.conversation_automation_runs ?? []).find(
          (r) => r.id === args.p_run_id && r.tenant_id === tenantId && r.conversation_id === args.p_conversation_id
        )
        if (!run) return { data: 'no_encontrado', error: null }
        const activos = outbox.filter(
          (r) => r.tenant_id === tenantId && (r.estado === 'pendiente' || r.estado === 'enviando')
        )
        if (activos.some((r) => r.conversation_id === args.p_conversation_id))
          return { data: 'limite_conversacion', error: null }
        if (activos.length >= MAX_SEGUIMIENTOS_PENDIENTES_TENANT)
          return { data: 'limite_pendientes_tenant', error: null }
        outbox.push({
          id: crypto.randomUUID(),
          tenant_id: tenantId,
          conversation_id: args.p_conversation_id,
          run_id: args.p_run_id,
          paso: args.p_paso,
          base_inbound_at: args.p_base_inbound_at,
          due_at: args.p_due_at,
          estado: 'pendiente',
          solo_si_sin_respuesta: args.p_solo_si_sin_respuesta,
          created_at: ahora().toISOString(),
        })
        return { data: 'ok', error: null }
      }
      if (nombre === 'conversation_outbox_reclamar') {
        const dia = ahora().toISOString().slice(0, 10)
        const enviados = outbox.filter(
          (r) =>
            r.tenant_id === tenantId &&
            (r.estado === 'enviando' || (r.estado === 'enviado' && String(r.sent_at ?? '').slice(0, 10) === dia))
        ).length
        if (enviados >= MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT) return { data: 'limite_diario', error: null }
        const fila = outbox.find((r) => r.tenant_id === tenantId && r.id === args.p_id && r.estado === 'pendiente')
        if (!fila) return { data: 'no_reclamada', error: null }
        fila.estado = 'enviando'
        fila.claimed_at = ahora().toISOString()
        return { data: 'ok', error: null }
      }
      return { data: null, error: { message: `rpc no simulada: ${nombre}`, code: 'PGRST202' } }
    })
  }
}

function escenario({ reglas = [], conv = {}, eventos = [], mensajes = [], fallaEnvio = false } = {}) {
  let ahora = AHORA
  const db = {
    conversation_automations: reglas.map((r, i) => ({
      id: `a${i + 1}`,
      tenant_id: T,
      created_at: `2026-12-18T10:0${i}:00.000Z`,
      ...r,
    })),
    conversation_automation_runs: [],
    conversation_outbox: [],
    conversations: [
      {
        id: 'C1',
        tenant_id: T,
        source: 'ghl',
        external_id: 'g1',
        channel: 'instagram',
        status: 'abierta',
        ai_mode: 'off',
        contact_id: 'ct1',
        contact_external_id: 'k1',
        labels: [],
        last_inbound_at: hace(1),
        assignee_id: null,
        unread_count: 1,
        last_message_at: hace(1),
        first_reply_at: null,
        snoozed_until: null,
        ...conv,
      },
    ],
    conversation_messages: [
      {
        id: 'M1',
        tenant_id: T,
        conversation_id: 'C1',
        external_id: 'm1',
        direction: 'entrante',
        author: 'lead',
        body: 'hola',
        sent_at: hace(1),
      },
      ...mensajes,
    ],
    conversation_events: [...eventos],
    contacts: [{ id: 'ct1', tenant_id: T, full_name: 'Ana Pérez' }],
    integration_settings: [
      {
        tenant_id: T,
        key: 'conversaciones_agente',
        value: JSON.stringify({ negocio: 'Academia Demo', enlaceAgenda: 'https://cal.example.test/llamada' }),
      },
    ],
    audit_logs: [],
  }
  const llamadas = { enviar: [] }
  const deps = {
    ahora: () => ahora,
    enviar: async (p) => {
      if (fallaEnvio) throw new Error('GHL caído')
      llamadas.enviar.push(p)
      return { messageId: `out-${llamadas.enviar.length}` }
    },
  }
  return { db, sb: cliente(db, { rpc: rpcCola(db, () => ahora) }), deps, llamadas, setAhora: (d) => (ahora = d) }
}

const correr = (e, texto = 'quiero la guía', mensajeId = 'm1') =>
  procesarAutomatizacionesEntrante(e.sb, T, 'C1', { mensajeId, texto }, e.deps)

// ── Motor puro ────────────────────────────────────────────────────────────────────────────────────────────────

test('validación: nombre, disparador, acciones y límites de espera', () => {
  assert.equal(leerAutomatizacion(reglaBase()).ok, true)
  assert.equal(leerAutomatizacion(reglaBase({ nombre: '  ' })).ok, false)
  assert.equal(leerAutomatizacion(reglaBase({ acciones: [] })).ok, false)
  assert.equal(leerAutomatizacion(reglaBase({ disparador: { tipo: 'otro' } })).ok, false)
  assert.equal(
    leerAutomatizacion(reglaBase({ disparador: { tipo: 'palabra_clave', palabras: [], coincidencia: 'contiene' } })).ok,
    false
  )
  assert.equal(
    leerAutomatizacion(reglaBase({ acciones: [{ tipo: 'esperar', horas: 24, minutos: 0 }] })).ok,
    false,
    'una espera de 24 h cruza la ventana de Meta'
  )
  assert.equal(leerAutomatizacion(reglaBase({ acciones: [{ tipo: 'esperar', horas: 23, minutos: 0 }] })).ok, true)
  assert.equal(leerAutomatizacion(reglaBase({ acciones: [{ tipo: 'esperar', horas: 1, minutos: 0 }] })).ok, true)
  assert.equal(
    leerAutomatizacion(reglaBase({ acciones: [{ tipo: 'esperar', horas: 0, minutos: 30 }] })).ok,
    false,
    'un seguimiento no puede programarse a menos de 1 h'
  )
  assert.equal(leerAutomatizacion(reglaBase({ acciones: [{ tipo: 'esperar', horas: 23, minutos: 1 }] })).ok, false)
  assert.equal(
    leerAutomatizacion(
      reglaBase({
        acciones: [
          { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
          { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
        ],
      })
    ).ok,
    false,
    'solo se permite una espera por automatización'
  )
  assert.equal(leerAutomatizacion(reglaBase({ acciones: [{ tipo: 'enviar_mensaje', texto: '  ' }] })).ok, false)
  assert.equal(
    leerAutomatizacion(reglaBase({ disparador: { tipo: 'origen', origen: 'comentario', publicacion: 'http://x' } })).ok,
    false,
    'la publicación debe ser https o texto'
  )
})

test('palabra clave: sin tildes ni mayúsculas, contiene y exacta', () => {
  assert.equal(palabraCoincide('Quiero la GUÍA, porfa', ['guia'], 'contiene'), true)
  assert.equal(palabraCoincide('Quiero la GUÍA, porfa', ['guia'], 'exacta'), false)
  assert.equal(palabraCoincide('  guía ', ['guia'], 'exacta'), true)
  assert.equal(palabraCoincide('', ['guia'], 'contiene'), false)
})

test('disparador: canal, origen con publicación y primer mensaje', () => {
  const ctx = {
    texto: 'hola',
    canal: 'instagram',
    origen: 'comentario',
    publicacion: 'https://instagram.com/p/abc',
    esPrimerMensaje: true,
  }
  assert.equal(
    disparadorCoincide(
      { tipo: 'origen', origen: 'comentario', publicacion: 'https://instagram.com/p/abc', canales: [] },
      ctx
    ),
    true
  )
  assert.equal(
    disparadorCoincide(
      { tipo: 'origen', origen: 'comentario', publicacion: 'https://instagram.com/p/otra', canales: [] },
      ctx
    ),
    false
  )
  assert.equal(disparadorCoincide({ tipo: 'primer_mensaje', canales: ['tiktok'] }, ctx), false)
  assert.equal(disparadorCoincide({ tipo: 'primer_mensaje', canales: ['instagram'] }, ctx), true)
})

test('prioridad: gana la regla de mayor prioridad y una sola actúa', () => {
  const reglas = [
    { id: 'baja', ...reglaBase({ prioridad: 10 }) },
    { id: 'alta', ...reglaBase({ prioridad: 500 }) },
  ]
  const elegida = elegirAutomatizacion(reglas, {
    texto: 'guia',
    canal: 'instagram',
    origen: null,
    publicacion: null,
    esPrimerMensaje: false,
  })
  assert.equal(elegida.id, 'alta')
  assert.equal(automatizacionManejaMensaje(reglaBase({ acciones: [{ tipo: 'etiquetar', etiquetas: ['x'] }] })), false)
  assert.equal(automatizacionManejaMensaje(reglaBase({ acciones: [{ tipo: 'pausar_ia', asignar: false }] })), true)
})

test('render: sustituye variables, no deja etiquetas crudas y descarta enlaces no https', () => {
  assert.equal(
    renderizarMensaje('Hola {{nombre}}, soy de {{negocio}}. Agenda: {{enlace_agenda}}', {
      nombre: 'Ana',
      negocio: 'Academia Demo',
      enlaceAgenda: 'https://cal.example.test/llamada',
    }),
    'Hola Ana, soy de Academia Demo. Agenda: https://cal.example.test/llamada'
  )
  assert.equal(renderizarMensaje('Hola {{nombre}}', { nombre: '' }), 'Hola')
  assert.equal(renderizarMensaje('Agenda: {{enlace_agenda}}', { enlaceAgenda: 'javascript:alert(1)' }), 'Agenda:')
})

test('cola de seguimientos (puro): 1–23 h, ventana de 24 h y nunca en frío', () => {
  const base = hace(1)
  const ok = programarSeguimiento({ baseInboundAt: base, ahora: AHORA, offsetMin: 2 * 60 })
  assert.equal(ok.ok, true)
  assert.equal(ok.dueAt, new Date(AHORA.getTime() + 2 * 3_600_000).toISOString())
  assert.equal(ok.ventanaExpiraAt, new Date(Date.parse(base) + 24 * 3_600_000).toISOString())
  assert.deepEqual(programarSeguimiento({ baseInboundAt: null, ahora: AHORA, offsetMin: 120 }), {
    ok: false,
    motivo: 'sin_entrante',
  })
  assert.equal(
    programarSeguimiento({ baseInboundAt: hace(25), ahora: AHORA, offsetMin: 120 }).ok,
    false,
    'ventana cerrada'
  )
  assert.equal(
    programarSeguimiento({ baseInboundAt: base, ahora: AHORA, offsetMin: 30 }).motivo,
    'espera_invalida',
    'menos de 1 h no vale'
  )
  assert.equal(
    programarSeguimiento({ baseInboundAt: base, ahora: AHORA, offsetMin: 23 * 60 }).motivo,
    'fuera_de_ventana',
    'con 1 h ya gastada, 23 h más cruzan la ventana de 24 h'
  )
  assert.equal(dentroDeVentanaSeguimiento(base, AHORA), true)
  assert.equal(dentroDeVentanaSeguimiento(hace(25), AHORA), false)
  assert.equal(dentroDeVentanaSeguimiento(null, AHORA), false)
})

// ── Ejecución con base en memoria ─────────────────────────────────────────────────────────────────────────────

test('palabra clave: envía por el adaptador, guarda el mensaje como de la IA y audita', async () => {
  const e = escenario({ reglas: [reglaBase()] })
  const r = await correr(e)
  assert.equal(r.ok, true)
  assert.equal(r.maneja, true)
  assert.equal(r.estado, 'completado')
  assert.equal(e.llamadas.enviar.length, 1)
  assert.equal(e.llamadas.enviar[0].texto, 'Hola Ana, te paso la guía de Academia Demo.')
  assert.equal(e.llamadas.enviar[0].canal, 'instagram')
  const guardado = e.db.conversation_messages.find((m) => m.author === 'ia')
  assert.ok(guardado)
  assert.equal(guardado.external_id, 'out-1')
  const kinds = e.db.conversation_events.map((x) => x.kind)
  for (const k of ['automatizacion_intento', 'automatizacion_envio']) assert.ok(kinds.includes(k), k)
  assert.equal(e.db.conversation_automation_runs[0].estado, 'completado')
})

test('idempotencia: el mismo mensaje disparador no envía dos veces', async () => {
  const e = escenario({ reglas: [reglaBase()] })
  await correr(e)
  const r2 = await correr(e)
  assert.equal(r2.ok, true)
  assert.equal(r2.yaProcesado, true)
  assert.equal(e.llamadas.enviar.length, 1)
})

test('origen comentario: solo responde si coincide la publicación declarada', async () => {
  const regla = reglaBase({
    disparador: { tipo: 'origen', origen: 'comentario', publicacion: 'https://instagram.com/p/abc', canales: [] },
    acciones: [{ tipo: 'enviar_mensaje', texto: 'Te escribo por tu comentario' }],
  })
  const evento = {
    id: 'E1',
    tenant_id: T,
    conversation_id: 'C1',
    kind: 'origen',
    data: { tipo: 'comentario', publicacion: 'https://instagram.com/p/abc' },
    created_at: hace(1),
  }
  const e = escenario({ reglas: [regla], eventos: [evento] })
  const r = await correr(e, 'hola')
  assert.equal(r.maneja, true)
  assert.equal(e.llamadas.enviar.length, 1)

  const otra = escenario({
    reglas: [regla],
    eventos: [{ ...evento, data: { tipo: 'comentario', publicacion: 'https://instagram.com/p/otra' } }],
  })
  const r2 = await correr(otra, 'hola')
  assert.equal(r2.maneja, false)
  assert.equal(otra.llamadas.enviar.length, 0)
})

test('primer mensaje: solo con un único entrante en la conversación', async () => {
  const regla = reglaBase({
    disparador: { tipo: 'primer_mensaje', canales: [] },
    acciones: [{ tipo: 'enviar_mensaje', texto: 'Bienvenida' }],
  })
  const e = escenario({ reglas: [regla] })
  assert.equal((await correr(e, 'hola')).maneja, true)
  assert.equal(e.llamadas.enviar.length, 1)

  const conDos = escenario({
    reglas: [regla],
    mensajes: [
      {
        id: 'M0',
        tenant_id: T,
        conversation_id: 'C1',
        external_id: 'm0',
        direction: 'entrante',
        author: 'lead',
        body: 'antes',
        sent_at: hace(2),
      },
    ],
  })
  assert.equal((await correr(conDos, 'hola')).maneja, false)
  assert.equal(conDos.llamadas.enviar.length, 0)
})

test('solo etiquetar no bloquea a la IA; pausar IA sí toma el control', async () => {
  const etiqueta = escenario({
    reglas: [reglaBase({ acciones: [{ tipo: 'etiquetar', etiquetas: ['interesado'] }] })],
  })
  const r = await correr(etiqueta)
  assert.equal(r.maneja, false)
  assert.deepEqual(etiqueta.db.conversations[0].labels, ['interesado'])
  assert.equal(etiqueta.llamadas.enviar.length, 0)

  const pausa = escenario({
    reglas: [reglaBase({ acciones: [{ tipo: 'pausar_ia', asignar: false }] })],
    conv: { ai_mode: 'autonomo', status: 'pendiente' },
  })
  const r2 = await correr(pausa)
  assert.equal(r2.maneja, true)
  assert.equal(pausa.db.conversations[0].ai_mode, 'off')
  assert.equal(pausa.db.conversations[0].status, 'abierta')
})

test('espera + outbox: envía el primer mensaje, espera y luego manda el seguimiento', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'enviar_mensaje', texto: 'Primero' },
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  const r = await correr(e)
  assert.equal(r.estado, 'esperando')
  assert.equal(e.llamadas.enviar.length, 1)
  assert.equal(e.db.conversation_outbox.length, 1)
  assert.equal(e.db.conversation_outbox[0].estado, 'pendiente')
  assert.equal(e.db.conversation_outbox[0].paso, 1)
  assert.equal(e.db.conversation_outbox[0].base_inbound_at, hace(1))
  assert.equal(
    e.db.conversation_outbox[0].due_at,
    new Date(AHORA.getTime() + 2 * 3_600_000).toISOString(),
    'el seguimiento vence a las 2 h, dentro de la ventana'
  )

  // Antes de la hora no se procesa nada.
  const temprano = await procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: AHORA })
  assert.equal(temprano.enviadas, 0)
  assert.equal(e.llamadas.enviar.length, 1)

  // A las 3 h toca: sale el seguimiento y la cola queda enviada.
  e.setAhora(new Date(AHORA.getTime() + 3 * 3_600_000))
  const despues = await procesarOutboxTenant(e.sb, T, e.deps, {
    deadline: Date.now() + 5000,
    ahora: e.deps.ahora(),
  })
  assert.equal(despues.enviadas, 1)
  assert.equal(e.llamadas.enviar.length, 2)
  assert.equal(e.llamadas.enviar[1].texto, 'Seguimiento')
  assert.equal(e.db.conversation_outbox[0].estado, 'enviado')
  assert.equal(e.db.conversation_automation_runs[0].estado, 'completado')

  // Idempotencia: una segunda pasada no vuelve a enviar.
  const repetida = await procesarOutboxTenant(e.sb, T, e.deps, {
    deadline: Date.now() + 5000,
    ahora: e.deps.ahora(),
  })
  assert.equal(repetida.enviadas, 0)
  assert.equal(e.llamadas.enviar.length, 2)
})

test('sin entrante no se programa seguimiento (nunca en frío)', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla], conv: { last_inbound_at: null } })
  const r = await correr(e)
  assert.equal(r.estado, 'omitido')
  assert.equal(r.motivo, 'sin_entrante')
  assert.equal(e.db.conversation_outbox.length, 0)
  assert.equal(e.llamadas.enviar.length, 0)
})

test('reintento del mismo mensaje no cancela el seguimiento que ese mensaje programó', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  await correr(e)
  assert.equal(e.db.conversation_outbox[0].estado, 'pendiente')

  const reintento = await correr(e)
  assert.equal(reintento.ok, true)
  assert.equal(reintento.yaProcesado, true)
  assert.equal(e.db.conversation_outbox[0].estado, 'pendiente')
  assert.equal(e.db.conversation_automation_runs[0].estado, 'esperando')

  e.setAhora(new Date(AHORA.getTime() + 3 * 3_600_000))
  const r = await procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: e.deps.ahora() })
  assert.equal(r.enviadas, 1)
  assert.equal(e.llamadas.enviar.length, 1)
})

test('un mensaje entrante nuevo cancela el seguimiento aunque no haya reglas activas', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  await correr(e)
  e.db.conversation_automations[0].activa = false

  const nuevo = await procesarAutomatizacionesEntrante(e.sb, T, 'C1', { mensajeId: 'm2', texto: 'gracias' }, e.deps)
  assert.equal(nuevo.ok, true)
  assert.equal(e.db.conversation_outbox[0].estado, 'omitido')
  assert.equal(e.db.conversation_outbox[0].motivo, 'respondio_lead')
  assert.equal(e.db.conversation_automation_runs[0].estado, 'omitido')
  assert.equal(e.llamadas.enviar.length, 0)
})

test('un mensaje nuevo del lead cancela el seguimiento pendiente', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'enviar_mensaje', texto: 'Primero' },
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  await correr(e)
  assert.equal(e.db.conversation_outbox[0].estado, 'pendiente')

  const nuevo = await procesarAutomatizacionesEntrante(e.sb, T, 'C1', { mensajeId: 'm2', texto: 'gracias' }, e.deps)
  assert.equal(nuevo.ok, true)
  assert.equal(e.db.conversation_outbox[0].estado, 'omitido')
  assert.equal(e.db.conversation_outbox[0].motivo, 'respondio_lead')
  assert.equal(e.llamadas.enviar.length, 1)

  e.setAhora(new Date(AHORA.getTime() + 3 * 3_600_000))
  const r = await procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: e.deps.ahora() })
  assert.equal(r.enviadas, 0)
  assert.equal(e.llamadas.enviar.length, 1)
})

test('una persona que contesta cancela el seguimiento aunque solo_si_sin_respuesta sea false', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: false },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  await correr(e)
  e.db.conversation_messages.push({
    id: 'M3',
    tenant_id: T,
    conversation_id: 'C1',
    external_id: 'm3',
    direction: 'saliente',
    author: 'humano',
    body: 'te llamo yo',
    sent_at: new Date(AHORA.getTime() + 30 * 60_000).toISOString(),
  })
  e.setAhora(new Date(AHORA.getTime() + 3 * 3_600_000))
  const r = await procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: e.deps.ahora() })
  assert.equal(r.enviadas, 0)
  assert.equal(r.omitidas, 1)
  assert.equal(e.db.conversation_outbox[0].motivo, 'humano_atiende')
  assert.equal(e.llamadas.enviar.length, 0)
})

test('concurrencia: dos altas simultáneas no superan los 200 pendientes de la subcuenta', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  e.db.conversations.push({
    ...e.db.conversations[0],
    id: 'C2',
    external_id: 'g2',
    contact_id: 'ct2',
    contact_external_id: 'k2',
  })
  e.db.conversation_messages.push({
    id: 'M2',
    tenant_id: T,
    conversation_id: 'C2',
    external_id: 'm2',
    direction: 'entrante',
    author: 'lead',
    body: 'quiero la guía',
    sent_at: hace(1),
  })
  for (let i = 0; i < MAX_SEGUIMIENTOS_PENDIENTES_TENANT - 1; i++) {
    e.db.conversation_outbox.push({
      id: `previa-${i}`,
      tenant_id: T,
      conversation_id: `otra-${i}`,
      run_id: `run-${i}`,
      estado: 'pendiente',
      due_at: new Date(AHORA.getTime() + 3_600_000).toISOString(),
    })
  }

  // Las dos peticiones leen 199 pendientes a la vez; solo una puede ocupar el hueco 200.
  const resultados = await Promise.all([
    procesarAutomatizacionesEntrante(e.sb, T, 'C1', { mensajeId: 'm1', texto: 'quiero la guía' }, e.deps),
    procesarAutomatizacionesEntrante(e.sb, T, 'C2', { mensajeId: 'm2', texto: 'quiero la guía' }, e.deps),
  ])
  const activos = e.db.conversation_outbox.filter(
    (r) => r.tenant_id === T && (r.estado === 'pendiente' || r.estado === 'enviando')
  )
  assert.equal(activos.length, MAX_SEGUIMIENTOS_PENDIENTES_TENANT)
  assert.equal(resultados.filter((r) => r.estado === 'esperando').length, 1)
  assert.equal(resultados.filter((r) => r.estado === 'omitido' && r.motivo === 'limite_pendientes_tenant').length, 1)
  assert.equal(e.llamadas.enviar.length, 0)
})

test('concurrencia: dos workers simultáneos no superan los 200 envíos diarios de la subcuenta', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  e.db.conversations.push({
    ...e.db.conversations[0],
    id: 'C2',
    external_id: 'g2',
    contact_id: 'ct2',
    contact_external_id: 'k2',
  })
  e.db.conversation_messages.push({
    id: 'M2',
    tenant_id: T,
    conversation_id: 'C2',
    external_id: 'm2',
    direction: 'entrante',
    author: 'lead',
    body: 'quiero la guía',
    sent_at: hace(1),
  })
  await correr(e)
  const segundo = await procesarAutomatizacionesEntrante(
    e.sb,
    T,
    'C2',
    { mensajeId: 'm2', texto: 'quiero la guía' },
    e.deps
  )
  assert.equal(segundo.estado, 'esperando')
  for (let i = 0; i < MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT - 1; i++) {
    e.db.conversation_outbox.push({
      id: `enviado-${i}`,
      tenant_id: T,
      estado: 'enviado',
      sent_at: AHORA.toISOString(),
    })
  }
  e.setAhora(new Date(AHORA.getTime() + 3 * 3_600_000))

  // Los dos workers leen 199 enviados a la vez; el candado de la función SQL solo deja reservar un hueco.
  const resultados = await Promise.all([
    procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: e.deps.ahora() }),
    procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: e.deps.ahora() }),
  ])
  assert.equal(e.llamadas.enviar.length, 1)
  assert.equal(
    resultados.reduce((n, r) => n + r.enviadas, 0),
    1
  )
  assert.equal(
    e.db.conversation_outbox.filter((r) => r.tenant_id === T && r.estado === 'enviado').length,
    MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT
  )
  assert.equal(
    e.db.conversation_outbox.filter((r) => r.tenant_id === T && r.estado === 'pendiente').length,
    1,
    'el seguimiento que no cabe en el cupo queda pendiente para mañana'
  )
  assert.ok(resultados.some((r) => r.limiteDiario === true && r.truncada === true))
})

test('límite por subcuenta: no programa con la cola de pendientes llena', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  for (let i = 0; i < MAX_SEGUIMIENTOS_PENDIENTES_TENANT; i++) {
    e.db.conversation_outbox.push({
      id: `previa-${i}`,
      tenant_id: T,
      conversation_id: `otra-${i}`,
      run_id: `run-${i}`,
      estado: 'pendiente',
      due_at: new Date(AHORA.getTime() + 3_600_000).toISOString(),
    })
  }
  const r = await correr(e)
  assert.equal(r.estado, 'omitido')
  assert.equal(r.motivo, 'limite_pendientes_tenant')
  assert.equal(e.db.conversation_outbox.length, MAX_SEGUIMIENTOS_PENDIENTES_TENANT)
  assert.equal(e.llamadas.enviar.length, 0)
})

test('límite diario por subcuenta: difiere el envío y no se pasa del cupo', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  await correr(e)
  for (let i = 0; i < MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT; i++) {
    e.db.conversation_outbox.push({
      id: `enviado-${i}`,
      tenant_id: T,
      estado: 'enviado',
      sent_at: AHORA.toISOString(),
    })
  }
  e.setAhora(new Date(AHORA.getTime() + 3 * 3_600_000))
  const r = await procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: e.deps.ahora() })
  assert.equal(r.enviadas, 0)
  assert.equal(r.limiteDiario, true)
  assert.equal(r.truncada, true)
  assert.equal(e.llamadas.enviar.length, 0)
  assert.equal(e.db.conversation_outbox[0].estado, 'pendiente')
})

test('respuesta humana o del lead tras más de 50 mensajes no se pierde al revalidar', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const conHumano = escenario({ reglas: [regla] })
  await correr(conHumano)
  for (let i = 0; i < 60; i++) {
    conHumano.db.conversation_messages.push({
      id: `ia-${i}`,
      tenant_id: T,
      conversation_id: 'C1',
      external_id: `ia-${i}`,
      direction: 'saliente',
      author: 'ia',
      body: 'mensaje automático',
      sent_at: new Date(AHORA.getTime() + i * 1000).toISOString(),
    })
  }
  conHumano.db.conversation_messages.push({
    id: 'humano-tarde',
    tenant_id: T,
    conversation_id: 'C1',
    external_id: 'humano-tarde',
    direction: 'saliente',
    author: 'humano',
    body: 'te llamo yo',
    sent_at: new Date(AHORA.getTime() + 120_000).toISOString(),
  })
  conHumano.setAhora(new Date(AHORA.getTime() + 3 * 3_600_000))
  const r1 = await procesarOutboxTenant(conHumano.sb, T, conHumano.deps, {
    deadline: Date.now() + 5000,
    ahora: conHumano.deps.ahora(),
  })
  assert.equal(r1.enviadas, 0)
  assert.equal(r1.omitidas, 1)
  assert.equal(conHumano.db.conversation_outbox[0].motivo, 'humano_atiende')
  assert.equal(conHumano.llamadas.enviar.length, 0)

  const conLead = escenario({ reglas: [regla] })
  await correr(conLead)
  for (let i = 0; i < 60; i++) {
    conLead.db.conversation_messages.push({
      id: `ia-${i}`,
      tenant_id: T,
      conversation_id: 'C1',
      external_id: `ia-${i}`,
      direction: 'saliente',
      author: 'ia',
      body: 'mensaje automático',
      sent_at: new Date(AHORA.getTime() + i * 1000).toISOString(),
    })
  }
  conLead.db.conversation_messages.push({
    id: 'lead-tarde',
    tenant_id: T,
    conversation_id: 'C1',
    external_id: 'lead-tarde',
    direction: 'entrante',
    author: 'lead',
    body: 'ya te escribo yo',
    sent_at: new Date(AHORA.getTime() + 120_000).toISOString(),
  })
  conLead.setAhora(new Date(AHORA.getTime() + 3 * 3_600_000))
  const r2 = await procesarOutboxTenant(conLead.sb, T, conLead.deps, {
    deadline: Date.now() + 5000,
    ahora: conLead.deps.ahora(),
  })
  assert.equal(r2.enviadas, 0)
  assert.equal(r2.omitidas, 1)
  assert.equal(conLead.db.conversation_outbox[0].motivo, 'respondio_lead')
  assert.equal(conLead.llamadas.enviar.length, 0)
})

test('si la regla cambia y la espera ya no está en su paso, el seguimiento se omite', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  await correr(e)
  e.db.conversation_automations[0].acciones = [{ tipo: 'enviar_mensaje', texto: 'Otro mensaje' }]
  e.setAhora(new Date(AHORA.getTime() + 3 * 3_600_000))
  const r = await procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: e.deps.ahora() })
  assert.equal(r.enviadas, 0)
  assert.equal(r.omitidas, 1)
  assert.equal(e.db.conversation_outbox[0].estado, 'omitido')
  assert.equal(e.db.conversation_outbox[0].motivo, 'automatizacion_cambiada')
  assert.equal(e.llamadas.enviar.length, 0)
})

test('dos workers no recuperan dos veces el mismo claim vencido', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  await correr(e)
  e.db.conversation_outbox[0].estado = 'enviando'
  e.db.conversation_outbox[0].claimed_at = new Date(AHORA.getTime() - 10 * 60_000).toISOString()
  const resultados = await Promise.all([
    procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: AHORA }),
    procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: AHORA }),
  ])
  assert.equal(
    resultados.reduce((n, r) => n + (r.recuperadas ?? 0), 0),
    1
  )
  assert.equal(e.db.conversation_outbox[0].estado, 'error')
  assert.equal(e.db.conversation_outbox[0].motivo, 'claim_vencido')
  assert.equal(
    e.db.conversation_events.filter((x) => x.kind === 'traspaso' && x.data.motivo === 'seguimiento_claim_vencido')
      .length,
    1
  )
  assert.equal(e.llamadas.enviar.length, 0)
})

test('un envío reclamado ayer y aún en curso cuenta para el cupo de hoy', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 1, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla], conv: { last_inbound_at: '2026-12-18T22:55:00.000Z' } })
  e.setAhora(new Date('2026-12-18T23:00:00.000Z'))
  await correr(e)
  for (let i = 0; i < MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT - 1; i++) {
    e.db.conversation_outbox.push({
      id: `enviado-${i}`,
      tenant_id: T,
      estado: 'enviado',
      sent_at: '2026-12-19T00:00:30.000Z',
    })
  }
  e.db.conversation_outbox.push({
    id: 'enviando-de-ayer',
    tenant_id: T,
    conversation_id: 'otra',
    run_id: 'otro',
    estado: 'enviando',
    claimed_at: '2026-12-18T23:59:00.000Z',
  })
  e.setAhora(new Date('2026-12-19T00:01:00.000Z'))
  const r = await procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: e.deps.ahora() })
  assert.equal(r.enviadas, 0)
  assert.equal(r.limiteDiario, true)
  assert.equal(e.llamadas.enviar.length, 0)
  assert.equal(e.db.conversation_outbox.find((x) => x.id !== 'enviando-de-ayer' && x.estado === 'pendiente')?.paso, 0)
})

test('un claim vencido no se reintenta: pasa a error y traspaso a una persona', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  await correr(e)
  e.db.conversation_outbox[0].estado = 'enviando'
  e.db.conversation_outbox[0].claimed_at = new Date(AHORA.getTime() - 10 * 60_000).toISOString()
  const r = await procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: AHORA })
  assert.equal(r.recuperadas, 1)
  assert.equal(r.enviadas, 0)
  assert.equal(e.db.conversation_outbox[0].estado, 'error')
  assert.equal(e.db.conversation_outbox[0].motivo, 'claim_vencido')
  assert.equal(e.llamadas.enviar.length, 0)
  assert.equal(e.db.conversations[0].status, 'abierta')
  assert.equal(e.db.conversations[0].ai_mode, 'off')
  assert.ok(
    e.db.conversation_events.some((x) => x.kind === 'traspaso' && x.data.motivo === 'seguimiento_claim_vencido')
  )
})

test('espera: si el lead responde o una persona atiende, el seguimiento se omite', async () => {
  const regla = reglaBase({
    acciones: [
      { tipo: 'enviar_mensaje', texto: 'Primero' },
      { tipo: 'esperar', horas: 2, minutos: 0, solo_si_sin_respuesta: true },
      { tipo: 'enviar_mensaje', texto: 'Seguimiento' },
    ],
  })
  const e = escenario({ reglas: [regla] })
  await correr(e)
  e.db.conversation_messages.push({
    id: 'M2',
    tenant_id: T,
    conversation_id: 'C1',
    external_id: 'm2',
    direction: 'entrante',
    author: 'lead',
    body: 'ya te escribo yo',
    sent_at: new Date(AHORA.getTime() + 30 * 60_000).toISOString(),
  })
  e.setAhora(new Date(AHORA.getTime() + 3 * 3_600_000))
  const r = await procesarOutboxTenant(e.sb, T, e.deps, { deadline: Date.now() + 5000, ahora: e.deps.ahora() })
  assert.equal(r.enviadas, 0)
  assert.equal(r.omitidas, 1)
  assert.equal(e.llamadas.enviar.length, 1)
  assert.equal(e.db.conversation_outbox[0].estado, 'omitido')
  assert.equal(e.db.conversation_outbox[0].motivo, 'respondio_lead')
})

test('seguridad: no-contactar, resuelta y ventana cerrada no envían nada', async () => {
  const noContactar = escenario({ reglas: [reglaBase()], conv: { labels: ['no-contactar'] } })
  const r1 = await correr(noContactar)
  assert.equal(r1.maneja, false)
  assert.equal(r1.motivo, 'no_contactar')
  assert.equal(noContactar.llamadas.enviar.length, 0)

  const resuelta = escenario({ reglas: [reglaBase()], conv: { status: 'resuelta' } })
  const r2 = await correr(resuelta)
  assert.equal(r2.estado, 'omitido')
  assert.equal(r2.motivo, 'resuelta')
  assert.equal(resuelta.llamadas.enviar.length, 0)

  const cerrada = escenario({ reglas: [reglaBase()], conv: { last_inbound_at: hace(30) } })
  const r3 = await correr(cerrada)
  assert.equal(r3.estado, 'omitido')
  assert.equal(r3.motivo, 'ventana_cerrada')
  assert.equal(cerrada.llamadas.enviar.length, 0)
})

test('fallo de envío: marca error, pasa la conversación a una persona y audita el traspaso', async () => {
  const e = escenario({ reglas: [reglaBase()], fallaEnvio: true })
  const r = await correr(e)
  assert.equal(r.ok, true)
  assert.equal(r.estado, 'error')
  assert.match(r.error, /GHL caído/)
  assert.equal(e.db.conversation_automation_runs[0].estado, 'error')
  assert.equal(e.db.conversations[0].status, 'abierta')
  assert.equal(e.db.conversations[0].ai_mode, 'off')
  assert.ok(e.db.conversation_events.some((x) => x.kind === 'traspaso'))
})

test('CRUD: crea, lista, actualiza y borra solo en su subcuenta', async () => {
  const db = { conversation_automations: [], audit_logs: [] }
  const sb = cliente(db)
  const creada = await crearAutomatizacion(sb, T, 'u1', reglaBase())
  assert.equal(creada.ok, true)
  const id = creada.automatizacion.id
  assert.equal((await listarAutomatizaciones(sb, T)).automatizaciones.length, 1)
  assert.equal((await listarAutomatizaciones(sb, OTRO)).automatizaciones.length, 0)

  const cambiada = await actualizarAutomatizacion(sb, T, 'u1', id, reglaBase({ nombre: 'Nueva', activa: false }))
  assert.equal(cambiada.ok, true)
  assert.equal(cambiada.automatizacion.nombre, 'Nueva')
  assert.equal(cambiada.automatizacion.activa, false)
  assert.equal((await actualizarAutomatizacion(sb, OTRO, 'u1', id, reglaBase())).status, 404)

  assert.equal((await eliminarAutomatizacion(sb, OTRO, 'u1', id)).status, 404)
  assert.equal((await eliminarAutomatizacion(sb, T, 'u1', id)).ok, true)
  assert.equal((await listarAutomatizaciones(sb, T)).automatizaciones.length, 0)
  assert.equal(db.audit_logs.length, 3)
})

// ── Invariantes de código fuente (SQL, rutas, cron, UI) ───────────────────────────────────────────────────────

const leer = (p) => readFileSync(p, 'utf8')

test('migración: RLS restrictiva por tenant, lectura por roles y escritura solo service role', () => {
  const sql = leer('supabase/migrations/20261218120000_conversaciones_automatizaciones.sql')
  const plano = sql
    .replace(/--[^\n]*/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase()
  for (const tabla of ['conversation_automations', 'conversation_automation_runs', 'conversation_outbox']) {
    assert.match(plano, new RegExp(`alter table public\\.${tabla} enable row level security`))
    assert.match(
      plano,
      new RegExp(
        `create policy "${tabla}_tenant_isolation" on public\\.${tabla} as restrictive for all to authenticated using \\(\\(tenant_id in \\(select public\\.auth_tenant_ids\\(\\)\\)\\) or \\(select public\\.is_super_admin\\(\\)\\)\\)`
      )
    )
    assert.match(
      plano,
      new RegExp(`create policy "${tabla}_select_roles" on public\\.${tabla} for select to authenticated`)
    )
  }
  assert.match(
    plano,
    /revoke insert, update, delete, truncate, references, trigger on public\.conversation_automations, public\.conversation_automation_runs, public\.conversation_outbox from authenticated/
  )
  assert.match(
    plano,
    /revoke all on public\.conversation_automations, public\.conversation_automation_runs, public\.conversation_outbox from anon/
  )
  assert.match(plano, /unique \(tenant_id, automation_id, conversation_id, trigger_message_id\)/)
  assert.match(plano, /unique \(tenant_id, run_id, paso\)/)
  assert.match(plano, /base_inbound_at timestamptz not null/)
  assert.match(plano, /due_at < base_inbound_at \+ interval '24 hours'/)
  assert.match(plano, /conversation_outbox_una_activa_por_conversacion_idx/)

  // Límites atómicos bajo concurrencia: candado por subcuenta antes de contar/escribir y RPC solo service role.
  assert.match(plano, /create or replace function public\.conversation_outbox_encolar\(/)
  assert.match(plano, /create or replace function public\.conversation_outbox_reclamar\(/)
  assert.match(plano, /pg_advisory_xact_lock\(hashtextextended\('conversation_outbox:' \|\| p_tenant_id::text, 0\)\)/)
  assert.match(plano, /v_activos >= 200/)
  assert.match(plano, /v_enviados >= 200/)
  assert.match(plano, /estado = 'enviando' or \(estado = 'enviado' and sent_at >= v_desde and sent_at < v_hasta\)/)
  assert.match(
    plano,
    /revoke execute on function public\.conversation_outbox_encolar\(uuid, uuid, uuid, integer, timestamptz, timestamptz, boolean\) from public, anon, authenticated/
  )
  assert.match(
    plano,
    /grant execute on function public\.conversation_outbox_encolar\(uuid, uuid, uuid, integer, timestamptz, timestamptz, boolean\) to service_role/
  )
  assert.match(
    plano,
    /revoke execute on function public\.conversation_outbox_reclamar\(uuid, uuid\) from public, anon, authenticated/
  )
  assert.match(plano, /grant execute on function public\.conversation_outbox_reclamar\(uuid, uuid\) to service_role/)
})

test('cola de seguimientos: 1–23 h, ventana de 24 h, límites y sin envíos en frío', () => {
  const bd = leer('lib/conversaciones/automatizaciones-bd.ts')
  assert.match(bd, /programarSeguimiento/)
  assert.match(bd, /dentroDeVentanaSeguimiento/)
  assert.match(bd, /MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT/)
  assert.match(bd, /rpc\('conversation_outbox_encolar'/)
  assert.match(bd, /rpc\('conversation_outbox_reclamar'/)
  assert.match(bd, /cancelarSeguimientosPendientes/)
  assert.match(bd, /claim_vencido/)
  assert.match(bd, /limite_pendientes_tenant/)
  assert.match(bd, /limite_conversacion/)
  assert.match(bd, /\.update\(\{ estado: 'omitido', motivo \}\)[\s\S]*?\.eq\('estado', 'pendiente'\)/)
  const puro = leer('lib/conversaciones/seguimientos.ts')
  assert.match(puro, /MIN_SEGUIMIENTO_MIN = 60/)
  assert.match(puro, /MAX_SEGUIMIENTO_MIN = 23 \* 60/)
  assert.match(puro, /sin_entrante/)
  const tab = leer('app/[tenant]/conversaciones/AutomatizacionesTab.tsx')
  assert.match(tab, /min=\{1\}/)
  assert.match(tab, /max=\{23\}/)
  assert.match(tab, /200 pendientes y 200 envíos al día/)
})

test('rutas: sesión + rol de IA antes del cuerpo, tenant de la sesión y sin API directa de Meta', () => {
  const ruta = leer('app/api/[tenant]/evergreen/conversaciones/automatizaciones/route.ts')
  assert.match(ruta, /ROLES_IA/)
  for (const metodo of ['GET', 'POST', 'PUT', 'DELETE']) {
    const i = ruta.indexOf(`export async function ${metodo}(`)
    assert.notEqual(i, -1, `falta ${metodo}`)
    const sig = ruta.indexOf('\nexport async function ', i + 10)
    const f = ruta.slice(i, sig === -1 ? undefined : sig)
    assert.match(f, /requireTenant\(tenant\)/)
    assert.match(f, /permitido\(/)
    assert.match(f, /sesion\.tenantId/)
    assert.doesNotMatch(f, /cuerpo\??\.(tenant|tenantId|tenant_id)\b/)
    if (f.includes('req.json()')) assert.ok(f.indexOf('permitido(') < f.indexOf('req.json()'))
  }
  const ejecutar = leer('app/api/[tenant]/evergreen/conversaciones/automatizaciones/ejecutar/route.ts')
  assert.match(ejecutar, /requireTenant\(tenant\)/)
  assert.match(ejecutar, /ROLES_IA/)
  assert.match(ejecutar, /GHL_API_TOKEN/)
  assert.match(ejecutar, /procesarOutboxTenant/)
  for (const f of [ruta, ejecutar]) assert.doesNotMatch(f, /graph\.facebook\.com|api\.instagram\.com|open\.tiktok\.com/)
})

test('cron: solo CRON_SECRET, presupuesto por subcuenta y declarado en sync-health', () => {
  const cron = leer('app/api/[tenant]/evergreen/cron/conversaciones-automatizaciones/route.ts')
  assert.match(cron, /CRON_SECRET/)
  assert.match(cron, /crearPresupuestoCron/)
  assert.match(cron, /procesarOutboxTenant/)
  assert.match(cron, /GHL_API_TOKEN/)
  assert.doesNotMatch(cron, /requireTenant\(/)
  const health = leer('lib/ops/sync-health.ts')
  assert.match(health, /route: 'cron\/conversaciones-automatizaciones'/)
  assert.match(health, /table: 'conversation_outbox'/)
  const vercel = JSON.parse(leer('vercel.json'))
  const crons = vercel.crons.filter((c) => c.path === '/api/_/evergreen/cron/conversaciones-automatizaciones')
  assert.equal(crons.length, 2)
  for (const c of crons) assert.match(c.schedule, /^0 (9|21) \* \* \*$/)
})

test('webhook: automatizaciones antes que la IA y eco reconoce automatizacion_intento', () => {
  const webhook = leer('app/api/[tenant]/evergreen/webhooks/ghl-mensajes/route.ts')
  assert.ok(webhook.indexOf('procesarAutomatizacionesEntrante(') < webhook.indexOf('procesarMensajeEntrante('))
  assert.ok(
    webhook.indexOf('procesarAutomatizacionesEntrante(') < webhook.indexOf('procesarOutboxTenant('),
    'la automatización cancela pendientes antes de procesar la cola'
  )
  assert.match(webhook, /if \(auto\.ok && auto\.maneja\) return/)
  assert.match(webhook, /procesarOutboxTenant/)
  const eco = leer('lib/conversaciones/eco.ts')
  assert.match(eco, /'ia_intento', 'automatizacion_intento'/)
})

test('UI: pestaña Automatizaciones solo para administración y sin llamadas directas a Meta', () => {
  const page = leer('app/[tenant]/conversaciones/page.tsx')
  assert.match(page, /automatizaciones: \{ etiqueta: 'Automatizaciones'/)
  assert.match(page, /t !== 'agente' && t !== 'automatizaciones'/)
  const tab = leer('app/[tenant]/conversaciones/AutomatizacionesTab.tsx')
  assert.match(tab, /^'use client'/)
  assert.match(tab, /\/evergreen\/conversaciones\/automatizaciones/)
  assert.match(tab, /Procesar esperas ahora/)
  assert.match(tab, /comentario → DM|comentario/)
  assert.doesNotMatch(tab, /graph\.facebook\.com|api\.instagram\.com|open\.tiktok\.com/)
})

test('UI: al abrir el editor queda a la vista, botones táctiles y estados de error/sin migración claros', () => {
  const tab = leer('app/[tenant]/conversaciones/AutomatizacionesTab.tsx')
  assert.match(tab, /scrollIntoView\(/)
  assert.match(tab, /min-h-11/)
  assert.match(tab, /bg-primary text-primary-foreground/)
  assert.match(tab, /role="alert" className="dashboard-card/)
  assert.match(tab, /onClick=\{reintentar\}/)
  assert.match(tab, /Reintentar/)
  assert.match(tab, /Revisa tu conexión e inténtalo de nuevo/)
  assert.match(tab, /Automatizaciones no disponibles todavía/)
  assert.match(tab, /Cómo funcionan las reglas/)
  assert.match(tab, /text-red-700 dark:text-red-300/)
  const page = leer('app/[tenant]/conversaciones/page.tsx')
  assert.match(page, /border-brand-700 bg-brand-700 text-white/)
})

test('UI: Automatizaciones con cabecera limpia, flujo de 3 pasos y reglas en chips', () => {
  const tab = leer('app/[tenant]/conversaciones/AutomatizacionesTab.tsx')
  assert.match(tab, /Sin reglas todavía/)
  assert.match(tab, /Crear primera regla/)
  assert.match(tab, /PASOS_FLUJO/)
  assert.match(tab, /titulo: 'Disparador'/)
  assert.match(tab, /titulo: 'Acción'/)
  assert.match(tab, /titulo: 'Seguimiento'/)
  assert.match(tab, /aria-label="Cómo funciona una automatización"/)
  assert.match(tab, /aria-label="Flujo de la regla"/)
  assert.match(tab, /bg-brand-600\/10/)
  assert.match(tab, /totalReglas === 1 \? 'regla' : 'reglas'/)
  assert.doesNotMatch(tab, /<EmptyState/)
  assert.match(tab, /role="alert" className="dashboard-card/)
  assert.match(tab, /min-h-11/)
})
