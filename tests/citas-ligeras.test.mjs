import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { COLUMNAS_CITA } from '../lib/appointments/columnas.ts'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('la lista de citas pide todas las columnas menos la transcripción', () => {
  const tipos = leer('lib/types/database-generated.ts')
  const desde = tipos.indexOf('    Appointments: {\n')
  const fila = tipos.slice(desde, tipos.indexOf('      Insert: {', desde))
  const reales = [...fila.matchAll(/^ {8}(\w+):/gm)].map((m) => m[1])
  assert.ok(reales.length > 55)
  assert.deepEqual(COLUMNAS_CITA.split(', ').sort(), reales.filter((c) => c !== 'transcript').sort())
})

test('Agendas y Seguimiento no vuelven a descargar todas las columnas', () => {
  for (const p of ['app/[tenant]/crm/agendas/page.tsx', 'app/[tenant]/crm/seguimiento/page.tsx']) {
    assert.match(leer(p), /\.select\(SELECT_CITA\)/)
    assert.doesNotMatch(leer(p), /from\('appointments'\)\s*\.select\(\s*'\*/)
  }
})

test('la ficha no guarda ni analiza una transcripción que no ha leído', () => {
  const ficha = leer('components/appointments/AppointmentDetail.tsx')
  assert.match(ficha, /saveTranscriptFields = async \(\) => \{\s*if \(lecturaTranscripcion !== 'lista'\) return/)
  assert.match(ficha, /disabled=\{analyzing \|\| lecturaTranscripcion !== 'lista'\}/)
})
