import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const sql = readFileSync(
  new URL('../supabase/migrations/20261228180000_cuotas_solo_de_ventas_visibles.sql', import.meta.url),
  'utf8'
).replace(/--.*$/gm, '')

test('las cuotas heredan la visibilidad de su venta y nadie conserva la lectura de toda la subcuenta', () => {
  // Las políticas permisivas se SUMAN: si la antigua siguiera viva, la nueva no recortaría nada.
  assert.match(sql, /DROP POLICY IF EXISTS installments_select_team/)
  const politicas = sql.match(/CREATE POLICY[^;]+;/g) ?? []
  assert.equal(politicas.length, 1)
  assert.match(politicas[0], /FOR SELECT TO authenticated\s+USING \(sale_id IN \(SELECT s\.id FROM public\.sales s\)\)/)
})

test('no toca otras tablas ni el aislamiento entre subcuentas', () => {
  assert.doesNotMatch(sql, /payment_plans|tenant_isolation|DISABLE ROW LEVEL SECURITY|\bUPDATE\b|\bDELETE\b/i)
})
