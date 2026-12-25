import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), 'utf8')

// MONEY.md D11: el % se pacta con cada persona y el que manda es el de su ficha.
test('Usuarios enseña y guarda el % de la ficha, que es el que usa el motor', () => {
  const src = leer('app/[tenant]/settings/users/page.tsx')
  assert.match(src, /u\.ficha\?\.porcentaje \?\? u\.default_affiliate_commission_percent/)
  assert.match(src, /id: editingUser\.ficha\.id, defaultCommissionPercent: nuevoPorcentaje/)
})

test('no hay una comisión general para colaboradoras', () => {
  assert.doesNotMatch(leer('app/[tenant]/settings/afiliados/page.tsx'), /default_commission_percent/)
  assert.doesNotMatch(leer('app/api/[tenant]/evergreen/afiliados/registro/route.ts'), /commissionPct/)
})
