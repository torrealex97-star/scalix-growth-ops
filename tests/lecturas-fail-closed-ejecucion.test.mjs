import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { register } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import test from 'node:test'

// ── «UN HUECO NO ES UN CERO», PROBADO EJECUTANDO ───────────────────────────────────────────────
//
// Los dos barridos corrigieron lecturas que descartaban `{ error }`. Sus pruebas eran estáticas:
// comprobaban que el guard existía en el fichero. Esto es otra cosa: se importa el handler REAL,
// se le inyecta un fallo de lectura REAL (el `{ error }` que devuelve supabase-js) y se mira qué
// responde la ruta de verdad. Si alguna sigue sirviendo un 403/404/lista vacía como éxito, aquí se
// ve en rojo.
//
// Los dobles (`tests/fail-closed/`) sustituyen solo la INFRAESTRUCTURA que no existe en Node:
// el cliente de Supabase, las cookies y los helpers que resuelven la sesión. Todo lo demás —el
// cuerpo del handler, sus guards y sus mensajes— es el código de producción.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
register(pathToFileURL(join(root, 'tests/fail-closed/hooks.mjs')).href, import.meta.url)

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://supabase.test'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test'

const modulo = (rel) => import(pathToFileURL(join(root, rel)).href)
const params = (obj) => ({ params: Promise.resolve(obj) })

function config({ fallos = {}, datos = {}, auth = {} } = {}) {
  globalThis.__falloLectura = { fallos, datos, auth }
}

function peticion(url, { method = 'POST', body, headers = {}, texto } = {}) {
  const init = { method, headers: { 'content-type': 'application/json', ...headers } }
  if (texto !== undefined) init.body = texto
  else if (body !== undefined) init.body = JSON.stringify(body)
  return new Request(`https://app.test${url}`, init)
}

const json = async (res) => {
  const texto = await res.text()
  try {
    return JSON.parse(texto)
  } catch {
    return { crudo: texto }
  }
}

/** Falla cerrado de verdad: 500 y NUNCA un 2xx/403/404 que se lea como «no hay nada». */
function assertFallaCerrado(res, cuerpo, contexto) {
  assert.equal(res.status, 500, `${contexto}: se esperaba 500, llegó ${res.status} (${JSON.stringify(cuerpo)})`)
  assert.ok(!('ok' in cuerpo && cuerpo.ok === true), `${contexto}: no puede responder ok:true`)
}

// ── 1. Rutas con lectura de rol o de subcuenta ──────────────────────────────────────────────────

