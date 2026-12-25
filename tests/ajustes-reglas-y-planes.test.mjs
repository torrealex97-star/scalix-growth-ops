import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { calculateCommissionsForCollection, PORCENTAJE_SIN_REGLA } from '../lib/commissions/calculator.ts'

const leer = (p) => readFileSync(new URL(`../app/[tenant]/settings/${p}/page.tsx`, import.meta.url), 'utf8')

test('sin reglas se paga el porcentaje por defecto que enseña la pantalla', () => {
  const filas = calculateCommissionsForCollection(
    't',
    { id: 'c', collected_at: '2026-12-01', commissionable_amount: 1000 },
    { id: 's', setter_id: 'a', closer_id: 'b' },
    []
  )
  const de = (rol) => filas.find((f) => f.participant_type === rol)
  assert.equal(de('setter').percent, PORCENTAJE_SIN_REGLA.setter)
  assert.equal(de('closer').percent, PORCENTAJE_SIN_REGLA.closer)
  assert.deepEqual([de('setter').commission_amount, de('closer').commission_amount], [50, 100])
  assert.match(leer('commission-rules'), /formatPercent\(PORCENTAJE_SIN_REGLA\[rol\]\)/)
})

test('editar una forma de pago apagada no la vuelve a encender', () => {
  const s = leer('products')
  const payload = s.slice(s.indexOf('const payload = {'), s.indexOf('if (editingPlan)'))
  assert.doesNotMatch(payload, /is_active/)
  assert.match(s, /insert\(\{ \.\.\.payload, is_active: true/)
})

test('si los niveles no se guardan, la pantalla vuelve a lo que había', () => {
  assert.match(leer('tramos'), /setMetric\(antes\.metric\)\s*setPeriod\(antes\.period\)/)
})
