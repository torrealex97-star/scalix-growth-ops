import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  CATALOG_BY_KEY,
  STAGE_CATALOG,
  defaultStageKeys,
  parseFunnelsConfig,
  resolveFunnelDef,
  stagesDeClaves,
} from '../../lib/funnels/config.ts'
import { computeFunnel } from '../../lib/funnels/compute.ts'
import { FUNNEL_DEFS } from '../../lib/funnels/definitions.ts'

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))))
const read = (p) => readFileSync(join(root, p), 'utf8')
const ok = (value, source = 'crm') => ({ value, status: 'ok', source, lastSync: null })

test('los pasos por defecto salen de los SOPs y todas las claves existen en el catálogo', () => {
  for (const family of ['vsl', 'webinar', 'profile', 'web_seo']) {
    const keys = defaultStageKeys(family)
    assert.ok(keys.length > 0, `${family} sin pasos`)
    for (const k of keys) assert.ok(CATALOG_BY_KEY.has(k), `${family}: ${k} no está en el catálogo`)
  }
  // El catálogo solo ofrece fuentes con cálculo real; nada de métricas inventadas.
  const fuentes = new Set(STAGE_CATALOG.map((s) => s.source))
  for (const f of ['meta', 'vsl', 'vsl_app', 'crm', 'ga4']) assert.ok(fuentes.has(f), `falta la fuente ${f}`)
  assert.ok(
    STAGE_CATALOG.every((s) => s.label && s.sop),
    'cada paso debe explicar qué mide y de qué SOP sale'
  )
})

test('la configuración valida pasos, campañas y vídeo; rechaza lo que no existe', () => {
  const bueno = parseFunnelsConfig({
    vsl: {
      stages: ['meta:impresiones', 'vsl_app:vsl_plays', 'crm:agendas', 'crm:cierres'],
      campaigns: ['11111111-1111-1111-1111-111111111111'],
      vslVideoId: '22222222-2222-2222-2222-222222222222',
    },
  })
  assert.ok('config' in bueno)
  assert.deepEqual(bueno.config.vsl?.stages, ['meta:impresiones', 'vsl_app:vsl_plays', 'crm:agendas', 'crm:cierres'])
  assert.deepEqual(parseFunnelsConfig(''), { config: {} })
  assert.ok('error' in parseFunnelsConfig({ vsl: { stages: ['inventada:metrica'] } }))
  assert.ok('error' in parseFunnelsConfig({ vsl: { campaigns: ['x y'] } }))
  assert.ok('error' in parseFunnelsConfig({ vsl: { vslVideoId: 'no-es-uuid' } }))
  assert.ok('error' in parseFunnelsConfig('lo que no es json'))
  // Una familia desconocida no se guarda ni rompe la lectura.
  assert.deepEqual(parseFunnelsConfig({ familia_rara: { stages: [] } }), { config: {} })
  // Una lista vacía no significa «los de siempre»: se rechaza. Dos pasos con el mismo id tampoco.
  assert.ok('error' in parseFunnelsConfig({ vsl: { stages: [] } }))
  assert.ok('error' in parseFunnelsConfig({ webinar: { stages: ['crm:registros', 'vsl:registros'] } }))
})

test('guardar los pasos por defecto conserva todos los pasos y no marca la familia como personalizada', () => {
  for (const family of ['vsl', 'webinar', 'profile', 'web_seo']) {
    const keys = defaultStageKeys(family)
    const parsed = parseFunnelsConfig(JSON.stringify({ [family]: { stages: keys } }))
    assert.ok('config' in parsed, `${family}: los pasos por defecto no pasan la validación`)
    const def = resolveFunnelDef(family, parsed.config[family])
    assert.deepEqual(
      def.stages.map((st) => st.id),
      FUNNEL_DEFS[family].stages.map((st) => st.id),
      `${family}: se pierde algún paso`
    )
    assert.deepEqual(def.stages, FUNNEL_DEFS[family].stages, `${family}: los pasos por defecto cambian de etiqueta`)
    assert.equal(def.description, FUNNEL_DEFS[family].description, `${family}: parece personalizada sin serlo`)
  }
  // Reordenar o acotar campañas sí es personalizar.
  const reordenada = resolveFunnelDef('vsl', { stages: [...defaultStageKeys('vsl')].reverse() })
  assert.match(reordenada.description, /configurado para esta subcuenta/)
  const conCampanas = resolveFunnelDef('vsl', { campaigns: ['11111111-1111-1111-1111-111111111111'] })
  assert.match(conCampanas.description, /configurado para esta subcuenta/)
})

