import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { readFileSync } from 'node:fs'
import { procesarMensajeEntrante } from '../lib/conversaciones/orquestador.ts'
import { leerConfigAgente, aGuardable, enlaceSeguro } from '../lib/conversaciones/config.ts'
import { coincideConIntento } from '../lib/conversaciones/eco.ts'

import { cliente } from './fixtures/supabase-memoria.mjs'

const AHORA = new Date('2026-10-22T12:00:00Z')
const hace = (h) => new Date(AHORA.getTime() - h * 3_600_000).toISOString()
const CFG = {
  activo: true,
  permitirAutonomo: true,
  enlaceAgenda: 'https://cal.example.test/llamada',
  negocio: 'Academia Demo',
  pasos: [{ clave: 'ingresos', objetivo: 'sus ingresos' }],
}

function escenario({ modo = 'autonomo', mensajeLead = 'Hola, me interesa saber más', cfg = CFG, extra = {} } = {}) {
  const db = {
    integration_settings: cfg ? [{ tenant_id: 'T', key: 'conversaciones_agente', value: JSON.stringify(cfg) }] : [],
    conversations: [
      {
        id: 'C1',
        tenant_id: 'T',
        source: 'ghl',
        external_id: 'g1',
        channel: 'instagram',
        status: 'pendiente',
        ai_mode: modo,
        contact_id: 'ct1',
        contact_external_id: 'k1',
        last_inbound_at: hace(1),
        labels: [],
        unread_count: 1,
        ...extra,
      },
    ],
    conversation_messages: [
      {
        id: 'M1',
        tenant_id: 'T',
        conversation_id: 'C1',
        external_id: 'm1',
        direction: 'entrante',
        author: 'lead',
        body: mensajeLead,
        sent_at: hace(1),
      },
    ],
    conversation_events: [],
    contacts: [{ id: 'ct1', tenant_id: 'T', qualification: null }],
  }
  const llamadas = { ia: 0, enviar: [] }
  const deps = {
    ahora: () => AHORA,
    ia: async () => {
      llamadas.ia++
      return { text: llamadas.respuesta ?? '¿Y cuánto estás generando ahora mismo?' }
    },
    enviar: async (p) => {
      llamadas.enviar.push(p)
      return { messageId: 'ghl-out-1' }
    },
  }
  return { db, sb: cliente(db), deps, llamadas }
}
const correr = (e) => procesarMensajeEntrante(e.sb, 'T', 'C1', 'm1', e.deps)

test('por defecto no hace NADA: sin configuración guardada el agente está apagado y ni siquiera llama a la IA', async () => {
  const e = escenario({ cfg: null })
  const r = await correr(e)
  assert.deepEqual(r, { accion: 'silencio', motivo: 'agente_apagado' })
  assert.equal(e.llamadas.ia, 0)
  assert.equal(e.llamadas.enviar.length, 0)
})

test('con la IA apagada en la conversación no se lee ni se llama a nada', async () => {
  const e = escenario({ modo: 'off' })
  assert.equal((await correr(e)).motivo, 'conversacion_apagada')
  assert.equal(e.llamadas.ia, 0)
})

test('autónomo: redacta, envía por el canal, guarda el mensaje como de la IA y audita', async () => {
  const e = escenario()
  const r = await correr(e)
  assert.equal(r.accion, 'enviado')
  assert.equal(e.llamadas.enviar.length, 1)
  assert.equal(e.llamadas.enviar[0].canal, 'instagram')
  assert.equal(e.llamadas.enviar[0].contactExternalId, 'k1')
  const guardado = e.db.conversation_messages.find((m) => m.author === 'ia')
  assert.ok(guardado)
  assert.equal(guardado.external_id, 'ghl-out-1')
  const tipos = e.db.conversation_events.map((x) => x.kind)
  for (const k of ['agente', 'ia_intento', 'ia_envio']) assert.ok(tipos.includes(k), k)
  assert.equal(e.db.conversations[0].status, 'pendiente')
})

test('borrador: guarda la propuesta para aprobar y NO envía nada', async () => {
  const e = escenario({ modo: 'borrador' })
  const r = await correr(e)
  assert.equal(r.accion, 'borrador')
  assert.equal(e.llamadas.enviar.length, 0)
  const b = e.db.conversation_events.find((x) => x.kind === 'borrador')
  assert.equal(b.data.estado, 'pendiente')
  assert.match(b.data.texto, /cuánto estás generando/)
})

