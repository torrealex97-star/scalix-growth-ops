// FASE 5: el paso flojo se señala también en los embudos que aún no lo tenían (Ads, comercial y
// dinámico de Unit Economics). Misma regla que Funnels: mínimo sano y muestra mínima; sin muestra
// o sin dato no se acusa a nadie.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  MINIMO_CARGA_PAGINA,
  MINIMO_CIERRE,
  pasoFlojoAds,
  pasoFlojoComercial,
  pasoMasFlojo,
} from '../../lib/funnels/paso-flojo.ts'

const leer = (ruta) => readFileSync(ruta, 'utf8')

test('pasoMasFlojo elige el que está más lejos de su mínimo y respeta la muestra', () => {
  const r = pasoMasFlojo([
    { paso: 'visitas', parte: 500, base: 1000, minimo: 80, muestraMinima: 100 }, // 50 % (0,625)
    { paso: 'cierre', parte: 20, base: 100, minimo: 25, muestraMinima: 20 }, // 20 % (0,8)
  ])
  assert.equal(r.flojo.paso, 'visitas')
  assert.equal(r.juzgados, 2)

  assert.deepEqual(pasoMasFlojo([{ paso: 'cierre', parte: 0, base: 10, minimo: 25, muestraMinima: 20 }]), {
    flojo: null,
    juzgados: 0,
  })
  assert.equal(pasoMasFlojo([{ paso: 'cierre', parte: 20, base: 50, minimo: 25, muestraMinima: 20 }]).flojo, null)
  assert.equal(
    pasoMasFlojo([{ paso: 'visitas', parte: 10, base: 1000, minimo: 80, muestraMinima: 100, bloqueado: true }]).flojo,
    null
  )
})

test('embudo de Ads: señala la página que no carga o el cierre flojo con su muestra', () => {
  const pagina = pasoFlojoAds({ linkClicks: 1000, visitas: 500, llamadas: 100, cierres: 40 })
  assert.equal(pagina.flojo.paso, 'visitas')
  assert.equal(pagina.flojo.minimo, MINIMO_CARGA_PAGINA)
  assert.equal(pagina.flojo.perdidos, 500)

  const cierre = pasoFlojoAds({ linkClicks: 1000, visitas: 900, llamadas: 40, cierres: 4 })
  assert.equal(cierre.flojo.paso, 'cierre')
  assert.equal(cierre.flojo.minimo, MINIMO_CIERRE)
  assert.equal(cierre.flojo.perdidos, 36)

  // Sin muestra suficiente no se acusa a nadie.
  assert.equal(pasoFlojoAds({ linkClicks: 99, visitas: 10, llamadas: 19, cierres: 0 }).flojo, null)
  // Por encima de ambos mínimos tampoco.
  assert.equal(pasoFlojoAds({ linkClicks: 1000, visitas: 900, llamadas: 100, cierres: 30 }).flojo, null)
})

test('embudo comercial: juzga el cierre con la misma regla y muestra', () => {
  const flojo = pasoFlojoComercial({ asistencias: 40, ventas: 2 }).flojo
  assert.equal(flojo.paso, 'cierre')
  assert.equal(flojo.tasa, 5)
  assert.equal(flojo.perdidos, 38)
  assert.equal(pasoFlojoComercial({ asistencias: 10, ventas: 0 }).flojo, null, 'con 10 asistencias es ruido')
  assert.equal(pasoFlojoComercial({ asistencias: 40, ventas: 15 }).flojo, null)
})

test('los tres embudos que no lo tenían pintan el aviso del paso flojo', () => {
  const ads = leer('components/os/AdsFunnelPanel.tsx')
  assert.match(ads, /import \{ pasoFlojoAds \} from '@\/lib\/funnels\/paso-flojo'/)
  assert.match(ads, /pasoFlojoAds\(f\)/)
  assert.match(ads, /Mira primero la página/)
  assert.match(ads, /Mira primero la llamada/)

  const ventas = leer('components/analitica/EmbudoVentas.tsx')
  assert.match(ventas, /import \{ pasoFlojoComercial \} from '@\/lib\/funnels\/paso-flojo'/)
  assert.match(ventas, /pasoFlojoComercial\(/)
  assert.match(ventas, /Mira primero la llamada/)

  const chart = leer('components/os/FunnelChart.tsx')
  assert.match(chart, /import \{ pasoFlojo \} from '@\/lib\/funnels\/paso-flojo'/)
  assert.match(chart, /pasoFlojo\(stages, null\)/)
  assert.match(chart, /Mira primero la página/)
})
