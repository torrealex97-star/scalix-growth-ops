import test from 'node:test'
import assert from 'node:assert/strict'
import {
  crearDiccionario,
  idInvalido,
  inferirClase,
  diagnosticoUrlTags,
  trackingOk,
  filasDesdeAnuncios,
  paginaDeUrl,
  auditarDiccionario,
} from '../lib/meta/diccionario.ts'

const ent = (nivel, external_id, nombre, extra = {}) => ({ nivel, external_id, nombre, ...extra })

test('resolver: alias manual > nombre de Meta > histórico > etiqueta con el ID, nunca vacío', () => {
  const d = crearDiccionario(
    [ent('anuncio', '111', 'AD 17', { alias_manual: 'Ganador LAL2' }), ent('anuncio', '222', 'AD 10')],
    [{ nivel: 'anuncio', external_id: '333', nombre: 'AD viejo', visto_desde: '2026-10-01', visto_hasta: '2026-11-01' }]
  )
  assert.deepEqual(
    [d.resolver('anuncio', '111').nombre, d.resolver('anuncio', '111').origen],
    ['Ganador LAL2', 'alias']
  )
  assert.equal(d.resolver('anuncio', '222').origen, 'meta')
  const h = d.resolver('anuncio', '333')
  assert.equal(h.nombre, 'AD viejo')
  assert.equal(h.origen, 'historico')
  assert.equal(h.sincronizado, false)
  const x = d.resolver('anuncio', '120253255763730750')
  assert.equal(x.origen, 'sin_sincronizar')
  assert.match(x.nombre, /…763750 \(sin sincronizar\)|…730750 \(sin sincronizar\)/)
  assert.ok(x.nombre.length > 0)
  assert.deepEqual(d.noResueltos(), [{ nivel: 'anuncio', id: '120253255763730750' }])
})

test('resolver: el alias en blanco no tapa el nombre de Meta; el histórico vigente gana al cerrado', () => {
  const d = crearDiccionario(
    [ent('campana', '9', 'Campaña X', { alias_manual: '   ' })],
    [
      { nivel: 'campana', external_id: '8', nombre: 'Antiguo', visto_desde: '1', visto_hasta: '2026-11-01' },
      { nivel: 'campana', external_id: '8', nombre: 'Vigente', visto_desde: '2', visto_hasta: null },
    ]
  )
  assert.equal(d.resolver('campana', '9').nombre, 'Campaña X')
  assert.equal(d.resolver('campana', '8').nombre, 'Vigente')
})

test('resolver: plantillas sin resolver, vacío y 0 no son IDs', () => {
  const d = crearDiccionario([])
  for (const malo of [null, undefined, '', '  ', '{{ad.id}}', '%7B%7Bad.id%7D%7D', 'undefined', 'null', '0']) {
    assert.equal(idInvalido(malo), true, String(malo))
    assert.equal(d.resolver('anuncio', malo).origen, 'sin_id')
  }
  assert.equal(idInvalido('120253255763730750'), false)
})

test('ruta: sigue la jerarquía por IDs aunque dos anuncios compartan nombre', () => {
  const d = crearDiccionario([
    ent('anuncio', 'a1', 'AD 17 | VSL', {
      campana_external_id: 'c1',
      conjunto_external_id: 's1',
      creativo_external_id: 'k1',
    }),
    ent('anuncio', 'a2', 'AD 17 | VSL', {
      campana_external_id: 'c1',
      conjunto_external_id: 's2',
      creativo_external_id: 'k1',
    }),
    ent('conjunto', 's1', 'LOOKALIKE 2'),
    ent('conjunto', 's2', 'INTERESES 2'),
    ent('campana', 'c1', 'AGENDA | VSL'),
    ent('creativo', 'k1', 'Creativo de ejemplo'),
  ])
  assert.equal(d.ruta('a1').conjunto.nombre, 'LOOKALIKE 2')
  assert.equal(d.ruta('a2').conjunto.nombre, 'INTERESES 2')
  assert.equal(d.ruta('a2').campana.nombre, 'AGENDA | VSL')
  assert.equal(d.ruta('a1').creativo.nombre, 'Creativo de ejemplo')
  const sin = d.ruta('zzz')
  assert.equal(sin.conjunto.origen, 'sin_id')
})

