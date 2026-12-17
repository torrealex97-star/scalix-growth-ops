import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import test from 'node:test'

// ── W13 · «LECTURA CAÍDA NO ES "NO EXISTE"» — TERCER BARRIDO, PROBADO EJECUTANDO ──────────────
//
// El mismo patrón de SEG-03…SEG-07 seguía vivo en caminos que no estaban en la lista de rutas:
// subcuenta de los webhooks de compra y de Typeform, correos del borrado de PII, mapa de campañas
// de Meta, «lo ya subido» de YouTube y las dos lecturas de una pieza de lanzamiento. En todos,
// un fallo de BD se leía como «no hay nada»: 401 que el proveedor no reintenta, borrado «completo»
// con PII viva, campañas y reels duplicados o un «no encontrada» que era un 500 disfrazado.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
register(pathToFileURL(join(root, 'tests/fail-closed/hooks.mjs')).href, import.meta.url)

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://supabase.test'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test'

const modulo = (rel) => import(pathToFileURL(join(root, rel)).href)
const params = (obj) => ({ params: Promise.resolve(obj) })
const config = ({ fallos = {}, datos = {}, auth = {} } = {}) => {
  globalThis.__falloLectura = { fallos, datos, auth }
}

const sinConexion = { message: 'sin conexión' }

// ── 1. Webhooks de compra (Hotmart/Whop): la subcuenta caída no es una firma inválida ─────────

function entradaCompra(req) {
  return {
    req,
    params: params({ tenant: 'demo' }),
    fuente: 'hotmart',
    // Ninguno de estos callbacks puede llegar a ejecutarse: la lectura de la subcuenta falla antes.
    verificar: () => ({ valida: true, motivo: null }),
    derivar: () => null,
    extraerComprador: () => ({ email: null, fullName: null, phone: null }),
    toqueDesdePayload: () => ({}),
  }
}

test('hotmart/whop: fallo al leer la subcuenta → 500, no un 401 que el proveedor no reintenta', async () => {
  config({ fallos: { tenants: sinConexion } })
  const { procesarEntradaCompra } = await modulo('lib/webhooks/entradaCompras.ts')
  const req = new Request('https://app.test/api/demo/evergreen/webhooks/hotmart', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ event: 'PURCHASE_COMPLETE' }),
  })
  const res = await procesarEntradaCompra(entradaCompra(req))
  const cuerpo = await res.json()
  assert.equal(res.status, 500, `se esperaba 500, llegó ${res.status} (${JSON.stringify(cuerpo)})`)
  assert.match(String(cuerpo.error), /subcuenta/i)
  assert.notEqual(cuerpo.error, 'Firma inválida')
})

// ── 2. Webhook de Typeform: idéntico criterio ────────────────────────────────────────────────

test('typeform: fallo al leer la subcuenta → 500, no un 401 «Firma inválida»', async () => {
  config({ fallos: { tenants: sinConexion } })
  const { procesarEntradaTypeform } = await modulo('lib/typeform/entrada.ts')
  const req = new Request('https://app.test/api/demo/evergreen/webhooks/typeform', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ event_id: 'evt-1', form_response: { token: 'tok-1' } }),
  })
  const res = await procesarEntradaTypeform({ req, params: params({ tenant: 'demo' }) })
  const cuerpo = await res.json()
  assert.equal(res.status, 500, `se esperaba 500, llegó ${res.status} (${JSON.stringify(cuerpo)})`)
  assert.match(String(cuerpo.error), /subcuenta/i)
  assert.notEqual(cuerpo.error, 'Firma inválida')
})

// ── 3. Borrado de PII: sin los correos, el borrado no puede declararse completo ───────────────

test('erase-person: fallo al leer el contacto → aborta, no un informe «completo» con PII viva', async () => {
  const { erasePerson } = await modulo('lib/privacidad/erase-person.ts')
  const { POLITICA_SIN_DECIDIR } = await modulo('lib/privacidad/plan-borrado.ts')
  const cadena = {
    select: () => cadena,
    eq: () => cadena,
    maybeSingle: async () => ({ data: null, error: sinConexion }),
  }
  const sb = { from: () => cadena }
  await assert.rejects(
    () => erasePerson(sb, { tenantId: 't-1', contactId: 'c-1', politica: POLITICA_SIN_DECIDIR }),
    /No se pudo leer el contacto/
  )
})

