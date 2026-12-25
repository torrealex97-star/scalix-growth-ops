import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { CAMPOS_CONTACTO_DE_CITA, COLUMNAS_CITA, SELECT_CITA, conFormulario } from '../lib/appointments/columnas.ts'
import { extraerRespuestas } from '../lib/metrics/respuestas-formulario.ts'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('la lista de citas pide todas las columnas menos la transcripción y el envío original', () => {
  const tipos = leer('lib/types/database-generated.ts')
  const desde = tipos.indexOf('    Appointments: {\n')
  const fila = tipos.slice(desde, tipos.indexOf('      Insert: {', desde))
  const reales = [...fila.matchAll(/^ {8}(\w+):/gm)].map((m) => m[1])
  assert.ok(reales.length > 55)
  assert.deepEqual(
    COLUMNAS_CITA.split(', ').sort(),
    reales.filter((c) => c !== 'transcript' && c !== 'raw_payload').sort()
  )
})

test('la cita ligera da las mismas respuestas del formulario que el envío completo', () => {
  const casos = [
    [
      'calendly',
      { event: { name: 'x' }, invitee: { email: 'a@b.c', questions_and_answers: [{ question: 'P', answer: 'R' }] } },
    ],
    [
      'typeform',
      {
        event_id: '1',
        form_response: {
          definition: { fields: [{ id: 'f', title: 'P' }] },
          answers: [{ field: { id: 'f' }, text: 'R' }],
        },
      },
    ],
    ['ghl', { id: '1', notes: 'nota', description: 'detalle' }],
    ['calendly', { event: { name: 'sin preguntas' } }],
    ['ghl', null],
  ]
  for (const [fuente, raw] of casos) {
    const ligera = conFormulario({
      id: 'cita',
      f_preguntas: raw?.invitee?.questions_and_answers ?? null,
      f_typeform: raw?.form_response ?? null,
      f_notas: raw?.notes ?? null,
      f_descripcion: raw?.description ?? null,
    })
    assert.deepEqual(extraerRespuestas(ligera.raw_payload, fuente), extraerRespuestas(raw, fuente))
    assert.deepEqual(Object.keys(ligera).sort(), ['id', 'raw_payload'])
  }
})

test('del contacto solo se piden los campos que usan las pantallas de citas', () => {
  assert.doesNotMatch(SELECT_CITA, /contacts\(\*/)
  assert.ok(SELECT_CITA.includes(`contacts(${CAMPOS_CONTACTO_DE_CITA.join(', ')})`))
})

test('Agendas y Seguimiento no vuelven a descargar todas las columnas', () => {
  for (const p of ['app/[tenant]/crm/agendas/page.tsx', 'app/[tenant]/crm/seguimiento/page.tsx']) {
    assert.match(leer(p), /\.select\(SELECT_CITA\)/)
    assert.match(leer(p), /\.map\(conFormulario\)/)
    assert.doesNotMatch(leer(p), /from\('appointments'\)\s*\.select\(\s*'\*/)
  }
})

test('la ficha no guarda ni analiza una transcripción que no ha leído', () => {
  const ficha = leer('components/appointments/AppointmentDetail.tsx')
  assert.match(ficha, /saveTranscriptFields = async \(\) => \{\s*if \(lecturaTranscripcion !== 'lista'\) return/)
  assert.match(ficha, /disabled=\{analyzing \|\| lecturaTranscripcion !== 'lista'\}/)
})
