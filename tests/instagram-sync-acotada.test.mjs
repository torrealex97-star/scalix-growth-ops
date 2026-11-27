import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('la sync de medias de Instagram va en lotes paralelos con presupuesto de tiempo', () => {
  const s = leer('lib/instagram/sync.ts')
  assert.match(s, /const LOTE = 6/)
  assert.match(s, /Promise\.all\(\s*lote\.map/)
  assert.match(s, /const presupuesto = opts\?\.presupuestoMs \?\? PRESUPUESTO_IG_MS/)
  assert.match(s, /if \(Date\.now\(\) > finMedias\)/)
  // Se guarda por lote, no al final: un corte no pierde lo ya leído.
  assert.match(s, /\.upsert\(grupo, \{ onConflict: 'tenant_id,external_id'/)
  assert.doesNotMatch(s, /for \(const m of medias\) \{\s*let ins/)
})

test('el presupuesto deja margen real bajo los 60 s y ningún tramo corre sin plazo', () => {
  const s = leer('lib/instagram/sync.ts')
  assert.match(s, /const PRESUPUESTO_IG_MS = 40_000/)
  // Un instante de corte por tramo: medias, Facebook/DMs y YouTube.
  assert.match(s, /const finMedias = inicio \+ presupuesto - RESERVA_OPCIONALES_MS/)
  assert.match(s, /const finFacebook = inicio \+ presupuesto - RESERVA_YOUTUBE_MS/)
  assert.match(s, /const finOpcionales = inicio \+ presupuesto/)
  // El plazo se propaga a las llamadas externas de cada paso opcional, no solo al bucle de medias.
  assert.match(s, /resolveFbPageId\(cfg, igUserId, finFacebook\)/)
  assert.match(s, /getPageAccessToken\(cfg, pageId, finFacebook\)/)
  assert.match(s, /fetchConversationStats\(cfg, pageId, pat, finFacebook\)/)
  assert.match(s, /deadlineMs: finOpcionales/)
  assert.match(s, /evt: 'instagram\.sync\.step', paso, elapsedMs/)
  assert.match(s, /margenOpcionalesMs \?\? 42_000/)
  assert.match(s, /opts\?\.mediaLimit \?\? 40/)
  assert.ok((s.match(/marca\(/g) || []).length >= 6)
})

test('la sync no rellena con 0 las métricas que no pudo leer', () => {
  const s = leer('lib/instagram/sync.ts')
  const c = leer('lib/instagram/client.ts')
  // `follows` no tiene fuente por publicación: escribirla era un 0 fijo sobre la columna.
  assert.doesNotMatch(s, /follows: ins\.follows/)
  assert.doesNotMatch(c, /follows: 0/)
  // Las métricas leídas se esparcen tal cual, sin `?? 0` de relleno.
  assert.match(s, /\.\.\.ins,/)
  assert.match(s, /\.\.\.acc,/)
  // Lo que Facebook no devolvió se omite en vez de guardarse como 0.
  assert.match(s, /if \(r\.views !== null\) row\.views = r\.views/)
})

test('una conexión de Google marcada por el fallo antiguo del permiso email se repara sola', () => {
  const s = leer('app/api/[tenant]/evergreen/oauth/google/connections/route.ts')
  assert.match(s, /startsWith\('Faltan permisos concedidos'\)/)
  assert.match(s, /ambitosFaltantes\(SCOPES\[fila\.provider\], fila\.scopes\.join\(' '\)\)\.length === 0/)
  assert.match(s, /status: 'conectada', last_error: null/)
})