test('si la subcuenta no permite autónomo, una conversación en autónomo queda en borrador', async () => {
  const e = escenario({ cfg: { ...CFG, permitirAutonomo: false } })
  assert.equal((await correr(e)).accion, 'borrador')
  assert.equal(e.llamadas.enviar.length, 0)
})

test('idempotente: el mismo mensaje se procesa una sola vez (reintento del webhook)', async () => {
  const e = escenario()
  assert.equal((await correr(e)).accion, 'enviado')
  assert.deepEqual(await correr(e), { accion: 'ya_procesado' })
  assert.equal(e.llamadas.ia, 1)
  assert.equal(e.llamadas.enviar.length, 1)
})

test('traspaso por precio: no llama a la IA, pasa a abierta, apaga la IA y lo anota', async () => {
  const e = escenario({ mensajeLead: '¿cuánto cuesta el programa?' })
  const r = await correr(e)
  assert.equal(r.accion, 'traspaso')
  assert.equal(e.llamadas.ia, 0)
  assert.equal(e.db.conversations[0].status, 'abierta')
  assert.equal(e.db.conversations[0].ai_mode, 'off')
  assert.equal(e.db.conversation_events.find((x) => x.kind === 'traspaso').data.motivo, 'precio_o_condiciones')
})

test('STOP / baja: traspasa y marca la conversación como no contactar', async () => {
  const e = escenario({ mensajeLead: 'STOP' })
  await correr(e)
  assert.ok(e.db.conversations[0].labels.includes('no-contactar'))
  assert.equal(e.llamadas.enviar.length, 0)
})

test('si el modelo menciona un precio o un enlace ajeno, se descarta, no se envía y se traspasa', async () => {
  for (const mala of ['El programa cuesta 997 €', 'Mira https://otro.example.test/x', 'TRASPASO', '']) {
    const e = escenario()
    e.llamadas.respuesta = mala
    const r = await correr(e)
    assert.equal(r.accion, 'traspaso', mala)
    assert.equal(e.llamadas.enviar.length, 0, mala)
    assert.equal(e.db.conversations[0].ai_mode, 'off', mala)
  }
})

test('si la IA falla o el envío falla, no se pierde al lead: pasa a una persona y no reintenta a ciegas', async () => {
  const a = escenario()
  a.deps.ia = async () => {
    throw new Error('sin saldo')
  }
  assert.equal((await correr(a)).accion, 'error')
  assert.equal(a.db.conversations[0].status, 'abierta')
  const b = escenario()
  b.deps.enviar = async () => {
    throw new Error('GHL 500')
  }
  assert.equal((await correr(b)).accion, 'error')
  assert.equal(b.db.conversations[0].ai_mode, 'off')
  assert.equal(b.db.conversation_messages.filter((m) => m.author === 'ia').length, 0)
})

test('canal no autorizado (TikTok), ventana cerrada y persona que ya respondió: silencio sin llamar a la IA', async () => {
  const tk = escenario({ extra: { channel: 'tiktok' } })
  assert.equal((await correr(tk)).motivo, 'canal_no_autorizado')
  const vc = escenario({ extra: { last_inbound_at: hace(30) } })
  assert.equal((await correr(vc)).motivo, 'ventana_cerrada')
  const hu = escenario()
  hu.db.conversation_messages.push({
    id: 'M2',
    tenant_id: 'T',
    conversation_id: 'C1',
    external_id: 'm2',
    direction: 'saliente',
    author: 'humano',
    body: 'Hola, soy Ana',
    sent_at: hace(0.5),
  })
  assert.equal((await correr(hu)).motivo, 'humano_atiende')
  for (const x of [tk, vc, hu]) assert.equal(x.llamadas.ia, 0)
})

test('tope diario: con las interacciones del día agotadas no actúa (también en modo borrador)', async () => {
  const e = escenario({ cfg: { ...CFG, maxEnviosDia: 2 } })
  for (let i = 0; i < 2; i++)
    e.db.conversation_events.push({
      id: `x${i}`,
      tenant_id: 'T',
      conversation_id: 'C9',
      kind: 'agente',
      data: {},
      created_at: AHORA.toISOString(),
    })
  assert.equal((await correr(e)).motivo, 'tope_diario')
})

