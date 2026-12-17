import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { register } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'
import test from 'node:test'

// ── W13 · LA OTRA MITAD DE «UN HUECO NO ES UN CERO»: AUSENCIA ≠ FALLO ─────────────────────────
//
// Los tests de `lecturas-fail-closed-w13` demuestran que un `{ error }` produce 500 / aborta. Esta
// suite demuestra lo contrario en el mismo sitio: una fila que DE VERDAD no existe sigue dando el
// mismo 404/401, el mismo duplicado o la misma lista vacía que antes. Un arreglo que convirtiera
// «no existe» en 500 sería una sobrecorrección: rompería los 404 legítimos y haría que el proveedor
// reintentara para siempre un payload que nunca va a existir.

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
const vacio = { data: null, error: null }

const webhookReq = (url) =>
  new Request(`https://app.test${url}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ id: 'evt-1', type: 'x' }),
  })

// ── 1. Los cinco webhooks: una subcuenta inexistente conserva su 401/404 ─────────────────────

test('stripe: subcuenta inexistente → 404 (no 500)', async () => {
  config({ datos: { tenants: null } })
  const { POST } = await modulo('app/api/[tenant]/evergreen/webhooks/stripe/route.ts')
  const res = await POST(webhookReq('/api/demo/evergreen/webhooks/stripe'), params({ tenant: 'demo' }))
  assert.equal(res.status, 404)
  assert.equal((await res.json()).error, 'Subcuenta no encontrada')
})

test('fathom: subcuenta inexistente → 401 «Firma inválida» (no 500)', async () => {
  config({ datos: { tenants: null } })
  const { POST } = await modulo('app/api/[tenant]/evergreen/webhooks/fathom/route.ts')
  const res = await POST(webhookReq('/api/demo/evergreen/webhooks/fathom'), params({ tenant: 'demo' }))
  assert.equal(res.status, 401)
  assert.equal((await res.json()).error, 'Firma inválida')
})

test('ghl-mensajes: subcuenta inexistente → 401 «Unauthorized» (no 500)', async () => {
  config({ datos: { tenants: null } })
  const { POST } = await modulo('app/api/[tenant]/evergreen/webhooks/ghl-mensajes/route.ts')
  const res = await POST(webhookReq('/api/demo/evergreen/webhooks/ghl-mensajes'), params({ tenant: 'demo' }))
  assert.equal(res.status, 401)
  assert.equal((await res.json()).error, 'Unauthorized')
})

test('hotmart/whop: subcuenta inexistente → 401 «Firma inválida» (no 500)', async () => {
  config({ datos: { tenants: null } })
  const { procesarEntradaCompra } = await modulo('lib/webhooks/entradaCompras.ts')
  const res = await procesarEntradaCompra({
    req: webhookReq('/api/demo/evergreen/webhooks/hotmart'),
    params: params({ tenant: 'demo' }),
    fuente: 'hotmart',
    verificar: () => ({ valida: true, motivo: null }),
    derivar: () => null,
    extraerComprador: () => ({ email: null, fullName: null, phone: null }),
    toqueDesdePayload: () => ({}),
  })
  assert.equal(res.status, 401)
  assert.equal((await res.json()).error, 'Firma inválida')
})

test('typeform: subcuenta inexistente → 401 «Firma inválida» (no 500)', async () => {
  config({ datos: { tenants: null } })
  const { procesarEntradaTypeform } = await modulo('lib/typeform/entrada.ts')
  const res = await procesarEntradaTypeform({
    req: webhookReq('/api/demo/evergreen/webhooks/typeform'),
    params: params({ tenant: 'demo' }),
  })
  assert.equal(res.status, 401)
  assert.equal((await res.json()).error, 'Firma inválida')
})

// ── 2. Las libs: «no hay fila» sigue siendo un resultado normal ──────────────────────────────

/** Cliente falso universal: cualquier cadena resuelve `res`; las escrituras también «van bien». */
function cadenaTodo(res = vacio) {
  const b = {
    select: () => b,
    eq: () => b,
    neq: () => b,
    in: () => b,
    not: () => b,
    order: () => b,
    limit: () => b,
    range: async () => res,
    maybeSingle: async () => res,
    single: async () => res,
    insert: () => b,
    update: () => b,
    upsert: () => b,
    delete: () => b,
    then: (ok, mal) => Promise.resolve(res).then(ok, mal),
  }
  return b
}

test('erase-person: contacto inexistente → informe normal, no un error', async () => {
  const { erasePerson } = await modulo('lib/privacidad/erase-person.ts')
  const { POLITICA_SIN_DECIDIR } = await modulo('lib/privacidad/plan-borrado.ts')
  const informes = await erasePerson(
    { from: () => cadenaTodo() },
    { tenantId: 't-1', contactId: 'c-1', politica: POLITICA_SIN_DECIDIR }
  )
  assert.equal(typeof informes.completo, 'boolean')
  assert.equal(informes.tenantId, 't-1')
})

test('generar-pieza: pieza inexistente → «Pieza no encontrada» (no «no se pudo leer»)', async () => {
  const { generarPieza } = await modulo('lib/launch/generar-pieza.ts')
  await assert.rejects(
    () => generarPieza({ from: () => cadenaTodo() }, 't-1', 'p-inexistente', {}),
    /^Error: Pieza no encontrada$/
  )
})

test('youtube/backfill: sin reels ni subidas → 0, sin encolar ni lanzar', async () => {
  const { runYoutubeSync } = await modulo('lib/youtube/backfill.ts')
  const env = {
    YOUTUBE_CLIENT_ID: 'id',
    YOUTUBE_CLIENT_SECRET: 'secreto',
    YOUTUBE_REFRESH_TOKEN: 'refresh',
  }
  const n = await runYoutubeSync({ from: () => cadenaTodo() }, { igUserId: 'x', token: 'y' }, 't-1', env, {
    backfillLimit: 1,
  })
  assert.equal(n, 0)
})

// ── 3. Orden de los guards: el «no hay» queda DESPUÉS del «no se pudo», nunca al revés ───────

test('onboarding: el 404 por contrato/venta ausente sigue siendo 404 y va después del guard', () => {
  const src = readFileSync(join(root, 'app/api/[tenant]/evergreen/webhooks/onboarding/route.ts'), 'utf8')
  const guardContrato = src.indexOf('if (cErr)')
  const ausenteContrato = src.indexOf("if (!c) return NextResponse.json({ error: 'Sin contrato de alumno")
  assert.ok(guardContrato > 0 && ausenteContrato > guardContrato, 'primero el fallo, después la ausencia')
  const guardVenta = src.indexOf('if (saleErr)')
  const ausenteVenta = src.indexOf("if (!sale) return NextResponse.json({ error: 'Sin venta para este contacto' }")
  assert.ok(guardVenta > 0 && ausenteVenta > guardVenta)
  assert.equal((src.match(/if \(saleErr\)/g) ?? []).length, 2, 'las dos ventas conservan su 404')
})

test('sign-student: sin contacto sigue firmando con los datos del firmante (solo el fallo aborta)', () => {
  const src = readFileSync(join(root, 'app/api/public-contracts/sign-student/[token]/route.ts'), 'utf8')
  const guard = src.indexOf('if (contactErr) throw')
  const uso = src.indexOf('studentEmail = contact?.email ?? null')
  assert.ok(guard > 0 && uso > guard, 'el guard solo cubre el error; la ausencia sigue su curso')
})

test('ghl: contacto sin fechas sigue atribuyendo (el fail-closed es solo para el error)', () => {
  const src = readFileSync(join(root, 'app/api/[tenant]/evergreen/webhooks/ghl/route.ts'), 'utf8')
  const idx = src.indexOf('} else if (!attributionDateBeforeCutoff(fechas ?? {})) {')
  assert.ok(idx > 0, 'la rama de ausencia (fechas ?? {}) conserva la atribución')
  const bloque = src.slice(idx - 500, idx + 200)
  assert.match(bloque, /if \(fechasErr\)/, 'el error tiene su propia rama antes')
  assert.match(bloque, /colaboradorId = ref\.id/, 'la ausencia de fechas no bloquea la atribución')
})
