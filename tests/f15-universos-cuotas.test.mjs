import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('la proyección suma lo que falta de verdad, no las cuotas por su estado guardado', () => {
  const s = leer('app/[tenant]/finanzas/analitica/proyeccion/page.tsx')
  // Canceladas, vigiladas y pagadas sin enlazar las descarta la cartera (cuotas-cubiertas.test.mjs).
  assert.match(s, /useCartera\(\)/)
  assert.match(s, /estado === 'vencida' \|\| q\.estado === 'pendiente'/)
  assert.doesNotMatch(s, /sale_expected_installments/)
})

test('la morosidad calcula la deuda vencida sobre todas las cuotas, no sobre el periodo', () => {
  const s = leer('components/finanzas/InstallmentsMorosidadView.tsx')
  // El recuento de listas y sus bordes se prueban en tests/cartera-cobros.test.mjs; aquí, que nadie le meta un periodo.
  assert.match(s, /cuotasDeMorosidad\(ventas, hoy\)/)
  assert.doesNotMatch(s, /inPeriod|getPeriodRange/)
})
