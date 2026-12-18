import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { interpretarAnalisisIa, resumirAnalisis } from '../lib/conversaciones/analisis.ts'
import { turnosParaAnalisis } from '../lib/conversaciones/analisis-ia.ts'
import { aplicarPersonalidad, PERSONALIDADES, personalidadActiva } from '../lib/conversaciones/personalidades.ts'
import { mapearConversacionGhl } from '../lib/ghl/conversaciones.ts'

test('interpretarAnalisisIa: lee el JSON del modelo y no inventa datos que falten', () => {
  const ok = interpretarAnalisisIa(
    '```json\n{"es_perfil":true,"motivo_perfil":"Trabajador quemado","agendo":false,"motivo_agenda":"No responde","fase":"cualificacion","resumen":"Hablaron de su situación","recomendacion":"Volver a escribir"}\n```'
  )
  assert.deepEqual(ok, {
    es_perfil: true,
    motivo_perfil: 'Trabajador quemado',
    agendo: false,
    motivo_agenda: 'No responde',
    fase: 'cualificacion',
    resumen: 'Hablaron de su situación',
    recomendacion: 'Volver a escribir',
  })
  const duda = interpretarAnalisisIa('{"es_perfil":null,"agendo":null,"resumen":"Muy corta"}')
  assert.equal(duda.es_perfil, null)
  assert.equal(duda.agendo, null)
  assert.equal(duda.motivo_agenda, null)
  // Basura o sin ninguna de las dos respuestas clave: no se guarda nada.
  assert.equal(interpretarAnalisisIa('no es json'), null)
  assert.equal(interpretarAnalisisIa('{"resumen":"solo texto"}'), null)
  assert.equal(interpretarAnalisisIa(''), null)
})

test('turnosParaAnalisis: lead, setter humano e IA; fuera automatizaciones y mensajes vacíos', () => {
  const turnos = turnosParaAnalisis([
    { direction: 'saliente', author: 'sistema', body: 'automatización' },
    { direction: 'entrante', author: 'lead', body: 'Hola' },
    { direction: 'saliente', author: 'humano', body: '¿Qué tal?' },
    { direction: 'saliente', author: 'ia', body: '  ' },
  ])
  assert.deepEqual(turnos, [
    { autor: 'LEAD', texto: 'Hola' },
    { autor: 'SETTER', texto: '¿Qué tal?' },
  ])
})

test('resumirAnalisis: cuenta una vez por conversación (la última), perfiles, agendas y por setter', () => {
  const filas = [
    // c1 analizada dos días: cuenta solo la última (perfil sí, agenda sí)
    {
      conversation_id: 'c1',
      dia: '2026-12-18',
      es_perfil: true,
      agendo: true,
      motivo_agenda: 'Quiere la llamada',
      canal: 'instagram',
      setter: 'Ana',
    },
    {
      conversation_id: 'c1',
      dia: '2026-12-17',
      es_perfil: null,
      agendo: false,
      motivo_agenda: 'antiguo',
      canal: 'instagram',
      setter: 'Ana',
    },
    {
      conversation_id: 'c2',
      dia: '2026-12-18',
      es_perfil: false,
      agendo: false,
      motivo_agenda: 'No es el perfil',
      canal: 'tiktok',
      setter: null,
    },
    {
      conversation_id: 'c3',
      dia: '2026-12-18',
      es_perfil: true,
      agendo: false,
      motivo_agenda: 'Pide precio',
      canal: 'instagram',
      setter: 'Ana',
    },
    {
      conversation_id: 'c4',
      dia: '2026-12-18',
      es_perfil: null,
      agendo: null,
      motivo_agenda: null,
      canal: 'instagram',
      setter: 'Luis',
    },
  ]
  const r = resumirAnalisis(filas)
  assert.equal(r.total, 4)
  assert.equal(r.perfilSi, 2)
  assert.equal(r.perfilNo, 1)
  assert.equal(r.perfilDuda, 1)
  assert.equal(r.agendan, 1)
  assert.equal(r.agendanPerfil, 1)
  assert.equal(r.noAgendanPerfil, 1)
  assert.deepEqual(r.motivosAgenda, [{ motivo: 'Quiere la llamada', n: 1 }])
  assert.deepEqual(r.motivosNoAgenda.map((m) => m.motivo).sort(), ['No es el perfil', 'Pide precio'])
  assert.deepEqual(r.porSetter, [
    { nombre: 'Ana', total: 2, perfiles: 2, agendan: 1 },
    { nombre: 'Luis', total: 1, perfiles: 0, agendan: 0 },
    { nombre: 'Sin asignar', total: 1, perfiles: 0, agendan: 0 },
  ])
  assert.equal(r.porCanal.find((c) => c.nombre === 'instagram').total, 3)
  // «Agenda sin dato» (null) no se cuenta como «no agenda».
  const conDuda = resumirAnalisis([
    {
      conversation_id: 'c9',
      dia: '2026-12-18',
      es_perfil: true,
      agendo: null,
      motivo_agenda: 'sin respuesta',
      canal: 'instagram',
      setter: 'Ana',
    },
  ])
  assert.equal(conDuda.agendan, 0)
  assert.equal(conDuda.noAgendanPerfil, 0)
  assert.equal(conDuda.motivosNoAgenda.length, 0)
})

