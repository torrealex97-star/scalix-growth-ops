import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { aperturasConDatos, guionDeGancho, lineasDeHooks, soloGancho } from '../lib/content/hooks.ts'
import { buildDefaultTerms } from '../lib/contracts/terms.ts'
import { businessToday } from '../lib/dates/business.ts'

const leer = (r) => readFileSync(new URL(`../${r}`, import.meta.url), 'utf8')

test('los hooks pegados de cualquier sitio quedan en una línea limpia y sin repetir', () => {
  assert.deepEqual(
    lineasDeHooks(
      '1. Deja de bajar el precio\n- «Nadie te lo dice»\n\n• deja de bajar el precio\n3 errores que cometes'
    ),
    ['Deja de bajar el precio', 'Nadie te lo dice', '3 errores que cometes']
  )
})

test('la inspiración sale de datos y dice si la frase se dijo o es del texto publicado', () => {
  const r = (id, views, caption, transcript = null) => ({ id, views, caption, transcript, ai_analysis: null })
  const x = aperturasConDatos([
    r('a', 100, 'Esto lo cambia todo hoy. Más texto'),
    r('b', 900, 'Otro texto cualquiera aquí', '¿Por qué nadie te compra? Mira.'),
    r('c', 0, 'Este no tiene visualizaciones aún'),
    r('d', 50, 'Corto'),
  ])
  assert.deepEqual(
    x.map((i) => [i.id, i.dicho]),
    [
      ['b', true],
      ['a', false],
    ]
  )
})

test('la IA solo se ofrece cuando la pieza no tiene más que el gancho', () => {
  assert.equal(soloGancho(guionDeGancho(' Deja de bajar el precio ')), 'Deja de bajar el precio')
  assert.equal(soloGancho('HOOK: Uno\n\nYa hay guion'), null)
  assert.equal(soloGancho('Mi guion a mano'), null)
  assert.equal(soloGancho(null), null)
})

test('el guionista no lleva escrito ningún negocio: sirve para cualquier oferta', () => {
  const ia = leer('lib/ai/claude.ts')
  assert.doesNotMatch(ia, /agencia de ia|automatizaci[oó]n para empresas/i)
  for (const r of ['app/api/[tenant]/evergreen/instagram/script/route.ts', 'lib/reels/generate.ts'])
    assert.match(leer(r), /contextoParaIA/)
})

test('pedir hooks exige rol de contenido y lee solo de la subcuenta', () => {
  const s = leer('app/api/[tenant]/evergreen/instagram/hooks/route.ts')
  assert.match(s, /requireTenant\(tenant\)/)
  assert.match(s, /ROLES\.includes\(t\.role\)[\s\S]{0,80}403/)
  assert.match(s, /\.eq\('tenant_id', t\.tenantId\)/)
})

test('un tramo sigue contando su último día entero', () => {
  const regla = {
    participant_type: 'closer',
    is_active: true,
    user_id: null,
    percent: 10,
    min_cash: 0,
    max_cash: null,
    label: null,
  }
  const con = (active_to) =>
    buildDefaultTerms({ id: 'u' }, 'closer', 'Closer', [{ ...regla, active_from: '2020-01-01', active_to }]).commissions
      .length
  assert.equal(con(businessToday()), 1)
  assert.equal(con('2020-12-31'), 0)
})
