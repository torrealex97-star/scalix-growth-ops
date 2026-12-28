import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { compararTasa } from '../../lib/metrics/tasas-ventas.ts'

test('compararTasa: variación porcentual, signo y sentido según la tasa', () => {
  assert.deepEqual(compararTasa(60, 50, 'mayor_mejor'), {
    previo: 50,
    delta: 20,
    deltaType: 'up',
    deltaSentiment: 'positive',
  })
  assert.deepEqual(compararTasa(40, 50, 'mayor_mejor'), {
    previo: 50,
    delta: -20,
    deltaType: 'down',
    deltaSentiment: 'negative',
  })
  // No-show y cancelación: bajar es bueno.
  assert.deepEqual(compararTasa(10, 20, 'menor_mejor'), {
    previo: 20,
    delta: -50,
    deltaType: 'down',
    deltaSentiment: 'positive',
  })
  assert.deepEqual(compararTasa(20, 20, 'mayor_mejor'), {
    previo: 20,
    delta: 0,
    deltaType: 'neutral',
    deltaSentiment: 'neutral',
  })
})

test('compararTasa: sin dato actual o anterior no compara; con anterior 0 no inventa porcentaje', () => {
  assert.equal(compararTasa(null, 50, 'mayor_mejor'), null)
  assert.equal(compararTasa(50, null, 'mayor_mejor'), null)
  assert.equal(compararTasa(50, undefined, 'mayor_mejor'), null)
  const conCero = compararTasa(25, 0, 'mayor_mejor')
  assert.deepEqual(conCero, { previo: 0, delta: null })
})

test('las tarjetas de tasas muestran el objetivo B2C/B2B de asistencia y comparan con el periodo anterior', () => {
  const page = readFileSync('app/[tenant]/analitica/embudo/page.tsx', 'utf8')
  assert.match(page, /getPreviousPeriodRange\(range\)/)
  assert.match(page, /OBJETIVO_ASISTENCIA\[tipoNegocio\]/)
  assert.match(page, /target=\{targetAsistencia\}/)
  const comparaciones = page.match(/propsComparacion\(/g) ?? []
  assert.ok(comparaciones.length >= 7, `cada tasa debe compararse: ${comparaciones.length}`)
  assert.match(page, /Cierre sobre ofertas[\s\S]{0,350}propsComparacion\(metrics\.cierre\.sobreOfertas/)
})