test('clase: el objetivo de alcance o la pista de nombre dan consciencia; lo demás, conversión', () => {
  assert.equal(inferirClase('OUTCOME_AWARENESS', 'x'), 'consciencia')
  assert.equal(inferirClase('video_views', 'x'), 'consciencia')
  assert.equal(inferirClase('OUTCOME_ENGAGEMENT', 'VISUALIZACION | POST-AGENDA'), 'consciencia')
  assert.equal(inferirClase('OUTCOME_LEADS', 'AGENDA | VSL | AUDIENCIA FRÍA'), 'conversion')
  assert.equal(inferirClase(null, null), 'conversion')
})

test('url_tags: detecta el montaje antiguo (utm_source = ID de campaña, utm_content = nombre)', () => {
  const viejo = 'utm_source={{campaign.id}}&utm_campaign={{campaign.name}}&utm_content={{ad.name}}'
  const p = diagnosticoUrlTags(viejo)
  assert.ok(p.includes('sin_ad_id') && p.includes('sin_adset_id') && p.includes('sin_campaign_id'))
  assert.ok(p.includes('utm_source_no_es_meta'))
  assert.ok(p.includes('utm_content_es_nombre'))
  assert.equal(trackingOk(viejo, true), false)
  assert.deepEqual(diagnosticoUrlTags(''), ['sin_parametros'])
})

test('url_tags: el montaje nuevo con los tres IDs es correcto, también codificado', () => {
  const nuevo =
    'utm_source=meta&utm_medium=paid_social&utm_campaign={{campaign.id}}&utm_content={{ad.id}}&utm_term={{adset.id}}&ad_id={{ad.id}}&adset_id={{adset.id}}&campaign_id={{campaign.id}}'
  assert.deepEqual(diagnosticoUrlTags(nuevo), [])
  assert.equal(trackingOk(nuevo, true), true)
  assert.equal(trackingOk(nuevo.replace(/\{\{/g, '%7B%7B').replace(/\}\}/g, '%7D%7D'), true), true)
})

test('trackingOk: creativo sin leer es null (un hueco no es un false)', () => {
  assert.equal(trackingOk(undefined, false), null)
  assert.equal(trackingOk(undefined, true), false)
})

test('filasDesdeAnuncios: genera los 5 niveles con jerarquía y marca el tracking', () => {
  const filas = filasDesdeAnuncios(
    [
      {
        id: 'a1',
        name: 'AD 17 | VSL',
        status: 'ACTIVE',
        effective_status: 'CAMPAIGN_PAUSED',
        adset_id: 's1',
        adset_name: 'LOOKALIKE 2',
        campaign_id: 'c1',
        campaign_name: 'AGENDA | VSL',
        objective: 'OUTCOME_LEADS',
        creative_id: 'k1',
        creative_name: 'Fórmate',
        url_tags: 'ad_id={{ad.id}}&adset_id={{adset.id}}&campaign_id={{campaign.id}}',
        destino_url: 'https://ejemplo.com/vsl?x=1',
      },
    ],
    'act_1',
    '2026-12-20T16:00:00Z'
  )
  const por = Object.fromEntries(filas.map((f) => [f.nivel, f]))
  assert.deepEqual(Object.keys(por).sort(), ['anuncio', 'campana', 'conjunto', 'creativo', 'pagina'])
  assert.equal(por.anuncio.conjunto_external_id, 's1')
  assert.equal(por.anuncio.creativo_external_id, 'k1')
  assert.equal(por.anuncio.tracking_ok, true)
  assert.equal(por.campana.objetivo, 'OUTCOME_LEADS')
  assert.equal(por.pagina.external_id, 'ejemplo.com/vsl')
  assert.ok(filas.every((f) => f.cuenta_id === 'act_1'))
})

test('filasDesdeAnuncios: anuncio sin creativo leído deja tracking_ok en null, no en false', () => {
  const filas = filasDesdeAnuncios([{ id: 'a1', name: 'x', status: 'PAUSED' }], null, 'ahora')
  assert.equal(filas.length, 1)
  assert.equal(filas[0].tracking_ok, null)
})