test('form-config: fallo al leer los ajustes del formulario público → 500, no un formulario vacío', async () => {
  config({
    fallos: { affiliate_program_settings: { message: 'sin conexión' } },
    datos: { tenants: { id: 't-test', status: 'active' } },
  })
  const { GET } = await modulo('app/api/[tenant]/evergreen/afiliados/form-config/route.ts')
  const res = await GET(
    peticion('/api/demo/evergreen/afiliados/form-config', { method: 'GET' }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'form-config')
  assert.match(cuerpo.error, /formulario/i)
})

test('form-config: fallo al leer la subcuenta → 500, no un 404 «subcuenta no encontrada»', async () => {
  config({ fallos: { tenants: { message: 'sin conexión' } } })
  const { GET } = await modulo('app/api/[tenant]/evergreen/afiliados/form-config/route.ts')
  const res = await GET(
    peticion('/api/demo/evergreen/afiliados/form-config', { method: 'GET' }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'form-config/tenants')
  assert.notEqual(cuerpo.error, 'Subcuenta no encontrada')
})

test('suggestions: fallo al leer el rol → 500, no un 403 ni una lista vacía', async () => {
  config({ fallos: { users: { message: 'sin conexión' } } })
  const { GET } = await modulo('app/api/[tenant]/evergreen/suggestions/route.ts')
  const res = await GET(peticion('/api/demo/evergreen/suggestions', { method: 'GET' }), params({ tenant: 'demo' }))
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'suggestions')
})

test('collections/[id]: fallo al leer el rol → 500, no un 403 «sin permisos»', async () => {
  config({ fallos: { users: { message: 'sin conexión' } } })
  const { DELETE } = await modulo('app/api/[tenant]/evergreen/collections/[id]/route.ts')
  const res = await DELETE(
    peticion('/api/demo/evergreen/collections/c1', { method: 'DELETE' }),
    params({ tenant: 'demo', id: 'c1' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'collections/[id]')
  assert.doesNotMatch(cuerpo.error, /Sin permisos/)
})

test('cron/sequra-morosos: fallo al leer el rol → 500, no un 401 «no autorizado» ni un run «sin nada que hacer»', async () => {
  config({ fallos: { users: { message: 'sin conexión' } } })
  const { GET } = await modulo('app/api/[tenant]/evergreen/cron/sequra-morosos/route.ts')
  const res = await GET(
    peticion('/api/demo/evergreen/cron/sequra-morosos', { method: 'GET' }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'cron/sequra-morosos')
  assert.match(cuerpo.error, /No se pudo comprobar el rol/)
})

test('documents/override y documents/register: fallo al leer el rol → 500, no un 403 «no autorizado»', async () => {
  config({ fallos: { users: { message: 'sin conexión' } } })
  const override = await modulo('app/api/[tenant]/evergreen/documents/override/route.ts')
  const resOverride = await override.POST(
    peticion('/api/demo/evergreen/documents/override', { body: { saleId: 's1', reason: 'motivo' } }),
    params({ tenant: 'demo' })
  )
  const cuerpoOverride = await json(resOverride)
  assertFallaCerrado(resOverride, cuerpoOverride, 'documents/override')

  const register = await modulo('app/api/[tenant]/evergreen/documents/register/route.ts')
  const resRegister = await register.POST(
    peticion('/api/demo/evergreen/documents/register', {
      body: { saleId: 's1', documentType: 'otro', documentNumber: 'X123' },
    }),
    params({ tenant: 'demo' })
  )
  const cuerpoRegister = await json(resRegister)
  assertFallaCerrado(resRegister, cuerpoRegister, 'documents/register')
  assert.doesNotMatch(cuerpoRegister.error, /No autorizado/)
})

test('eventos/replay (cron): fallo al leer la subcuenta → 500 para reintentar, no 404', async () => {
  config({ fallos: { tenants: { message: 'sin conexión' } } })
  process.env.CRON_SECRET = 'cron-test'
  const { POST } = await modulo('app/api/[tenant]/evergreen/eventos/replay/route.ts')
  const res = await POST(
    peticion('/api/demo/evergreen/eventos/replay', {
      body: { source: 'ghl' },
      headers: { authorization: 'Bearer cron-test' },
    }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'eventos/replay')
  assert.match(cuerpo.error, /subcuenta/i)
  delete process.env.CRON_SECRET
})

test('requireTenant (helper real): si la lectura de acceso falla responde 500, no deja pasar ni dice 403', async () => {
  config({ fallos: { tenants: { message: 'sin conexión' }, tenant_members: { message: 'sin conexión' } } })
  const { requireTenant } = await import(pathToFileURL(join(root, 'lib/auth/requireTenant.ts')).href)
  const r = await requireTenant('demo')
  assert.ok('error' in r, 'no puede devolver una sesión válida cuando la lectura falló')
  assert.equal(r.error.status, 500)
  assert.notEqual(r.error.status, 403)
})

// ── 2. Firma pública (sign y sign-student) ──────────────────────────────────────────────────────

test('firma pública: fallo al leer el contrato → 500, no 404 «contrato no encontrado»', async () => {
  config({ fallos: { contracts: { message: 'sin conexión' } } })
  for (const ruta of [
    'app/api/public-contracts/sign/[token]/route.ts',
    'app/api/public-contracts/sign-student/[token]/route.ts',
  ]) {
    const { GET } = await modulo(ruta)
    const res = await GET(peticion('/api/public-contracts/sign/tok', { method: 'GET' }), params({ token: 'tok' }))
    const cuerpo = await json(res)
    assertFallaCerrado(res, cuerpo, ruta)
    assert.match(cuerpo.error, /No se pudo comprobar el enlace/)
    assert.notEqual(cuerpo.error, 'Contrato no encontrado')
  }
})

test('firma pública: fallo al comprobar la subcuenta del contrato → 500, no «enlace no existe»', async () => {
  config({
    datos: {
      contracts: { id: 'c1', tenant_id: 't-test', status: 'pendiente', body_snapshot: 'x', terms: {}, user_id: 'u1' },
    },
    fallos: { tenants: { message: 'sin conexión' } },
  })
  const { GET } = await modulo('app/api/public-contracts/sign/[token]/route.ts')
  const res = await GET(peticion('/api/public-contracts/sign/tok', { method: 'GET' }), params({ token: 'tok' }))
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'sign/tenant')
  assert.match(cuerpo.error, /No se pudo comprobar el enlace/)
})

// ── 3. contracts/my-status ──────────────────────────────────────────────────────────────────────

test('my-status: fallo al leer los contratos → 500 (no una lista vacía que deje el acceso sin bloquear)', async () => {
  config({ fallos: { contracts: { message: 'sin conexión' } } })
  const { GET } = await modulo('app/api/[tenant]/evergreen/contracts/my-status/route.ts')
  const res = await GET(
    peticion('/api/demo/evergreen/contracts/my-status', { method: 'GET' }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'my-status')
  assert.notEqual(cuerpo.bloqueaAcceso, false)
})

// ── 4. GA4 ──────────────────────────────────────────────────────────────────────────────────────

test('ga4: fallo al leer la conexión → 500, no «conectada: false» (pediría reconectar)', async () => {
  config({ fallos: { google_oauth_connections: { message: 'sin conexión' } } })
  const { GET } = await modulo('app/api/[tenant]/evergreen/ga4/route.ts')
  const res = await GET(peticion('/api/demo/evergreen/ga4', { method: 'GET' }), params({ tenant: 'demo' }))
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'ga4')
  assert.notEqual(cuerpo.conectada, false)
})

// ── 5. Formación ────────────────────────────────────────────────────────────────────────────────

test('formación: fallo al calcular la posición → 500, no un curso con position 0', async () => {
  config({ fallos: { training_courses: { message: 'sin conexión' } } })
  const { POST } = await modulo('app/api/[tenant]/evergreen/formacion/route.ts')
  const res = await POST(
    peticion('/api/demo/evergreen/formacion', { body: { action: 'crear_curso', title: 'Curso', description: 'Desc' } }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'formacion/crear_curso')
  assert.equal(cuerpo.ok, undefined)
})

test('formación: fallo al contar los SOPs o leer la lección → 500, no saltarse el tope', async () => {
  config({
    datos: { training_lessons: { id: '11111111-1111-4111-8111-111111111111' } },
    fallos: { training_resources: { message: 'sin conexión' } },
  })
  const { POST } = await modulo('app/api/[tenant]/evergreen/formacion/route.ts')
  const res = await POST(
    peticion('/api/demo/evergreen/formacion', {
      body: {
        action: 'crear_sop',
        lessonId: '11111111-1111-4111-8111-111111111111',
        title: 'SOP',
        url: 'https://example.test/sop',
      },
    }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'formacion/crear_sop')
  assert.equal(cuerpo.ok, undefined)
})

// ── 6. Webhooks (el proveedor reintenta solo si ve 500) ─────────────────────────────────────────

test('webhooks: fallo al resolver la subcuenta → 500 para que el proveedor reintente, no 401 «secreto inválido»', async () => {
  config({ fallos: { tenants: { message: 'sin conexión' } } })
  process.env.GHL_WEBHOOK_SECRET = 's3cret'
  process.env.CALENDLY_WEBHOOK_SECRET = 'cal-secret'

  const contrato = await modulo('app/api/[tenant]/evergreen/webhooks/contract/route.ts')
  const resContrato = await contrato.POST(
    peticion('/api/demo/evergreen/webhooks/contract', {
      body: { contractId: 'c1' },
      headers: { 'x-ghl-secret': 's3cret' },
    }),
    params({ tenant: 'demo' })
  )
  const cuerpoContrato = await json(resContrato)
  assertFallaCerrado(resContrato, cuerpoContrato, 'webhook contract/tenants')
  assert.notEqual(cuerpoContrato.error, 'Unauthorized')

  const ghl = await modulo('app/api/[tenant]/evergreen/webhooks/ghl/route.ts')
  const resGhl = await ghl.POST(
    peticion('/api/demo/evergreen/webhooks/ghl', {
      body: { type: 'AppointmentCreate' },
      headers: { 'x-ghl-secret': 's3cret' },
    }),
    params({ tenant: 'demo' })
  )
  const cuerpoGhl = await json(resGhl)
  assertFallaCerrado(resGhl, cuerpoGhl, 'webhook ghl/tenants')
  assert.notEqual(cuerpoGhl.error, 'Unauthorized')

  const calendly = await modulo('app/api/[tenant]/evergreen/webhooks/calendly/route.ts')
  const resCalendly = await calendly.POST(
    peticion('/api/demo/evergreen/webhooks/calendly', {
      texto: '{}',
      headers: { 'calendly-webhook-signature': 't=1,v1=00' },
    }),
    params({ tenant: 'demo' })
  )
  const cuerpoCalendly = await json(resCalendly)
  assertFallaCerrado(resCalendly, cuerpoCalendly, 'webhook calendly/tenants')
  assert.notEqual(cuerpoCalendly.error, 'Firma inválida')

  delete process.env.GHL_WEBHOOK_SECRET
  delete process.env.CALENDLY_WEBHOOK_SECRET
})

test('webhook de contrato: fallo al leer el contrato → 500 para que el proveedor reintente', async () => {
  config({
    datos: { tenants: { id: 't-test', status: 'active' } },
    fallos: { contracts: { message: 'sin conexión' } },
  })
  process.env.GHL_WEBHOOK_SECRET = 's3cret'
  const { POST } = await modulo('app/api/[tenant]/evergreen/webhooks/contract/route.ts')
  const res = await POST(
    peticion('/api/demo/evergreen/webhooks/contract', {
      body: { contractId: 'c1', signedUrl: 'https://example.test/f.pdf' },
      headers: { 'x-ghl-secret': 's3cret' },
    }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'webhook contract')
  assert.notEqual(cuerpo.error, 'Contrato no encontrado')
  delete process.env.GHL_WEBHOOK_SECRET
})

test('webhook de onboarding: fallo al resolver al alumno → 500, no 404 «alumno no encontrado»', async () => {
  config({ fallos: { contacts: { message: 'sin conexión' } } })
  process.env.ONBOARDING_INBOUND_SECRET = 'onb-secret'
  const { POST } = await modulo('app/api/[tenant]/evergreen/webhooks/onboarding/route.ts')
  const res = await POST(
    peticion('/api/demo/evergreen/webhooks/onboarding?event=click', {
      body: { email: 'alumno@example.test' },
      headers: { 'x-ghl-secret': 'onb-secret' },
    }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'webhook onboarding')
  assert.doesNotMatch(cuerpo.error ?? '', /Alumno no encontrado/)
  delete process.env.ONBOARDING_INBOUND_SECRET
})

test('webhook de GHL: fallo al comprobar la agenda existente → 500, no una agenda duplicada', async () => {
  config({
    datos: {
      tenants: { id: 't-test', status: 'active' },
      contacts: { id: 'contact-1' },
    },
    fallos: { appointments: { message: 'sin conexión' } },
  })
  process.env.GHL_WEBHOOK_SECRET = 's3cret'
  const { POST } = await modulo('app/api/[tenant]/evergreen/webhooks/ghl/route.ts')
  const res = await POST(
    peticion('/api/demo/evergreen/webhooks/ghl', {
      body: {
        type: 'AppointmentCreate',
        appointment: { id: 'apt-1', status: 'confirmed', startTime: '2026-12-01T10:00:00.000Z' },
        contact: { id: 'contact-1', email: 'lead@example.test' },
      },
      headers: { 'x-ghl-secret': 's3cret' },
    }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'webhook ghl')
  delete process.env.GHL_WEBHOOK_SECRET
})

test('webhook de Calendly: fallo al comprobar la cita existente → 500, no un duplicado', async () => {
  const crypto = await import('node:crypto')
  const secreto = 'cal-secret'
  config({
    datos: {
      tenants: { id: 't-test', status: 'active' },
      contacts: { id: 'contact-1' },
    },
    fallos: { appointments: { message: 'sin conexión' } },
  })
  process.env.CALENDLY_WEBHOOK_SECRET = secreto
  const t = '1735689600'
  const cuerpoRaw = JSON.stringify({
    event: 'invitee.created',
    payload: {
      email: 'lead@example.test',
      name: 'Lead Test',
      uri: 'https://api.calendly.com/scheduled_events/ev-1/invitees/inv-1',
      scheduled_event: {
        uri: 'https://api.calendly.com/scheduled_events/ev-1',
        start_time: '2026-12-01T10:00:00.000Z',
        end_time: '2026-12-01T10:30:00.000Z',
      },
    },
  })
  const firma = crypto.createHmac('sha256', secreto).update(`${t}.${cuerpoRaw}`).digest('hex')
  const { POST } = await modulo('app/api/[tenant]/evergreen/webhooks/calendly/route.ts')
  const res = await POST(
    peticion('/api/demo/evergreen/webhooks/calendly', {
      texto: cuerpoRaw,
      headers: { 'calendly-webhook-signature': `t=${t},v1=${firma}` },
    }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await json(res)
  assertFallaCerrado(res, cuerpo, 'webhook calendly')
  delete process.env.CALENDLY_WEBHOOK_SECRET
})

// ── 7. Atribución (dinero): tracking, closer y colaborador ─────────────────────────────────────

test('atribución: un fallo de lectura lanza en vez de devolver «no existe» (comisión a nadie)', async () => {
  const tracking = await modulo('lib/tracking.ts')
  const closer = await modulo('lib/appointments/closer.ts')
  const scope = await modulo('lib/collaborators/scope.ts')
  const sb = (await modulo('tests/fail-closed/fake-supabase.mjs')).createClient()

  config({ fallos: { users: { message: 'sin conexión' } } })
  await assert.rejects(
    () => tracking.resolveUserIdByTrackingCode(sb, 'ABC123', 't-test'),
    /No se pudo resolver el código de tracking/
  )

  config({ datos: { users: [{ id: 'u1' }] }, fallos: { tenant_members: { message: 'sin conexión' } } })
  await assert.rejects(() => tracking.firstMemberOf(sb, 't-test', ['u1']), /pertenencia a la subcuenta/)

  config({ fallos: { users: { message: 'sin conexión' } } })
  await assert.rejects(() => closer.closerDeLaSubcuenta(sb, 't-test', 'u1', true), /No se pudo comprobar el closer/)

  config({
    datos: { users: { id: 'u1', roles: { key: 'closer' } } },
    fallos: { tenant_members: { message: 'sin conexión' } },
  })
  await assert.rejects(() => closer.closerDeLaSubcuenta(sb, 't-test', 'u1', false), /pertenencia del closer/)

  config({ fallos: { collaborator_profiles: { message: 'sin conexión' } } })
  await assert.rejects(() => scope.resolverColaboradorPorCodigo(sb, 't-test', 'REF1'), /código de colaborador/)
})

test('atribución: «sin fila» sigue siendo null (no se inventa atribución)', async () => {
  const tracking = await modulo('lib/tracking.ts')
  const sb = (await modulo('tests/fail-closed/fake-supabase.mjs')).createClient()
  config({ datos: { users: [] } })
  assert.equal(await tracking.resolveUserIdByTrackingCode(sb, 'ABC123', 't-test'), null)
  config({ datos: { users: [{ id: 'u1' }], tenant_members: [] } })
  assert.equal(await tracking.firstMemberOf(sb, 't-test', ['u1']), null)
})

// ── 8. Asistente AI: las tools lanzan (el modelo no ve un cero) ───────────────────────────────

test('asistente AI: las seis tools de lectura lanzan cuando la lectura falla', async () => {
  const tools = await modulo('lib/ai/agent/tools.ts')
  const sb = (await modulo('tests/fail-closed/fake-supabase.mjs')).createClient()
  const ctx = { tenantId: 't-test', sb, env: {} }
  const periodo = { from: '2026-11-01', to: '2026-11-30' }

  // `async` convierte el throw síncrono (antes del primer await) en rechazo, que es lo que el
  // gateway ve: el `catch` de `runAgent` marca `is_error`.
  const casos = [
    ['campañas', async () => tools.getCampaignPerformance(ctx, {})],
    ['contactos', async () => tools.getContacts(ctx, 'ana')],
    ['transcripciones', async () => tools.searchTranscripts(ctx, 'precio')],
    ['objeciones', async () => tools.getTopObjections(ctx, periodo)],
    ['memoria del negocio', async () => tools.getBusinessMemory(ctx)],
    ['insights', async () => tools.getRecentInsights(ctx)],
  ]

  for (const [nombre, fn] of casos) {
    config({
      fallos: {
        campaigns: { message: 'sin conexión' },
        contacts: { message: 'sin conexión' },
        appointments: { message: 'sin conexión' },
        ai_business_facts: { message: 'sin conexión' },
        ai_insights: { message: 'sin conexión' },
      },
    })
    let fallo = null
    try {
      await fn()
    } catch (e) {
      fallo = e
    }
    assert.ok(fallo, `${nombre}: la tool tiene que lanzar, no devolver vacío`)
    assert.match(String(fallo && fallo.message), /No se (pudo|pudieron)/, `${nombre}: el error dice qué lectura falló`)
  }
})

test('asistente AI: el gateway marca la tool como is_error (el modelo no recibe un «0»)', async () => {
  const tools = await modulo('lib/ai/agent/tools.ts')
  const gateway = await modulo('lib/ai/agent/gateway.ts')

  // Servidor Anthropic falso: primera respuesta pide una tool que va a fallar, segunda cierra.
  const peticiones = []
  const servidor = createServer((req, res) => {
    let cuerpo = ''
    req.on('data', (c) => (cuerpo += c))
    req.on('end', () => {
      peticiones.push(JSON.parse(cuerpo))
      const respuesta =
        peticiones.length === 1
          ? {
              id: 'msg_1',
              type: 'message',
              role: 'assistant',
              model: 'claude-test',
              content: [{ type: 'tool_use', id: 'toolu_1', name: 'getRecentInsights', input: {} }],
              stop_reason: 'tool_use',
              stop_sequence: null,
              usage: { input_tokens: 1, output_tokens: 1 },
            }
          : {
              id: 'msg_2',
              type: 'message',
              role: 'assistant',
              model: 'claude-test',
              content: [{ type: 'text', text: 'No pude leer los insights.' }],
              stop_reason: 'end_turn',
              stop_sequence: null,
              usage: { input_tokens: 1, output_tokens: 1 },
            }
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(respuesta))
    })
  })
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve))
  const puerto = servidor.address().port
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${puerto}`
  process.env.ANTHROPIC_API_KEY = 'test-key'

  try {
    const sb = (await modulo('tests/fail-closed/fake-supabase.mjs')).createClient()
    config({ fallos: { ai_insights: { message: 'sin conexión' }, ai_business_facts: { message: 'sin conexión' } } })
    const llamadas = []
    const turno = await gateway.runAgent({
      tenantId: 't-test',
      aiEnv: { ANTHROPIC_API_KEY: 'test-key' },
      tenantName: 'Demo',
      sb,
      history: [{ role: 'user', content: '¿Qué insights hay?' }],
      onToolCall: (name, _input, ok, summary) => llamadas.push({ name, ok, summary }),
    })

    assert.equal(llamadas.length, 1, 'la tool se ejecutó')
    assert.equal(llamadas[0].ok, false, 'la tool falló y el gateway lo sabe')
    const segundo = peticiones[1]
    assert.ok(segundo, 'hubo una segunda ronda con el resultado de la tool')
    const resultados = segundo.messages.at(-1).content
    const resultadoTool = resultados.find((b) => b.type === 'tool_result')
    assert.ok(resultadoTool, 'el resultado de la tool viaja al modelo')
    assert.equal(resultadoTool.is_error, true, 'el gateway marca is_error para que el modelo no invente cifras')
    assert.match(String(resultadoTool.content), /No se pudieron leer los insights/)
    assert.equal(turno.text, 'No pude leer los insights.')
    // La tool también está expuesta: si el modelo la llamara, lanzaría.
    await assert.rejects(
      () => tools.getRecentInsights({ tenantId: 't-test', sb, env: {} }),
      /No se pudieron leer los insights/
    )
  } finally {
    await new Promise((resolve) => servidor.close(resolve))
    delete process.env.ANTHROPIC_BASE_URL
    delete process.env.ANTHROPIC_API_KEY
  }
})