// ── 4. Meta: el mapa de campañas caído no puede convertir cada sync en altas nuevas ───────────

test('meta/sync: fallo al leer las atribuciones → aborta, no un funnel a cero', async () => {
  const { runMetaSync } = await modulo('lib/meta/sync.ts')
  const cadena = {
    select: () => cadena,
    eq: () => cadena,
    range: async () => ({ data: null, error: sinConexion }),
    maybeSingle: async () => ({ data: null, error: sinConexion }),
    single: async () => ({ data: null, error: sinConexion }),
  }
  const sb = { from: () => cadena }
  await assert.rejects(
    () => runMetaSync(sb, 't-1', { META_ACCESS_TOKEN: 'token-de-prueba', META_AD_ACCOUNT_ID: 'act_1' }),
    /No se pudieron leer los datos del cruce Meta/
  )
})

test('meta/sync: fallo al leer las campañas existentes → aborta, no duplica campañas', async () => {
  const { runMetaSync } = await modulo('lib/meta/sync.ts')
  const ok = { data: null, error: null }
  const cadena = {
    select: () => cadena,
    eq: () => cadena,
    // Atribuciones, agendas y ventas responden vacío; campañas falla.
    range: async () => ({ data: [], error: null }),
    maybeSingle: async () => ok,
    single: async () => ok,
  }
  function from(tabla) {
    if (tabla === 'campaigns') {
      return {
        select: () => ({ eq: () => ({ eq: async () => ({ data: null, error: sinConexion }) }) }),
      }
    }
    return cadena
  }
  // Si el guard desapareciera, el sync intentaría hablar con Meta: se corta la red para que el
  // fallo de la prueba sea el de la lectura y no un timeout.
  const fetchOriginal = globalThis.fetch
  globalThis.fetch = async () => {
    throw new Error('red no disponible en la prueba')
  }
  try {
    await assert.rejects(
      () => runMetaSync({ from }, 't-1', { META_ACCESS_TOKEN: 'token-de-prueba', META_AD_ACCOUNT_ID: 'act_1' }),
      /No se pudieron leer las campañas existentes/
    )
  } finally {
    globalThis.fetch = fetchOriginal
  }
})

// ── 5. Los guards que no se pueden ejecutar sin red/LLM, comprobados en el código ─────────────