test('no pregunta lo que ya sabe: las claves de la cualificación del contacto salen del prompt', async () => {
  const e = escenario()
  e.db.contacts[0].qualification = { ingresos: '1500', respuestas: [] }
  let sistema = ''
  e.deps.ia = async (req) => {
    sistema = req.system
    return { text: 'Genial, ¿y qué buscas conseguir?' }
  }
  await correr(e)
  assert.match(sistema, /propón la llamada/)
})

test('config: solo un true explícito activa; lo roto cae al valor seguro y el enlace debe ser https', () => {
  assert.equal(leerConfigAgente(null).config.activo, false)
  assert.equal(leerConfigAgente('no es json').config.activo, false)
  assert.equal(leerConfigAgente({ activo: 'true' }).config.activo, false)
  assert.equal(leerConfigAgente({ activo: true }).config.activo, true)
  assert.equal(leerConfigAgente({ activo: true, maxEnviosDia: 99999 }).config.maxEnviosDia, 200)
  assert.equal(leerConfigAgente({ horario: { desde: 9, hasta: 9, zona: 'Europe/Madrid' } }).config.horario, null)
  assert.equal(enlaceSeguro('http://x.test/a'), null)
  assert.equal(enlaceSeguro('https://u:p@x.test/a'), null)
  assert.equal(enlaceSeguro('javascript:alert(1)'), null)
  assert.equal(enlaceSeguro('https://cal.example.test/a'), 'https://cal.example.test/a')
  const g = JSON.parse(
    aGuardable({ activo: true, enlaceAgenda: 'http://malo', pasos: [{ clave: 'No válida!', objetivo: 'x' }] })
  )
  assert.equal(g.enlaceAgenda, null)
  assert.deepEqual(g.pasos, [])
})

test('eco: el saliente con el mismo texto que acaba de enviar la IA no cuenta como persona', () => {
  const m = { direccion: 'saliente', texto: 'Hola   mundo', enviadoEn: AHORA.toISOString() }
  const intento = [{ texto: 'Hola mundo', creadoEn: new Date(AHORA.getTime() - 20_000).toISOString() }]
  assert.equal(coincideConIntento(m, intento, AHORA), true)
  assert.equal(coincideConIntento({ ...m, texto: 'Otro texto' }, intento, AHORA), false)
  assert.equal(coincideConIntento({ ...m, direccion: 'entrante' }, intento, AHORA), false)
  assert.equal(coincideConIntento(m, [{ texto: 'Hola mundo', creadoEn: hace(1) }], AHORA), false)
})

