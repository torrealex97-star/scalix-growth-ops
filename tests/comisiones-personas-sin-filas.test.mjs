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
  assert.match(bloque, /m\.is_active === false/)
  assert.match(pagina, /personasSinFilas=\{personasSinFilas\}/)
  const panel = leer('components/commissions/CommissionControlCenter.tsx')
  assert.match(panel, /restricted \? \[\] : personasSinFilas/)
})

test('el panel enseña el enlace personal de cada persona, o dice qué falta (código o destino)', () => {
  const pagina = leer('app/[tenant]/comisiones/page.tsx')
  // Un único cálculo de destinos para perfil y panel; la plantilla del rol va antes que las campañas.
  assert.match(pagina, /const enlacesDe = \(/)
  assert.ok(pagina.indexOf('template:${template.id}') < pagina.indexOf('campaign:${campaign.id}'))
  assert.match(pagina, /const selectedMemberLinks = enlacesDe\(linkOwnerRole, linkOwnerCode\)/)
  assert.match(pagina, /motivo: code \? 'sin_destino' : 'sin_codigo'/)
  assert.match(pagina, /enlaces=\{enlacesPorPersona\}/)
  const panel = leer('components/commissions/CommissionControlCenter.tsx')
  assert.match(panel, /Copiar enlace/)
  assert.match(panel, /Sin código de atribución/)
  assert.match(panel, /Sin destino de enlace para este rol/)
  assert.match(panel, /!restricted && enlaces\[person\.userId\]/)
})

// Lo que se paga en diciembre se generó en noviembre: con el filtro «Este mes» puesto, la cifra salía a cero.
test('lo que hay que pagar este mes no depende del filtro de fechas', () => {
  assert.match(leer('app/[tenant]/comisiones/page.tsx'), /filasSinFecha=\{scopedCommissions\}/)
  const panel = leer('components/commissions/CommissionControlCenter.tsx')
  assert.match(panel, /commissionSettlementSummary\(filasSinFecha\)/)
  assert.match(panel, /filasSinFecha\.filter\(\(r\) => String\(r\.liquidation_month/)
})
