// REGRESIÓN: el % de gasto sin campaña se mide sobre el MISMO ámbito que ve el embudo de Ads
// (la cuenta y las campañas seleccionadas en la pantalla), no sobre el gasto global de todas las
// cuentas activas mientras el ROAS está filtrado.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { totalesDeGastoSegunAmbito } from '../../lib/ads/spend-scope.ts'

const conocida = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const otraConocida = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const desconocida = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
const idsConocidas = new Set([conocida, otraConocida])

const gasto = {
  [conocida]: { spend: 600 },
  [otraConocida]: { spend: 300 },
  [desconocida]: { spend: 100 },
}

test('sin selección, el ámbito son todas las cuentas del catálogo y su gasto sin campaña', () => {
  assert.deepEqual(totalesDeGastoSegunAmbito(gasto, idsConocidas, null), {
    spendTotal: 1000,
    spendSinCampana: 100,
  })
})

test('con campañas seleccionadas, total y gasto sin campaña salen solo de esas campañas', () => {
  // Solo la campaña elegida: el gasto de las demás (y su hueco) queda fuera del embudo.
  assert.deepEqual(totalesDeGastoSegunAmbito(gasto, idsConocidas, new Set([conocida])), {
    spendTotal: 600,
    spendSinCampana: 0,
  })
  // Una campaña seleccionada que no está en el catálogo sí es gasto sin campaña del ámbito.
  assert.deepEqual(totalesDeGastoSegunAmbito(gasto, idsConocidas, new Set([conocida, desconocida])), {
    spendTotal: 700,
    spendSinCampana: 100,
  })
})

test('una selección vacía de campañas no deja el ámbito a cero', () => {
  assert.deepEqual(totalesDeGastoSegunAmbito(gasto, idsConocidas, null), {
    spendTotal: 1000,
    spendSinCampana: 100,
  })
})

test('la ruta acota por cuenta y campañas seleccionadas el mismo gasto del embudo', () => {
  const ruta = readFileSync('app/api/[tenant]/evergreen/meta/spend-range/route.ts', 'utf8')
  // La cuenta elegida en la pantalla se aplica a la lectura de campaign_daily.
  assert.match(ruta, /q = q\.eq\('account_id', account\)/)
  // Campañas seleccionadas: se validan y se usan para acotar los dos totales con el helper.
  assert.match(ruta, /campanasParam\.some\(\(value\) => !UUID\.test\(value\)\)/)
  assert.match(
    ruta,
    /totalesDeGastoSegunAmbito\(\s*byCampaign,\s*idsConocidas,\s*campanasParam\.length > 0 \? new Set\(campanasParam\) : null\s*\)/
  )
})

test('la página pide el gasto con la cuenta y las campañas seleccionadas, y se lo pasa al embudo', () => {
  const page = readFileSync('app/[tenant]/marketing/adquisicion/campanas/page.tsx', 'utf8')
  assert.match(page, /if \(accountFilter !== 'all'\) p\.set\('account', accountFilter\)/)
  assert.match(page, /if \(selectedCampaignIds\.length > 0\) p\.set\('campaigns', selectedCampaignIds\.join\(','\)\)/)
  // Las dos llamadas a spend-range (carga y recarga tras sync) llevan el mismo ámbito.
  const llamadas = page.match(/spend-range\?from=[^\n`]*\$\{spendParams\}/g) ?? []
  assert.equal(llamadas.length, 2, 'alguna llamada a spend-range se quedó sin el ámbito del embudo')
  assert.match(page, /gastoSinCampana=\{spendScope\}/)
})
