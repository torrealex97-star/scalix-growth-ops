// Etiquetas en GHL: la app avisa a GoHighLevel poniendo una etiqueta en la ficha; los workflows de GHL reaccionan.
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  anadirEtiquetasGhl,
  ETIQUETA_POR_HALLAZGO,
  etiquetaDeHallazgo,
  GhlEtiquetasError,
  quitarEtiquetasGhl,
} from '../lib/ghl/etiquetas.ts'

const falso = (status = 200) => {
  const llamadas = []
  const fetchImpl = async (url, init) => {
    llamadas.push({ url: String(url), init })
    return new Response(JSON.stringify({}), { status })
  }
  return { fetchImpl, llamadas }
}

test('añadir etiquetas: POST a /contacts/{id}/tags con la cabecera de versión y el cuerpo exacto', async () => {
  const { fetchImpl, llamadas } = falso()
  await anadirEtiquetasGhl({ token: 'tkn', contactId: 'abc123', tags: ['app-cuota-vencida'], fetchImpl })
  assert.equal(llamadas.length, 1)
  assert.equal(llamadas[0].url, 'https://services.leadconnectorhq.com/contacts/abc123/tags')
  assert.equal(llamadas[0].init.method, 'POST')
  assert.equal(llamadas[0].init.headers.Authorization, 'Bearer tkn')
  assert.ok(llamadas[0].init.headers.Version, 'las escrituras de GHL exigen la cabecera Version')
  assert.equal(llamadas[0].init.headers['Content-Type'], 'application/json')
  assert.deepEqual(JSON.parse(llamadas[0].init.body), { tags: ['app-cuota-vencida'] })
})

test('quitar etiquetas: DELETE con el mismo cuerpo', async () => {
  const { fetchImpl, llamadas } = falso()
  await quitarEtiquetasGhl({ token: 't', contactId: 'abc', tags: ['app-cuota-vencida'], fetchImpl })
  assert.equal(llamadas[0].init.method, 'DELETE')
  assert.deepEqual(JSON.parse(llamadas[0].init.body), { tags: ['app-cuota-vencida'] })
})

test('normaliza: minúsculas, sin duplicados y el id del contacto escapado en la URL', async () => {
  const { fetchImpl, llamadas } = falso()
  await anadirEtiquetasGhl({
    token: 't',
    contactId: 'a/b c',
    tags: ['App-Cuota-Vencida', 'app-cuota-vencida'],
    fetchImpl,
  })
  assert.equal(llamadas[0].url, 'https://services.leadconnectorhq.com/contacts/a%2Fb%20c/tags')
  assert.deepEqual(JSON.parse(llamadas[0].init.body), { tags: ['app-cuota-vencida'] })
})

test('errores de GHL en palabras claras: 403 pide el permiso, 404 contacto borrado, 429 reintento', async () => {
  const msg = async (status) => {
    try {
      await anadirEtiquetasGhl({
        token: 't',
        contactId: 'abc',
        tags: ['app-venta-sin-pago'],
        fetchImpl: falso(status).fetchImpl,
      })
    } catch (e) {
      assert.ok(e instanceof GhlEtiquetasError)
      assert.equal(e.status, status)
      return e.message
    }
    assert.fail('debía lanzar')
  }
  assert.match(await msg(403), /contacts\.write/)
  assert.match(await msg(401), /contacts\.write/)
  assert.match(await msg(404), /borrado en GHL/)
  assert.match(await msg(429), /limitado/)
  assert.match(await msg(500), /500/)
})

test('rechaza lo que no debe salir: contacto vacío, sin etiquetas o etiqueta con caracteres raros — sin llamar a GHL', async () => {
  const { fetchImpl, llamadas } = falso()
  for (const p of [
    { contactId: '', tags: ['app-x'] },
    { contactId: 'abc', tags: [] },
    { contactId: 'abc', tags: ['  '] },
    { contactId: 'abc', tags: ['con "comillas"'] },
    { contactId: 'abc', tags: ['importe 500€'] },
  ])
    await assert.rejects(() => anadirEtiquetasGhl({ token: 't', ...p, fetchImpl }), GhlEtiquetasError)
  assert.equal(llamadas.length, 0)
})

test('mapa de hallazgo → etiqueta: las tres reglas del P0, sin importes ni datos personales en el nombre', () => {
  assert.deepEqual(Object.keys(ETIQUETA_POR_HALLAZGO).sort(), [
    'cuota_vencida_sin_cobrar',
    'suscripcion_termina_antes',
    'venta_sin_pago',
  ])
  for (const t of Object.values(ETIQUETA_POR_HALLAZGO)) assert.match(t, /^app-[a-z-]+$/)
  assert.equal(etiquetaDeHallazgo('cuota_vencida_sin_cobrar'), 'app-cuota-vencida')
  assert.equal(etiquetaDeHallazgo('pago_stripe_sin_cobro'), null, 'solo los hallazgos con acción definida')
})
