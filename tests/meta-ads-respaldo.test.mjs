import test from 'node:test'
import assert from 'node:assert/strict'
import { fetchMetaAds } from '../lib/meta/client.ts'

const cfg = { token: 't', accountId: 'act_1', version: 'v25.0' }
const respuesta = (cuerpo, status = 200) => new Response(JSON.stringify(cuerpo), { status })
const anuncio = (extra = {}) => ({
  id: '111',
  name: 'AD 1',
  status: 'ACTIVE',
  effective_status: 'ACTIVE',
  adset: { id: 's1', name: 'Conjunto' },
  campaign: { id: 'c1', name: 'Campaña', objective: 'OUTCOME_LEADS' },
  ...extra,
})

async function conFetch(simulado, fn) {
  const original = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(String(url))
    return simulado(String(url), urls.length)
  }
  try {
    return { resultado: await fn(), urls }
  } finally {
    globalThis.fetch = original
  }
}

test('lectura ampliada: trae IDs de conjunto, objetivo, parámetros de URL y destino del creativo', async () => {
  const { resultado, urls } = await conFetch(
    () =>
      respuesta({
        data: [
          anuncio({
            creative: {
              id: 'k1',
              name: 'Creativo',
              url_tags: 'ad_id={{ad.id}}',
              object_story_spec: { video_data: { call_to_action: { value: { link: 'https://ejemplo.com/vsl' } } } },
            },
          }),
        ],
      }),
    () => fetchMetaAds(cfg)
  )
  assert.equal(urls.length, 1)
  assert.match(urls[0], /creative\{/)
  assert.equal(resultado[0].adset_id, 's1')
  assert.equal(resultado[0].objective, 'OUTCOME_LEADS')
  assert.equal(resultado[0].creative_id, 'k1')
  assert.equal(resultado[0].url_tags, 'ad_id={{ad.id}}')
  assert.equal(resultado[0].destino_url, 'https://ejemplo.com/vsl')
})

test('respaldo: si Meta rechaza la lectura ampliada, se vuelve a la consulta sin creativo y el sync no se cae', async () => {
  const { resultado, urls } = await conFetch(
    (url) =>
      /creative\{/.test(url)
        ? respuesta({ error: { code: 100, message: 'Please reduce the amount of data you are asking for' } }, 400)
        : respuesta({ data: [anuncio()] }),
    () => fetchMetaAds(cfg)
  )
  assert.equal(resultado.length, 1)
  assert.equal(resultado[0].adset_id, 's1')
  // Creativo no leído = ausente (el diccionario lo trata como hueco), nunca «sin parámetros».
  assert.equal(resultado[0].creative_id, undefined)
  assert.equal(resultado[0].url_tags, undefined)
  assert.ok(urls.length >= 2)
  assert.doesNotMatch(urls[urls.length - 1], /creative\{/)
})

test('si la consulta base también falla, el error se propaga como antes', async () => {
  await assert.rejects(
    conFetch(
      () => respuesta({ error: { code: 190, message: 'Invalid OAuth access token' } }, 401),
      () => fetchMetaAds(cfg)
    )
  )
})