test('personalidades: cuatro presets editables que solo tocan tono e instrucciones y conservan el negocio', () => {
  assert.deepEqual(
    PERSONALIDADES.map((p) => p.id),
    ['academia', 'colaboracion', 'consultivo', 'directo']
  )
  const guion = {
    negocio: 'Mi negocio',
    tono: 'antiguo',
    pasos: [],
    objeciones: [],
    enlaceAgenda: 'https://agenda.example.com',
    hechosPermitidos: ['Hecho real'],
    instrucciones: 'viejo',
    infoEmpresa: 'Info',
    temasProhibidos: ['precio'],
    ejemplos: [],
    canales: {},
    origenes: {},
    oferta: 'Formación',
  }
  const academia = aplicarPersonalidad(guion, 'academia')
  assert.equal(academia.negocio, 'Mi negocio')
  assert.equal(academia.enlaceAgenda, 'https://agenda.example.com')
  assert.equal(academia.infoEmpresa, 'Info')
  assert.deepEqual(academia.temasProhibidos, ['precio'])
  assert.notEqual(academia.tono, 'antiguo')
  assert.match(academia.instrucciones, /academia/i)
  assert.equal(personalidadActiva(academia), 'academia')
  const directo = aplicarPersonalidad(academia, 'directo')
  assert.equal(personalidadActiva(directo), 'directo')
  for (const p of PERSONALIDADES) {
    assert.ok(p.instrucciones.length <= 4000, 'las instrucciones caben en el límite del guion')
    assert.doesNotMatch(p.instrucciones, /\[COMPLETAR/, 'ningún preset deja marcadores sin completar')
  }
})

test('GHL: el usuario asignado de la conversación se mapea como setter externo', () => {
  const c = mapearConversacionGhl({ id: 'c1', assignedTo: 'u-ghl-1', lastMessageType: 'TYPE_INSTAGRAM' })
  assert.equal(c.assignee_external_id, 'u-ghl-1')
  const sin = mapearConversacionGhl({ id: 'c2' })
  assert.equal(sin.assignee_external_id, null)
})

test('el análisis diario es un cron con CRON_SECRET que recorre subcuentas y tiene disparo manual por sesión', () => {
  const cron = readFileSync('app/api/[tenant]/evergreen/cron/conversaciones-analisis/route.ts', 'utf8')
  assert.match(cron, /Bearer \$\{process\.env\.CRON_SECRET\}/)
  assert.match(cron, /requireTenant\(tenant\)/)
  assert.match(cron, /ROLES_IA/)
  assert.match(cron, /crearPresupuestoCron/)
  assert.match(cron, /analizarConversacionesTenant/)
  const bd = readFileSync('lib/conversaciones/analisis-bd.ts', 'utf8')
  // No filtra por ai_mode: también analiza lo que atienden setter humanos con el bot apagado.
  assert.doesNotMatch(bd, /\.eq\('ai_mode'|select\([^)]*ai_mode/)
  assert.match(bd, /MAX_ANALISIS_POR_RUN/)
  assert.match(bd, /conversation_analyses/)
  assert.match(bd, /tenant_id', tenantId\)/)
  // Los últimos mensajes y el final de una conversación larga: si agenda al final, la IA debe verlo.
  assert.match(bd, /order\('sent_at', \{ ascending: false \}\)/)
  assert.match(bd, /reverse\(\)/)
  assert.match(bd, /hayMotorIa/)
  assert.match(readFileSync('lib/conversaciones/analisis-ia.ts', 'utf8'), /slice\(-12_000\)/)
  assert.match(readFileSync('lib/conversaciones/analisis-ia.ts', 'utf8'), /smart: true/)
  const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'))
  assert.ok(vercel.crons.some((c) => c.path === '/api/_/evergreen/cron/conversaciones-analisis'))
})

test('migración: tabla de análisis con RLS restrictiva por subcuenta y sin escritura para authenticated', () => {
  const sql = readFileSync('supabase/migrations/20261218100000_conversaciones_analisis.sql', 'utf8')
  assert.match(sql, /create table public\.conversation_analyses/)
  assert.match(sql, /unique \(conversation_id, dia\)/)
  assert.match(sql, /enable row level security/)
  assert.match(sql, /as restrictive for all to authenticated/)
  assert.match(sql, /revoke insert, update, delete on public\.conversation_analyses from authenticated/)
  assert.match(sql, /assignee_external_id/)
  assert.match(sql, /assignee_name/)
})

test('pantalla: Análisis sustituye a Entrenamiento y el simulador vive dentro de Agente', () => {
  const page = readFileSync('app/[tenant]/conversaciones/page.tsx', 'utf8')
  assert.match(page, /analisis: \{ etiqueta: 'Análisis'/)
  assert.doesNotMatch(page, /EntrenamientoTab/)
  const agente = readFileSync('app/[tenant]/conversaciones/AgenteTab.tsx', 'utf8')
  assert.match(agente, /<EntrenamientoTab embebido/)
  assert.match(agente, /Personalidad del bot/)
  assert.match(agente, /aplicarPersonalidad/)
  const tab = readFileSync('app/[tenant]/conversaciones/AnalisisTab.tsx', 'utf8')
  assert.match(tab, /\/evergreen\/conversaciones\/analisis\?dias=/)
  assert.match(tab, /Por setter humano/)
  assert.match(tab, /Por canal/)
  assert.match(tab, /Por qué agendan/)
  assert.match(tab, /aún no está activo/i)
  assert.match(tab, /ROLES_IA/)
})
