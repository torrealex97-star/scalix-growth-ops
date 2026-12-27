import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { conciliarLeads, conciliarVisitas } from '../lib/tracking/conciliacion.ts'

test('con la captura de hoy (58 de 661) el estado es crítico y lo explica', () => {
  const c = conciliarVisitas({ pixel: 58, meta: 661 })
  assert.equal(c.estado, 'critico')
  assert.equal(Math.round((c.ratio ?? 0) * 100), 9)
  assert.match(c.mensaje, /9 %/)
})

test('de acuerdo (≥70 %), a revisar (40-70 %) y exceso (>130 %)', () => {
  assert.equal(conciliarVisitas({ pixel: 600, meta: 661 }).estado, 'ok')
  assert.equal(conciliarVisitas({ pixel: 330, meta: 661 }).estado, 'revisar')
  assert.equal(conciliarVisitas({ pixel: 1000, meta: 661 }).estado, 'revisar')
})

test('muestra baja y datos que faltan no se convierten en veredicto', () => {
  assert.equal(conciliarVisitas({ pixel: 5, meta: 12 }).estado, 'muestra_baja')
  assert.equal(conciliarVisitas({ pixel: null, meta: 700 }).estado, 'sin_datos')
  assert.equal(conciliarVisitas({ pixel: 10, meta: null }).estado, 'sin_datos')
  assert.equal(conciliarVisitas({ pixel: 0, meta: 0 }).estado, 'muestra_baja')
})

test('conciliarLeads: Meta con muchos más leads que el CRM es crítico; el CRM por encima de Meta es revisar', () => {
  const critico = conciliarLeads({ crm: 124, meta: 482 })
  assert.equal(critico.estado, 'critico')
  assert.match(critico.mensaje, /289 % más leads que los leads de pago del CRM/)
  assert.match(critico.mensaje, /\(unas 3,9 veces\)/)
  assert.ok(!critico.mensaje.includes('389'), 'no confunde el porcentaje de exceso con el cociente')
  assert.ok(!critico.mensaje.includes('124') && !critico.mensaje.includes('482'), 'no repite las cifras de la etiqueta')
  assert.match(conciliarLeads({ crm: 250, meta: 482 }).mensaje, /leads de pago del CRM/)
  assert.match(conciliarLeads({ crm: 100, meta: 100 }).mensaje, /leads de pago del CRM/)
  assert.match(conciliarLeads({ crm: 200, meta: 100 }).mensaje, /leads de pago del CRM/)
  assert.equal(conciliarLeads({ crm: 250, meta: 482 }).estado, 'revisar')
  assert.equal(conciliarLeads({ crm: 100, meta: 100 }).estado, 'ok')
  assert.equal(conciliarLeads({ crm: 200, meta: 100 }).estado, 'revisar')
  assert.equal(conciliarLeads({ crm: 10, meta: 20 }).estado, 'muestra_baja')
  assert.equal(conciliarLeads({ crm: null, meta: 100 }).estado, 'sin_datos')
  assert.ok(!conciliarLeads({ crm: 10, meta: 20 }).mensaje.includes('20'), 'muestra baja tampoco repite la cifra')
})

test('el embudo carga landing_views de Meta, concilia y la pantalla lo muestra', () => {
  const q = readFileSync(new URL('../lib/funnels/queries.ts', import.meta.url), 'utf8')
  assert.match(q, /select\('impressions,link_clicks,landing_views,reach,spend,date'\)/)
  assert.match(q, /conciliarVisitas\(\{/)
  const p = readFileSync(new URL('../app/[tenant]/funnels/page.tsx', import.meta.url), 'utf8')
  assert.match(p, /Visitas: píxel frente a Meta/)
})