test('youtube/backfill: si falla la comparación con lo ya subido, no encola nada', () => {
  const src = readFileSync(join(root, 'lib/youtube/backfill.ts'), 'utf8')
  assert.match(src, /error: reelsErr/)
  assert.match(src, /error: knownErr/)
  assert.match(src, /const lecturaErr = reelsErr \?\? knownErr/)
  const guard = src.slice(src.indexOf('const lecturaErr'), src.indexOf('const lecturaErr') + 400)
  assert.match(
    guard,
    /if \(lecturaErr\) \{[\s\S]{0,200}?return\b/,
    'tras un fallo de lectura hay que salir sin insertar'
  )
})

test('generar-pieza: fallo de lectura con mensaje propio, no «no encontrada»', () => {
  const src = readFileSync(join(root, 'lib/launch/generar-pieza.ts'), 'utf8')
  assert.match(src, /error: piezaErr/)
  assert.match(src, /error: lanzErr/)
  assert.match(src, /if \(piezaErr\) throw new Error\('No se pudo leer la pieza/)
  assert.match(src, /if \(lanzErr\) throw new Error\('No se pudo leer el lanzamiento/)
})

test('meta/sync: las tres rutas de campañas leen su error antes de usar el mapa', () => {
  const src = readFileSync(join(root, 'lib/meta/sync.ts'), 'utf8')
  const lecturas = src.match(/const \{ data: existingRows, error: campanasErr \}/g) ?? []
  const guards = src.match(/if \(campanasErr\) throw new Error\(`No se pudieron leer las campañas existentes/g) ?? []
  assert.equal(lecturas.length, 3)
  assert.equal(guards.length, 3)
})

// ── 6. Los webhooks restantes: subcuenta caída ⇒ 500, nunca un 4xx que no se reintenta ──────

const webhookReq = (url, cabeceras = {}) =>
  new Request(`https://app.test${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...cabeceras },
    body: JSON.stringify({ id: 'evt-1', type: 'x' }),
  })

test('stripe: fallo de BD al resolver la subcuenta → 500, no un 404 «no encontrada»', async () => {
  config({ fallos: { tenants: sinConexion } })
  const { POST } = await modulo('app/api/[tenant]/evergreen/webhooks/stripe/route.ts')
  const res = await POST(
    webhookReq('/api/demo/evergreen/webhooks/stripe', { 'stripe-signature': 't=1,v1=deadbeef' }),
    params({ tenant: 'demo' })
  )
  const cuerpo = await res.json()
  assert.equal(res.status, 500, `se esperaba 500, llegó ${res.status} (${JSON.stringify(cuerpo)})`)
  assert.match(String(cuerpo.error), /subcuenta/i)
})

test('fathom: fallo de BD al resolver la subcuenta → 500, no un 401 «Firma inválida»', async () => {
  config({ fallos: { tenants: sinConexion } })
  const { POST } = await modulo('app/api/[tenant]/evergreen/webhooks/fathom/route.ts')
  const res = await POST(webhookReq('/api/demo/evergreen/webhooks/fathom'), params({ tenant: 'demo' }))
  const cuerpo = await res.json()
  assert.equal(res.status, 500, `se esperaba 500, llegó ${res.status} (${JSON.stringify(cuerpo)})`)
  assert.notEqual(cuerpo.error, 'Firma inválida')
})

test('ghl-mensajes: fallo de BD al resolver la subcuenta → 500, no un 401 «Unauthorized»', async () => {
  config({ fallos: { tenants: sinConexion } })
  const { POST } = await modulo('app/api/[tenant]/evergreen/webhooks/ghl-mensajes/route.ts')
  const res = await POST(webhookReq('/api/demo/evergreen/webhooks/ghl-mensajes'), params({ tenant: 'demo' }))
  const cuerpo = await res.json()
  assert.equal(res.status, 500, `se esperaba 500, llegó ${res.status} (${JSON.stringify(cuerpo)})`)
  assert.notEqual(cuerpo.error, 'Unauthorized')
})

test('onboarding: las cuatro lecturas distinguen «no hay» de «no se pudo leer»', () => {
  const src = readFileSync(join(root, 'app/api/[tenant]/evergreen/webhooks/onboarding/route.ts'), 'utf8')
  assert.match(src, /if \(tenantErr\) \{[\s\S]{0,250}?status: 500/)
  assert.match(
    src,
    /if \(cErr\) return NextResponse\.json\(\{ error: 'No se pudo comprobar el contrato' \}, \{ status: 500 \}\)/
  )
  const ventas =
    src.match(
      /if \(saleErr\) return NextResponse\.json\(\{ error: 'No se pudo comprobar la venta' \}, \{ status: 500 \}\)/g
    ) ?? []
  assert.equal(ventas.length, 2, 'las dos lecturas de venta (booked y completed) leen su error')
})

test('sign-student: al firmar, un fallo al leer el alumno aborta en vez de firmar sin correo', () => {
  const src = readFileSync(join(root, 'app/api/public-contracts/sign-student/[token]/route.ts'), 'utf8')
  assert.match(src, /if \(contactErr\) throw new Error\('No se pudo comprobar el alumno del contrato'\)/)
})

test('ghl: sin fecha real del contacto no se atribuye a colaboradores (fail-closed de dinero)', () => {
  const src = readFileSync(join(root, 'app/api/[tenant]/evergreen/webhooks/ghl/route.ts'), 'utf8')
  const idx = src.indexOf('error: fechasErr')
  assert.ok(idx > 0, 'la lectura de fechas tiene que recoger su error')
  const bloque = src.slice(idx, idx + 600)
  assert.match(bloque, /if \(fechasErr\) \{[\s\S]{0,300}?no se atribuye/, 'el error tiene su rama propia')
  assert.match(bloque, /\} else if \(!attributionDateBeforeCutoff/, 'la ausencia conserva la atribución')
})
