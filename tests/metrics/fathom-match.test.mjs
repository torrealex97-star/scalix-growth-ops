import assert from 'node:assert/strict'
import test from 'node:test'
import { decideMatch, MATCH_WINDOW_MINUTES, STRONG_MATCH_WINDOW_MINUTES } from '../../lib/fathom/match.ts'

const T = (iso) => new Date(iso).toISOString()
const base = '2026-09-10T10:00:00.000Z'
const shift = (minutes) => T(new Date(new Date(base).getTime() + minutes * 60000).toISOString())

const meeting = (over = {}) => ({
  fathomMeetingId: 'https://fathom.video/share/abc',
  startedAt: base,
  email: 'lead@example.com',
  ...over,
})

// ── El caso que causaba la corrupción de datos ──────────────────────────────
// Antes, dos citas candidatas => la transcripción se escribía en LAS DOS, el mismo
// fathom_meeting_id quedaba en las dos, y el re-sync siguiente parecía idempotente habiendo
// dejado una fila con una llamada que no ocurrió ahí.
test('dos citas igual de cerca NO se emparejan: van a revisión', () => {
  const d = decideMatch(meeting(), [
    { id: 'a', appointmentDatetime: shift(-10) },
    { id: 'b', appointmentDatetime: shift(+10) },
  ])
  assert.equal(d.kind, 'ambigua')
  assert.deepEqual(d.candidateIds.sort(), ['a', 'b'])
  assert.match(d.reason, /adivinar/)
})

test('dos candidatos dentro de la ventana amplia van a revisión aunque uno esté más cerca', () => {
  const d = decideMatch(meeting(), [
    { id: 'cerca', appointmentDatetime: shift(+2) },
    { id: 'lejos', appointmentDatetime: shift(+80) },
  ])
  assert.equal(d.kind, 'ambigua')
  assert.deepEqual(d.candidateIds.sort(), ['cerca', 'lejos'])
})

test('el identificador de Fathom manda sobre la proximidad', () => {
  // Aunque otra cita esté más cerca en el tiempo, si la reunión ya está estampada en una, es esa.
  const d = decideMatch(meeting(), [
    { id: 'estampada', appointmentDatetime: shift(+60), fathomMeetingId: 'https://fathom.video/share/abc' },
    { id: 'mas_cerca', appointmentDatetime: shift(+1) },
  ])
  assert.equal(d.kind, 'ya_importada')
  assert.equal(d.appointmentId, 'estampada')
})

test('si el identificador ya está en varias citas, no se elige una: revisión', () => {
  const d = decideMatch(meeting(), [
    { id: 'a', appointmentDatetime: shift(+5), fathomMeetingId: 'https://fathom.video/share/abc' },
    { id: 'b', appointmentDatetime: shift(+60), fathomMeetingId: 'https://fathom.video/share/abc' },
  ])
  assert.equal(d.kind, 'ambigua')
  assert.deepEqual(d.candidateIds.sort(), ['a', 'b'])
  assert.match(d.reason, /varias citas/i)
})

test('fuera de la ventana no hay emparejamiento, ni el más cercano vale', () => {
  const d = decideMatch(meeting(), [{ id: 'a', appointmentDatetime: shift(MATCH_WINDOW_MINUTES + 1) }])
  assert.equal(d.kind, 'sin_candidatos')
  assert.match(d.reason, new RegExp(String(MATCH_WINDOW_MINUTES)))
})

test('la evidencia fuerte exige una única cita dentro de la ventana estricta', () => {
  const borde = decideMatch(meeting(), [{ id: 'a', appointmentDatetime: shift(STRONG_MATCH_WINDOW_MINUTES) }])
  assert.equal(borde.kind, 'match')
  assert.equal(borde.appointmentId, 'a')

  // A 16 min ya no es evidencia fuerte: va a revisión con su única candidata.
  const debil = decideMatch(meeting(), [{ id: 'a', appointmentDatetime: shift(STRONG_MATCH_WINDOW_MINUTES + 1) }])
  assert.equal(debil.kind, 'ambigua')
  assert.deepEqual(debil.candidateIds, ['a'])
  assert.match(debil.reason, /revisión humana/i)

  // En el borde de la ventana amplia tampoco se empareja solo.
  const amplia = decideMatch(meeting(), [{ id: 'a', appointmentDatetime: shift(MATCH_WINDOW_MINUTES) }])
  assert.equal(amplia.kind, 'ambigua')
  assert.deepEqual(amplia.candidateIds, ['a'])
})

test('una cita que ya tiene otra llamada importada no se pisa: va a revisión', () => {
  const d = decideMatch(meeting(), [
    { id: 'ocupada', appointmentDatetime: shift(+2), fathomMeetingId: 'https://fathom.video/share/otra' },
  ])
  assert.equal(d.kind, 'ambigua')
  assert.deepEqual(d.candidateIds, ['ocupada'])
  assert.match(d.reason, /otra reunión importada/i)
})

test('tres candidatos empatados se listan todos para revisión, no se elige el primero', () => {
  const d = decideMatch(meeting(), [
    { id: 'a', appointmentDatetime: shift(-5) },
    { id: 'b', appointmentDatetime: shift(0) },
    { id: 'c', appointmentDatetime: shift(+5) },
  ])
  assert.equal(d.kind, 'ambigua')
  assert.equal(d.candidateIds.length, 3)
})

test('sin hora, sin email, sin id o sin candidatos no se inventa nada', () => {
  assert.equal(
    decideMatch(meeting({ startedAt: null }), [{ id: 'a', appointmentDatetime: base }]).kind,
    'sin_candidatos'
  )
  assert.equal(decideMatch(meeting({ email: null }), [{ id: 'a', appointmentDatetime: base }]).kind, 'sin_candidatos')
  assert.equal(
    decideMatch(meeting({ fathomMeetingId: null }), [{ id: 'a', appointmentDatetime: shift(3) }]).kind,
    'sin_candidatos'
  )
  assert.equal(decideMatch(meeting(), []).kind, 'sin_candidatos')
})

test('la decisión nunca devuelve más de un appointmentId para escribir', () => {
  // Invariante central: si hay duda, no hay escritura. Nunca "escribe en todas".
  const casos = [
    [
      { id: 'a', appointmentDatetime: shift(-10) },
      { id: 'b', appointmentDatetime: shift(+10) },
    ],
    [{ id: 'a', appointmentDatetime: shift(2) }],
    [],
  ]
  for (const candidatos of casos) {
    const d = decideMatch(meeting({ fathomMeetingId: null }), candidatos)
    if (d.kind === 'match' || d.kind === 'ya_importada') {
      assert.equal(typeof d.appointmentId, 'string')
      assert.ok(!Array.isArray(d.appointmentId))
    } else {
      assert.ok(d.kind === 'ambigua' || d.kind === 'sin_candidatos')
    }
  }
})