test('filasDesdeAnuncios: no registra IDs inválidos y nombre vacío no deja la fila en blanco', () => {
  const filas = filasDesdeAnuncios(
    [
      { id: '{{ad.id}}', name: 'plantilla', status: 'ACTIVE' },
      { id: '1234567', name: '   ', status: 'ACTIVE' },
    ],
    null,
    'ahora'
  )
  assert.equal(filas.length, 1)
  assert.equal(filas[0].nombre, 'Anuncio …234567')
})

test('paginaDeUrl: sin protocolo, query, hash ni barra final', () => {
  assert.equal(paginaDeUrl('https://ejemplo.com/vsl/?a=1#x'), 'ejemplo.com/vsl')
  assert.equal(paginaDeUrl(''), null)
  assert.equal(paginaDeUrl(undefined), null)
})

test('auditoría: lista los anuncios sin ad_id con su ruta y separa los que no se pudieron leer', () => {
  const a = auditarDiccionario([
    ent('campana', 'c1', 'AGENDA | VSL', { clase: 'conversion' }),
    ent('campana', 'c2', 'VISUALIZACION', { clase: 'consciencia' }),
    ent('campana', 'c3', 'Sin clase'),
    ent('conjunto', 's1', 'LOOKALIKE 2'),
    ent('anuncio', 'a1', 'AD 17', {
      campana_external_id: 'c1',
      conjunto_external_id: 's1',
      tracking_ok: false,
      url_tags: 'utm_source={{campaign.id}}',
      estado_efectivo: 'PAUSED',
    }),
    ent('anuncio', 'a2', 'AD 10', { campana_external_id: 'c1', conjunto_external_id: 's1', tracking_ok: true }),
    ent('anuncio', 'a3', 'AD 5', { tracking_ok: null }),
    ent('anuncio', 'a4', 'AD borrado', { tracking_ok: false, estado: 'DELETED' }),
  ])
  assert.equal(a.anuncios, 3)
  assert.equal(a.conTrackingOk, 1)
  assert.equal(a.sinTrackingOk, 1)
  assert.equal(a.sinLeer, 1)
  assert.equal(a.sinTracking[0].nombre, 'AD 17')
  assert.equal(a.sinTracking[0].conjunto, 'LOOKALIKE 2')
  assert.equal(a.sinTracking[0].campana, 'AGENDA | VSL')
  assert.ok(a.sinTracking[0].problemas.includes('utm_source_no_es_meta'))
  assert.deepEqual(a.campanasPorClase, { consciencia: 1, conversion: 1, sinClase: 1 })
})

test('los parámetros recomendados no tienen ningún problema según el propio diagnóstico', async () => {
  const { PARAMETROS_URL_RECOMENDADOS } = await import('../lib/meta/diccionario.ts')
  assert.deepEqual(diagnosticoUrlTags(PARAMETROS_URL_RECOMENDADOS), [])
  assert.equal(trackingOk(PARAMETROS_URL_RECOMENDADOS, true), true)
})

test('auditoría: la lista de anuncios a corregir va primero por gasto y el sin dato al final', () => {
  const mal = { tracking_ok: false, url_tags: '' }
  const a = auditarDiccionario(
    [
      ent('anuncio', 'a1', 'Barato', mal),
      ent('anuncio', 'a2', 'Caro', mal),
      ent('anuncio', 'a3', 'Sin dato', mal),
      ent('anuncio', 'a4', 'Medio', mal),
    ],
    [],
    new Map([
      ['a1', 5],
      ['a2', 530],
      ['a4', 80],
    ])
  )
  assert.deepEqual(
    a.sinTracking.map((x) => x.nombre),
    ['Caro', 'Medio', 'Barato', 'Sin dato']
  )
  assert.equal(a.sinTracking[3].gasto, null)
  assert.equal(a.sinTracking[0].gasto, 530)
})

test('catálogo de atribución: el respaldo usa el nombre de Meta (no el alias) y el nombre del conjunto', async () => {
  const { anunciosParaCatalogo } = await import('../lib/meta/diccionario.ts')
  const r = anunciosParaCatalogo(
    [ent('anuncio', 'a1', 'AD 17', { alias_manual: 'Ganador', campana_external_id: 'c1', conjunto_external_id: 's1' })],
    [ent('conjunto', 's1', 'LOOKALIKE 2')]
  )
  assert.deepEqual(r, [{ external_id: 'a1', campaign_external_id: 'c1', name: 'AD 17', adset_name: 'LOOKALIKE 2' }])
})