test('quitar pasos o dejar una etapa sin fuente no rompe el cálculo del funnel', () => {
  // Solo dos pasos: el funnel se calcula con esos dos, sin inventar el resto.
  const corto = resolveFunnelDef('vsl', { stages: ['crm:leads', 'crm:cierres'] })
  const rCorto = computeFunnel({
    family: 'vsl',
    stages: corto.stages,
    counts: { leads: ok(40), cierres: ok(4) },
  })
  assert.deepEqual(
    rCorto.stages.map((s) => s.stage.id),
    ['leads', 'cierres']
  )
  assert.equal(rCorto.stages[1].conversionFromPrevious, 10)
  assert.equal(rCorto.incomplete, false)

  // Una etapa sin fuente (el CRM no da asistentes) queda marcada; la siguiente no se compara con
  // el hueco. Al pasar de personas a eventos, la tasa queda bloqueada, no inventada.
  const conHueco = resolveFunnelDef('vsl', {
    stages: ['crm:leads', 'crm:asistentes', 'vsl_app:vsl_plays', 'crm:cierres'],
  })
  const rHueco = computeFunnel({
    family: 'vsl',
    stages: conHueco.stages,
    counts: {
      leads: ok(40),
      asistentes: { value: null, status: 'no_configurada', source: 'crm', lastSync: null },
      vsl_plays: ok(100, 'vsl_app'),
      cierres: ok(8),
    },
  })
  assert.equal(rHueco.incomplete, true)
  assert.deepEqual(rHueco.unconfiguredSources, ['crm'])
  assert.equal(rHueco.stages[1].blockedBy, 'no_configurada')
  assert.equal(rHueco.stages[2].conversionFromPrevious, null)
  assert.equal(rHueco.stages[2].blockedBy, 'unidades_incompatibles')

  // Una etapa cuyo recuento ni siquiera se pidió (quitada o no calculada) no lanza error y queda
  // como fuente ilegible, no como cero.
  const rAusente = computeFunnel({
    family: 'vsl',
    stages: corto.stages,
    counts: { leads: ok(40) },
  })
  assert.equal(rAusente.stages[1].count.status, 'error_fuente')
  assert.equal(rAusente.stages[1].count.value, null)
})

test('los pasos configurados cambian el orden y el cálculo del funnel', () => {
  const def = resolveFunnelDef('vsl', { stages: ['vsl_app:vsl_plays', 'crm:agendas', 'crm:cierres'] })
  assert.deepEqual(
    def.stages.map((s) => s.id),
    ['vsl_plays', 'agendas', 'cierres']
  )
  const r = computeFunnel({
    family: 'vsl',
    stages: def.stages,
    counts: {
      vsl_plays: ok(120, 'vsl_app'),
      agendas: ok(30),
      cierres: ok(6),
      impresiones: ok(9999, 'meta'),
    },
  })
  assert.deepEqual(
    r.stages.map((s) => s.stage.id),
    ['vsl_plays', 'agendas', 'cierres']
  )
  const agendas = r.stages.find((s) => s.stage.id === 'agendas')
  // Eventos (VSL) y personas (CRM) no se dividen: la tasa queda bloqueada, no inventada.
  assert.equal(agendas.conversionFromPrevious, null)
  assert.equal(agendas.blockedBy, 'unidades_incompatibles')
  const cierres = r.stages.find((s) => s.stage.id === 'cierres')
  assert.equal(cierres.conversionFromPrevious, 20)
  // Sin configuración se mantienen los pasos de la familia.
  assert.equal(stagesDeClaves(undefined, 'vsl').length, 7)
})

