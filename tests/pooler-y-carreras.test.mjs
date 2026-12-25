import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { buildDefaultTerms } from '../lib/contracts/terms.ts'
import { normalizarEventoRaw } from '../lib/tracking/normalizar.ts'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('los clientes SQL por el pooler no encadenan consultas en una conexión', () => {
  for (const p of ['lib/vsl/db.ts', 'lib/mcp/sql-executor.ts']) assert.match(leer(p), /max_pipeline: 1,/, p)
  assert.match(leer('lib/vsl/db.ts'), /query_timeout: 20,/)
})

/** Base de datos donde otro evento crea la fila entre nuestra lectura y nuestro alta. */
function baseConCarrera() {
  const lecturas = {}
  const guardado = []
  const from = (tabla) => {
    let alta = false
    const carrera = tabla === 'analytics_visitors' || tabla === 'analytics_sessions'
    const responde = () => {
      if (!carrera) return { data: null, error: null }
      if (alta) return { data: null, error: { code: '23505', message: 'duplicate key' } }
      lecturas[tabla] = (lecturas[tabla] ?? 0) + 1
      return { data: lecturas[tabla] > 1 ? { id: `${tabla}-1` } : null, error: null }
    }
    const q = new Proxy(
      {},
      {
        get: (_t, k) => {
          if (k === 'then') return (ok) => ok(responde())
          return (fila) => {
            if (k === 'insert') alta = true
            if (k === 'insert' || k === 'upsert') guardado.push([tabla, fila])
            return q
          }
        },
      }
    )
    return q
  }
  return { sb: { from }, guardado }
}

test('dos eventos simultáneos: el segundo usa el visitante y la sesión del primero', async () => {
  const { sb, guardado } = baseConCarrera()
  const r = await normalizarEventoRaw(sb, {
    tenantId: 't',
    siteId: 's',
    rawId: 'r',
    body: { event: 'page_view', anonymous_id: 'anon', session_id: 'ses' },
    eventName: 'page_view',
    eventId: 'e1',
    receivedAt: new Date('2026-12-25T10:00:00Z'),
  })
  assert.notEqual(r.json.reason, 'visitor_no_resuelto')
  const [, evento] = guardado.find(([t]) => t === 'canonical_events')
  assert.equal(evento.visitor_id, 'analytics_visitors-1')
  assert.equal(evento.session_id, 'analytics_sessions-1')
})

test('un contrato solo ofrece los tramos vigentes', () => {
  const regla = (percent, active_from, active_to) => ({
    participant_type: 'closer',
    is_active: true,
    user_id: null,
    min_cash: 0,
    max_cash: null,
    label: null,
    percent,
    active_from,
    active_to,
  })
  const t = buildDefaultTerms({ id: 'u', base_salary: null }, 'closer', 'Closer', [
    regla(5, '2020-01-01', '2021-01-01'),
    regla(10, '2020-01-01', null),
    regla(20, '2999-01-01', null),
  ])
  assert.deepEqual(
    t.commissions.map((c) => c.percent),
    [10]
  )
})
