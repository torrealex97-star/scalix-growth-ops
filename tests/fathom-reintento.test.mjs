import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { decideMatch } from '../lib/fathom/match.ts'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const read = (p) => readFileSync(join(root, p), 'utf8')
const sinComentarios = (src) => src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')
const RUTA = 'app/api/[tenant]/evergreen/fathom-revision/reintentar/route.ts'

// El reintento no puede dejar al revisor con una foto vieja: si un caso pasa de
// `sin_candidatos` a `ambigua` porque ya sincronizó una cita, la fila debe mostrar los
// candidatos y el motivo nuevos, sin cerrarse sola.
test('el reintento actualiza candidatos, motivo y tipo cuando el caso sigue dudoso', () => {
  const r = sinComentarios(read(RUTA))
  assert.match(r, /candidate_appointment_ids:\s*candidateIds/)
  assert.match(r, /reason_kind:\s*motivo/)
  assert.match(r, /reason:\s*decision\.reason/)
  assert.match(r, /decision\.kind === 'ambigua' \? 'ambigua' : 'sin_candidatos'/)
  // La actualización es solo para filas pendientes de esta subcuenta y comprueba error y filas.
  const bloque = r.slice(r.indexOf("decision.kind !== 'match'"), r.indexOf('const { data: citaActualizada'))
  assert.match(bloque, /\.eq\('tenant_id', auth\.tenantId\)/)
  assert.match(bloque, /\.eq\('status', 'pendiente'\)/)
  assert.match(bloque, /\.select\('id'\)/)
  assert.match(bloque, /refrescoError/)
  // Los casos dudosos no escriben en citas ni cierran la fila.
  assert.doesNotMatch(bloque, /from\('appointments'\)/)
  assert.doesNotMatch(bloque, /status: 'resuelta'/)
})

test('solo un match fuerte cierra la fila y marca asistencia; una cita ocupada va a revisión', () => {
  const r = sinComentarios(read(RUTA))
  // La asistencia sigue limitada a decisiones fuertes y a estados sin resolver.
  assert.match(r, /if \(decision\.kind === 'match'\)/)
  assert.match(r, /\.or\(FILTRO_ESTADOS_SIN_RESOLVER\)/)
  assert.doesNotMatch(r, /status: 'no_show'/)
  // El reintento lee el error de las citas en vez de tratarlo como "sin citas".
  assert.match(r, /citasError/)

  const base = '2026-09-10T10:00:00.000Z'
  const ocupada = decideMatch(
    { fathomMeetingId: 'https://fathom.video/share/abc', startedAt: base, email: 'lead@example.com' },
    [
      {
        id: 'cita-1',
        appointmentDatetime: '2026-09-10T10:02:00.000Z',
        fathomMeetingId: 'https://fathom.video/share/otra',
      },
    ]
  )
  assert.equal(ocupada.kind, 'ambigua')
  assert.deepEqual(ocupada.candidateIds, ['cita-1'])
})
