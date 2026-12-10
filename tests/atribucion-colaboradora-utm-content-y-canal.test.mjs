import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { extraerCodigoRef } from '../lib/collaborators/ref-signal.ts'
import { isPaidSource } from '../lib/ads/funnel.ts'
import { funnelBySource } from '../lib/analytics.ts'

// Los enlaces de colaboradora se escriben `?utm_content=CODIGO&ref=CODIGO`
// (lib/tracking/enlaces.ts). El `ref` se pierde al pasar por el formulario y la reserva solo trae
// el código en el toque: si nadie lo lee de ahí, el contacto queda sin `collaborator_id` y las
// pantallas lo pintan por su canal crudo («tiktok», «Orgánico») en vez de por su colaboradora.
test('el código del colaborador se lee de utm_content, también dentro de tracking', () => {
  assert.equal(extraerCodigoRef({ utm_content: 'nu8bprex' }), 'NU8BPREX')
  assert.equal(extraerCodigoRef({ customFields: [{ name: 'utm_content', value: 'AB12CD34' }] }), 'AB12CD34')
  assert.equal(
    extraerCodigoRef({ tracking: { utm_source: 'tiktok', utm_medium: 'bio', utm_content: 'NU8BPREX' } }),
    'NU8BPREX'
  )
})

test('un nombre de anuncio o un texto de UTM no se toma por un código de colaborador', () => {
  assert.equal(extraerCodigoRef({ utm_content: 'AD NL ALTO | VSL | CLOSER' }), null)
  assert.equal(extraerCodigoRef({ utm_content: 'link_in_bio' }), null)
  assert.equal(extraerCodigoRef({ tracking: { utm_content: 'vsl' } }), null)
  assert.equal(extraerCodigoRef({ utm_content: '' }), null)
})

// Los enlaces de Meta de esta cuenta llevan el ID de campaña en utm_source
// (utm_source=120252786405750750&utm_medium=paid). Sin reconocerlo, todo el tráfico pagado quedaba
// fuera de «Solo tráfico pago» y de las agendas del funnel diario.
test('el ID numérico de campaña de Meta cuenta como tráfico de pago', () => {
  assert.equal(isPaidSource('120252786405750750'), true)
  assert.equal(isPaidSource('typeform', '120252786405750750'), true)
  assert.equal(isPaidSource('Tk', 'tiktok'), false)
  assert.equal(isPaidSource('direct', 'none'), false)
  assert.equal(isPaidSource(null, undefined), false)
})

test('un origen de registro no es un canal: manda el toque, y la colaboradora manda sobre el canal', () => {
  const filas = funnelBySource(
    ['paid', 'bio', 'importado', 'colab'],
    [
      { contact_id: 'paid', source: 'typeform', utm_source: '120252786405750750', is_primary: true },
      { contact_id: 'bio', source: 'typeform', utm_source: 'IG', is_primary: true },
      { contact_id: 'importado', source: 'ghl_import', utm_source: null, is_primary: true },
      { contact_id: 'colab', source: 'tiktok', utm_source: 'tiktok', is_primary: true, collaborator_id: 'c1' },
    ],
    [],
    [],
    'primer',
    { nombresColaboradora: new Map([['c1', 'Noelia']]) }
  )
  const get = (s) => filas.find((r) => r.source === s)
  assert.equal(get('Meta Ads')?.leads, 1, 'lead de Meta con ID de campaña')
  assert.equal(get('instagram')?.leads, 1, 'lead de bio: alias unificado')
  assert.equal(get('Directo / Sin atribuir')?.leads, 1, 'una importación sin toque no es un canal')
  assert.equal(get('Colaboradora: Noelia')?.leads, 1, 'la colaboradora manda sobre el canal crudo')
  assert.equal(get('typeform'), undefined, '«typeform» es origen de registro, no un canal')
})

// ── Regresión de la PANTALLA ─────────────────────────────────────────────────────────────────────────
// La pantalla calculaba todas las entradas del embudo y no las guardaba: `setFunnelInputs` solo se
// llamaba con `null` en la rama de error, así que la tabla «Actividad por fuente / anuncio», sus KPIs
// y la cobertura de atribución salían vacíos o a cero aunque los datos estuvieran cargados. Este test
// falla si la pantalla vuelve a quedarse sin alimentar el embudo.
const PAGINA = 'app/[tenant]/marketing/adquisicion/atribucion/page.tsx'
const pagina = () => readFileSync(PAGINA, 'utf8')

test('la pantalla de Atribución alimenta el embudo con los datos que ya carga', () => {
  const p = pagina()
  assert.match(
    p,
    /setFunnelInputs\(\[leadIds, contactAttributionsRes, periodSalesRows, apptList\]\)/,
    'falta la llamada que guarda las entradas del embudo (leads, atribuciones, ventas y agendas)'
  )
  assert.match(
    p,
    /const \[contactIds, attributions, sales, appointments\] = funnelInputs/,
    'las filas del embudo deben salir de esas entradas, no de una constante'
  )
})

// Y este otro falla si las barras vuelven a pintar el origen de REGISTRO (typeform, calendly, ghl…)
// en vez del canal del toque, que es lo que enmascaraba las UTMs de Meta y de las colaboradoras.
test('las barras de Atribución usan el canal del toque y no el origen de registro', () => {
  const p = pagina()
  assert.doesNotMatch(
    p,
    /r\.source \|\| r\.first_utm_source/,
    'la fuente vuelve a salir del origen de registro en vez del canal'
  )
  assert.doesNotMatch(
    p,
    /a\.source \|\| a\.utm_source/,
    'las agendas y su filtro vuelven a salir del origen de registro en vez del canal'
  )
  assert.match(p, /canalDe\(\{ source: r\.source, utm_source: r\.first_utm_source \}\)/)
  assert.ok((p.match(/canalDe\(a\)/g) ?? []).length >= 3, 'el canal debe usarse en el filtro y en sus dos barras')
  assert.match(p, /esOrigenDeRegistro\(fuente\)/, 'el descarte del origen de registro vive en un solo sitio')
  assert.match(p, /import \{ esOrigenDeRegistro, etiquetaDeCanal \} from '@\/lib\/contacts\/canal-alias'/)
})