test('el webhook marca el eco antes de guardar y lanza al agente solo con entrantes nuevos, en segundo plano', () => {
  const r = readFileSync('app/api/[tenant]/evergreen/webhooks/ghl-mensajes/route.ts', 'utf8')
  assert.match(r, /marcarEcoDeIA\(sb, tenantRow\.id as string, normalizado\)/)
  assert.match(r, /if \(r\.nuevo && mensaje\.direccion === 'entrante'\)/)
  assert.match(r, /after\(async/)
})

test('si no se puede guardar el marcador de idempotencia, el agente NO contesta (un reintento duplicaría la respuesta)', async () => {
  const e = escenario()
  const original = e.db
  // Base que rechaza solo la inserción del evento `agente`.
  const sb = cliente(original)
  const from = sb.from.bind(sb)
  sb.from = (t) => {
    const q = from(t)
    if (t !== 'conversation_events') return q
    const insert = q.insert.bind(q)
    q.insert = (v) => {
      if (v?.kind === 'agente') {
        const r = insert(v)
        r.then = (res) => Promise.resolve({ data: null, error: { message: 'fallo simulado' } }).then(res)
        return r
      }
      return insert(v)
    }
    return q
  }
  const r = await procesarMensajeEntrante(sb, 'T', 'C1', 'm1', e.deps)
  assert.equal(r.accion, 'error')
  assert.equal(e.llamadas.ia, 0, 'no llega a llamar a la IA')
  assert.equal(e.llamadas.enviar.length, 0, 'ni a enviar')
})

// ── Tiempos de respuesta: retardo humano antes de enviar ─────────────────────────────────────────────────────────

test('sin retardo configurado no se espera nada (comportamiento de siempre)', async () => {
  const e = escenario()
  const esperas = []
  e.deps.esperar = async (ms) => esperas.push(ms)
  assert.equal((await correr(e)).accion, 'enviado')
  assert.deepEqual(esperas, [])
})

test('con retardo: espera dentro del rango y envía si todo sigue igual', async () => {
  const e = escenario({ cfg: { ...CFG, retardoMinSeg: 10, retardoMaxSeg: 20 } })
  const esperas = []
  e.deps.esperar = async (ms) => esperas.push(ms)
  e.deps.aleatorio = () => 0.5
  assert.equal((await correr(e)).accion, 'enviado')
  assert.equal(esperas.length, 1)
  // 15 s de objetivo menos lo que tardó la IA (aquí, nada apreciable).
  assert.ok(esperas[0] > 14_000 && esperas[0] <= 15_000, `esperó ${esperas[0]} ms`)
  assert.equal(e.llamadas.enviar.length, 1)
})

test('con retardo: si una persona contesta durante la espera, la IA NO envía y lo deja anotado', async () => {
  const e = escenario({ cfg: { ...CFG, retardoMinSeg: 5, retardoMaxSeg: 5 } })
  e.deps.esperar = async () => {
    e.db.conversation_messages.push({
      id: 'M2',
      tenant_id: 'T',
      conversation_id: 'C1',
      external_id: 'h1',
      direction: 'saliente',
      author: 'humano',
      body: 'Hola, soy Marta, te cuento',
      sent_at: new Date(AHORA.getTime() + 1000).toISOString(),
    })
  }
  const r = await correr(e)
  assert.deepEqual(r, { accion: 'silencio', motivo: 'humano_atiende' })
  assert.equal(e.llamadas.enviar.length, 0)
  assert.equal(e.db.conversation_events.find((x) => x.kind === 'ia_descartada').data.motivo, 'humano_atiende')
})

test('con retardo: si el lead escribe otro mensaje durante la espera, no se envía (contestará el mensaje nuevo)', async () => {
  const e = escenario({ cfg: { ...CFG, retardoMinSeg: 5, retardoMaxSeg: 5 } })
  e.deps.esperar = async () => {
    e.db.conversation_messages.push({
      id: 'M2',
      tenant_id: 'T',
      conversation_id: 'C1',
      external_id: 'm2',
      direction: 'entrante',
      author: 'lead',
      body: 'Y otra cosa…',
      sent_at: new Date(AHORA.getTime() + 1000).toISOString(),
    })
  }
  assert.deepEqual(await correr(e), { accion: 'silencio', motivo: 'mensaje_nuevo' })
  assert.equal(e.llamadas.enviar.length, 0)
})

test('con retardo: si se apaga el agente o la conversación durante la espera, no se envía', async () => {
  const apagado = escenario({ cfg: { ...CFG, retardoMinSeg: 5, retardoMaxSeg: 5 } })
  apagado.deps.esperar = async () => {
    apagado.db.integration_settings[0].value = JSON.stringify({ ...CFG, activo: false })
  }
  assert.deepEqual(await correr(apagado), { accion: 'silencio', motivo: 'agente_apagado' })
  const off = escenario({ cfg: { ...CFG, retardoMinSeg: 5, retardoMaxSeg: 5 } })
  off.deps.esperar = async () => {
    off.db.conversations[0].ai_mode = 'off'
  }
  assert.deepEqual(await correr(off), { accion: 'silencio', motivo: 'agente_apagado' })
  assert.equal(apagado.llamadas.enviar.length + off.llamadas.enviar.length, 0)
})

test('en borrador no hay retardo: lo aprueba una persona', async () => {
  const e = escenario({ modo: 'borrador', cfg: { ...CFG, retardoMinSeg: 10, retardoMaxSeg: 20 } })
  const esperas = []
  e.deps.esperar = async (ms) => esperas.push(ms)
  assert.equal((await correr(e)).accion, 'borrador')
  assert.deepEqual(esperas, [])
})

test('el prompt que recibe la IA lleva el tono y las instrucciones del canal de la conversación', async () => {
  const cfg = {
    ...CFG,
    tono: 'cercano',
    canales: { instagram: { tono: 'muy informal', instrucciones: 'Mensajes de una frase.' } },
  }
  const e = escenario({ cfg })
  let sistema = ''
  e.deps.ia = async (req) => {
    sistema = req.system
    return { text: '¿Y cuánto estás generando ahora mismo?' }
  }
  assert.equal((await correr(e)).accion, 'enviado')
  assert.match(sistema, /Tono: muy informal/)
  assert.match(sistema, /Solo en Instagram:\nMensajes de una frase\./)
  // La misma configuración en una conversación de Facebook (sin ajustes propios) usa el tono general.
  const f = escenario({ cfg, extra: { channel: 'facebook' } })
  f.deps.ia = async (req) => {
    sistema = req.system
    return { text: '¿Y cuánto estás generando ahora mismo?' }
  }
  await correr(f)
  assert.match(sistema, /Tono: cercano/)
  assert.ok(!sistema.includes('Solo en Instagram'))
})

test('con enlace propio por canal: el prompt lleva ese enlace y un borrador con el enlace general se traspasa', async () => {
  const cfg = {
    ...CFG,
    canales: { instagram: { negocio: 'Marca IG', enlaceAgenda: 'https://cal.example.test/ig' } },
  }
  const e = escenario({ cfg })
  let sistema = ''
  e.llamadas.respuesta = 'Agenda aquí: https://cal.example.test/ig'
  e.deps.ia = async (req) => {
    sistema = req.system
    return { text: e.llamadas.respuesta }
  }
  assert.equal((await correr(e)).accion, 'enviado')
  assert.match(sistema, /Marca IG/)
  assert.match(sistema, /https:\/\/cal\.example\.test\/ig/)
  // El enlace GENERAL no vale en una conversación de Instagram cuyo canal tiene otro.
  const g = escenario({ cfg })
  g.llamadas.respuesta = 'Agenda aquí: https://cal.example.test/llamada'
  const r = await correr(g)
  assert.notEqual(r.accion, 'enviado')
  assert.equal(g.llamadas.enviar.length, 0)
})

test('el prompt lleva las instrucciones del origen declarado, y sin ajustes por origen ni se consulta el origen', async () => {
  const cfg = {
    ...CFG,
    origenes: { comentario: { tono: 'cálido', instrucciones: 'Menciona que viste su comentario.' } },
  }
  const origen = {
    id: 'E0',
    tenant_id: 'T',
    conversation_id: 'C1',
    kind: 'origen',
    data: { tipo: 'comentario', fuente: 'campo' },
  }
  const e = escenario({ cfg })
  e.db.conversation_events.push(origen)
  let sistema = ''
  e.deps.ia = async (req) => {
    sistema = req.system
    return { text: '¿Y cuánto estás generando ahora mismo?' }
  }
  assert.equal((await correr(e)).accion, 'enviado')
  assert.match(sistema, /Tono: cálido/)
  assert.match(sistema, /Menciona que viste su comentario\./)
  // Sin origen declarado: guion general, sin instrucciones de origen.
  const s = escenario({ cfg })
  s.deps.ia = async (req) => {
    sistema = req.system
    return { text: '¿Y cuánto estás generando ahora mismo?' }
  }
  await correr(s)
  assert.ok(!sistema.includes('Menciona que viste su comentario.'))
  // Sin ajustes por origen configurados, el origen ni se lee (ahorra una consulta por respuesta).
  const n = escenario()
  n.db.conversation_events.push(origen)
  let leyoOrigen = false
  const espiar = (q) =>
    new Proxy(q, {
      get(t, k) {
        const v = t[k]
        if (typeof v !== 'function') return v
        return (...args) => {
          if (k === 'eq' && args[0] === 'kind' && args[1] === 'origen') leyoOrigen = true
          const r = v.apply(t, args)
          return r && typeof r === 'object' ? espiar(r) : r
        }
      },
    })
  const from = n.sb.from.bind(n.sb)
  n.sb.from = (t) => espiar(from(t))
  await correr(n)
  assert.equal(leyoOrigen, false)
})
