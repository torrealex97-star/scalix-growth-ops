import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inicioReciente, necesitaHistorial } from '../lib/appointments/ventana.ts'

const page = readFileSync(new URL('../app/[tenant]/crm/agendas/page.tsx', import.meta.url), 'utf8')
const desde = inicioReciente(new Date(2026, 11, 26, 9, 30))

test('el calendario abre con 30 días atrás, desde medianoche', () => {
  assert.equal(desde.getTime(), new Date(2026, 10, 26).getTime())
  assert.equal(necesitaHistorial('calendario', new Date(2026, 11, 21), desde), false)
  assert.equal(necesitaHistorial('calendario', new Date(2027, 1, 1), desde), false)
  assert.equal(necesitaHistorial('calendario', desde, desde), false)
})

test('una semana que empieza antes de lo cargado pide el histórico', () => {
  assert.equal(necesitaHistorial('calendario', new Date(2026, 10, 23), desde), true)
})

test('tabla, análisis y métricas siempre cuentan sobre todas las citas', () => {
  for (const vista of ['tabla', 'analisis', 'metricas']) {
    assert.equal(necesitaHistorial(vista, new Date(2026, 11, 21), desde), true)
    assert.ok(page.includes(`!faltanCitas && view === '${vista}'`), `${vista} no se pinta con citas a medias`)
  }
})

test('una carga antigua no pisa a la última', () => {
  assert.ok(page.includes('if (carga !== ultimaCarga.current) return'))
})
