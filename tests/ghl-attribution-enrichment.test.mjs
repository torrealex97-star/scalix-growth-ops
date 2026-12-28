import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { combinarAtribucionGhl, necesitaIdentidadPublicitariaGhl } from '../lib/integrations/ghl-attribution.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const helper = readFileSync(join(root, 'lib/integrations/ghl-attribution.ts'), 'utf8')
const webhook = readFileSync(join(root, 'app/api/[tenant]/evergreen/webhooks/ghl/route.ts'), 'utf8')
const sync = readFileSync(join(root, 'lib/integrations/citas-sync.ts'), 'utf8')
const historyRoute = readFileSync(
  join(root, 'app/api/[tenant]/evergreen/settings/integraciones/history-sync/route.ts'),
  'utf8'
)
const integrationsPage = readFileSync(join(root, 'app/[tenant]/settings/integraciones/page.tsx'), 'utf8')

test('GHL consulta la ficha completa solo cuando el evento no trae atribución', () => {
  assert.match(helper, /tieneEvidenciaAtribucionGhl\(payload\)/)
  assert.match(helper, /contacts\/\$\{encodeURIComponent\(contactId\)\}/)
  assert.match(helper, /AbortSignal\.timeout\(10_000\)/)
})

test('el enriquecimiento solo copia campos de atribución y no pisa datos del evento', () => {
  assert.match(helper, /const ATTRIBUTION_KEYS/)
  assert.match(helper, /actual === undefined \|\| actual === null \|\| actual === ''/)
  assert.doesNotMatch(helper, /Object\.assign\(evento, contacto\)/)
})

test('el enriquecimiento conserva campaign id, ad id, nombre del anuncio y ad set del contacto', () => {
  const result = combinarAtribucionGhl(
    { id: 'evento', ad_id: 'ad-del-evento' },
    {
      campaignId: '120252786405750750',
      ad_id: 'ad-del-contacto',
      adName: 'Creatividad vídeo',
      adSetId: '120288888888888888',
    }
  )
  assert.equal(result.campaignId, '120252786405750750')
  assert.equal(result.ad_id, 'ad-del-evento', 'el evento conserva precedencia')
  assert.equal(result.adName, 'Creatividad vídeo')
  assert.equal(result.adSetId, '120288888888888888')
})

test('una UTM de Meta sin ad id pide enriquecer; orgánico o un ad id existente no gastan otra llamada', () => {
  assert.equal(necesitaIdentidadPublicitariaGhl({ utm_source: '120252786405750750' }), true)
  assert.equal(necesitaIdentidadPublicitariaGhl({ utm_source: 'facebook', fbclid: 'fb-click' }), true)
  assert.equal(necesitaIdentidadPublicitariaGhl({ utm_source: 'organic' }), false)
  assert.equal(
    necesitaIdentidadPublicitariaGhl({ utm_source: '120252786405750750', ad_id: '120299999999999999' }),
    false
  )
})

test('webhook y pull comparten el mismo enriquecimiento de contacto GHL', () => {
  assert.match(webhook, /enriquecerAtribucionDesdeContactoGhl\(payload, ghlContactId, cfg\.GHL_API_TOKEN\)/)
  assert.match(sync, /payloadContactoCache/)
  assert.match(sync, /enriquecerAtribucionDesdeContactoGhl\(event, ghlContactId, token\)/)
  assert.match(sync, /raw_payload: eventoConAtribucion/)
})

test('el histórico GHL se divide en lotes reanudables antes del timeout de Vercel', () => {
  assert.match(sync, /parseGhlHistoryCursor\(opts\.pageToken\)/)
  assert.match(sync, /nextPageToken = encodeGhlHistoryCursor\(\{ calendarIndex, eventIndex \}\)/)
  assert.match(historyRoute, /job: 'ghl-historico'/)
  assert.match(historyRoute, /deadlineMs: Date\.now\(\) \+ 40_000/)
  assert.match(historyRoute, /tieneSiguienteLote: Boolean\(r\.nextPageToken\)/)
})

test('la UI conserva y reanuda cursores tanto de Calendly como de GHL', () => {
  assert.match(integrationsPage, /const resumable = g\.id === 'calendly' \|\| g\.id === 'ghl'/)
  assert.match(integrationsPage, /localStorage\.setItem\(resumeKey/)
  assert.match(integrationsPage, /if \(!resumable \|\| !next\)/)
  assert.match(integrationsPage, /j\.appointmentsImported \?\? j\.imported/)
  assert.match(integrationsPage, /j\.appointmentsUpdated \?\? j\.updated/)
})