test('el funnel lee la configuración de la subcuenta y la usa para pasos, campañas y VSL', () => {
  const route = read('app/api/[tenant]/evergreen/funnels/route.ts')
  assert.match(route, /getTenantConfig\(session\.tenantId\)/)
  assert.match(route, /parseFunnelsConfig\(cfg\[FUNNELS_CONFIG_KEY\]/)
  assert.match(route, /resolveFunnelDef\(family, familyCfg\)/)
  assert.match(route, /stages: def\.stages/)
  assert.match(route, /campaignIds: familyCfg\?\.campaigns/)
  assert.match(route, /vslVideoId: familyCfg\?\.vslVideoId/)
  // El cálculo recibe los pasos configurados, no los fijos de la familia.
  assert.match(route, /computeFunnel\(\{ family, stages: def\.stages/)
  // El aviso de «hay eventos de tracking» mira los pasos configurados, no los fijos de la familia.
  assert.match(route, /stagesNeedTracking\(def\.stages\)/)
  // La respuesta dice si hay pasos, campañas o vídeo VSL configurados.
  assert.match(route, /pasosPersonalizados: def\.pasosPersonalizados/)
  assert.match(route, /campanas: familyCfg\?\.campaigns\?\.length/)
  assert.match(route, /vslVideo: !!familyCfg\?\.vslVideoId/)
  // La pantalla lo enseña de forma visible y enlaza a la configuración.
  const page = read('app/[tenant]/funnels/page.tsx')
  assert.match(page, /Funnel configurado para esta subcuenta/)
  assert.match(page, /Ver configuración/)
  assert.match(page, /href=\{`\/\$\{tenant\}\/funnels\/config`\}/)
})

test('las campañas concretas filtran Meta y CRM; el VSL de la app cuenta vsl_sessions', () => {
  const q = read('lib/funnels/queries.ts')
  assert.match(q, /const ids = campanas \?\? \(await campanasAsignadas\(sb, tenantId, family\)\)/)
  assert.match(q, /contacts\.rows\.filter\(\(c\) => c\.campaign_id !== null && campaignIds\.includes/)
  assert.match(q, /opts\.vslVideoId/)
  assert.match(q, /restUrl\.searchParams\.set\('video_id', `eq\.\$\{videoId\}`\)/)
  assert.match(q, /stage\.source === 'vsl_app'/)
  assert.match(q, /countVslSessions\(sb, tenantId, 'created_at', range, undefined, videoId, 'vsl_app'\)/)
})

test('configurar funnels es solo de admin o dirección y guarda por subcuenta comprobando filas', () => {
  const route = read('app/api/[tenant]/evergreen/funnels/config/route.ts')
  assert.match(route, /requirePantalla\(tenant, '\/funnels'\)/)
  assert.match(route, /role === 'admin' \|\| session\.role === 'director'/)
  assert.match(route, /status: 403/)
  assert.match(route, /parseFunnelsConfig/)
  assert.match(route, /onConflict: 'tenant_id,key'/)
  assert.match(route, /\.select\('key'\)/)
  assert.match(route, /0 filas afectadas/)
  // La pantalla ofrece elegir pasos, fuentes, VSL de la app y campañas.
  const page = read('app/[tenant]/funnels/config/page.tsx')
  for (const texto of [
    'Pasos del funnel',
    'Añadir pasos por fuente de datos',
    'VSL de la propia app',
    'Campañas específicas',
  ])
    assert.ok(page.includes(texto), `falta la sección «${texto}»`)
  assert.ok(read('app/[tenant]/funnels/page.tsx').includes('/funnels/config'))
})
