import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const leer = (r) => readFileSync(r, 'utf8')

test('el panel por persona añade a las personas comisionables sin comisiones, a cero y sin tocar a las demás', () => {
  const fuente = leer('lib/commissions/dashboard.ts')
  const cuerpo = fuente.slice(fuente.indexOf('export function completarConPersonasSinComisiones'))
  assert.match(cuerpo, /yaEstan\.has\(p\.userId\)/)
  assert.match(cuerpo, /\.\.\.team, \.\.\.sinFilas/)
  for (const campo of ['booked', 'collected', 'generated', 'outstanding', 'paid']) {
    assert.match(cuerpo, new RegExp(`${campo}: 0`))
  }
})

test('la pantalla de comisiones solo las pasa a administración y respeta los filtros', () => {
  const pagina = leer('app/[tenant]/comisiones/page.tsx')
  const bloque = pagina.slice(pagina.indexOf('const personasSinFilas'), pagina.indexOf('const selectedMember'))
  assert.match(bloque, /if \(!canApprove\) return \[\]/)
  assert.match(bloque, /filterMember !== 'all' && m\.id !== filterMember/)
  assert.match(bloque, /filterType !== 'all' && filterType !== roleKey/)
  assert.match(bloque, /is_active\?: boolean \| null \}\)\.is_active === false/)
  assert.match(pagina, /personasSinFilas=\{personasSinFilas\}/)
  const panel = leer('components/commissions/CommissionControlCenter.tsx')
  assert.match(panel, /restricted \? \[\] : personasSinFilas/)
})
