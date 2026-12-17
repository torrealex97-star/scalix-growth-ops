import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { extraerCodigoRef } from '../lib/collaborators/ref-signal.ts'
import { isPaidSource } from '../lib/ads/funnel.ts'
import { funnelBySource } from '../lib/analytics.ts'
import { esOrigenDeRegistro, etiquetaDeCanal, SIN_CANAL } from '../lib/contacts/canal-alias.ts'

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
  assert.equal(get(SIN_CANAL)?.leads, 1, 'una importación sin toque no es un canal')
  assert.equal(get('Colaboradora: Noelia')?.leads, 1, 'la colaboradora manda sobre el canal crudo')
  assert.equal(get('typeform'), undefined, '«typeform» es origen de registro, no un canal')
})

// Lista medida el 10-dic-2026 sobre `contact_attributions` primarias de Women Digital Closer. Son
// valores de CREACIÓN de la fila (alta, importación, formulario, prueba): si vuelven a contar como
// canal, los leads salen como «CRM UI», «admin_override» o «test» en las barras de Atribución.
test('los orígenes de registro medidos en producción no cuentan como canal', () => {
  const registro = [
    'ghl',
    'ghl_import',
    'typeform',
    'calendly',
    'manual',
    'admin_override',
    'CRM UI',
    'crm_ui',
    'test',
    'leadgen-vibe-ai-builder.leadconnectorhq.com',
  ]
  for (const v of registro) assert.equal(esOrigenDeRegistro(v), true, `«${v}» es origen de registro`)

  // Los que sí son tráfico real, medido en la misma tabla, siguen siendo canal.
  const trafico = [
    'direct',
    'Direct traffic',
    'Referral',
    'Organic Search',
    'Social media',
    'meta_ads',
    'tiktok',
    'linktr.ee',
  ]
  for (const v of trafico) assert.equal(esOrigenDeRegistro(v), false, `«${v}» es tráfico, no origen de registro`)
  assert.equal(esOrigenDeRegistro('120252786405750750'), false, 'el ID de campaña de Meta es tráfico de pago')
})

// Los valores que GHL deja en inglés («Direct traffic», «Organic Search», «Referral», «Social media»)
// son tráfico real: se traducen para que sumen en una sola barra, no se descartan.
test('los valores en inglés medidos se pintan en español y en una sola barra', () => {
  assert.equal(etiquetaDeCanal('direct'), 'Directo')
  assert.equal(etiquetaDeCanal('Direct traffic'), 'Directo')
  assert.equal(etiquetaDeCanal('Referral'), 'Referido')
  assert.equal(etiquetaDeCanal('Organic Search'), 'Búsqueda orgánica')
  assert.equal(etiquetaDeCanal('Social media'), 'Social')
  assert.equal(etiquetaDeCanal('meta_ads'), 'Meta Ads')
  assert.equal(etiquetaDeCanal('IG'), 'instagram')
  assert.equal(etiquetaDeCanal(null), '')
})

test('en el embudo, un alta desde el CRM o una prueba no son canal y la búsqueda orgánica sí', () => {
  const filas = funnelBySource(
    ['crm', 'prueba', 'organico'],
    [
      { contact_id: 'crm', source: 'CRM UI', utm_source: null, is_primary: true },
      { contact_id: 'prueba', source: 'test', utm_source: null, is_primary: true },
      { contact_id: 'organico', source: 'Organic Search', utm_source: null, is_primary: true },
    ],
    [],
    [],
    'primer'
  )
  const get = (s) => filas.find((r) => r.source === s)
  assert.equal(get(SIN_CANAL)?.leads, 2, 'CRM UI y test no son canales: quedan en el hueco declarado')
  assert.equal(get('Búsqueda orgánica')?.leads, 1, 'la búsqueda orgánica es canal real')
  assert.equal(get('CRM UI'), undefined)
  assert.equal(get('test'), undefined)
})

// El filtro de «calidad de contactos» leía `contact_attributions.source` crudo: ofrecía «typeform»,
// «ghl_import» y «calendly» como si fueran canales. Ahora usa `canalDe`, la misma regla que las barras.
test('el filtro de calidad de contactos usa el canal y no el origen de registro', () => {
  const p = pagina()
  assert.match(
    p,
    /contact_attributions\(source, utm_source, is_primary\)/,
    'falta leer utm_source: sin él no hay canal'
  )
  assert.match(p, /canal: primary \? canalDe\(primary\) \|\| SIN_CANAL : SIN_CANAL/, 'el canal debe salir de canalDe')
  assert.match(p, /qualRows\.map\(\(r\) => r\.canal\)/, 'las opciones del filtro deben ser canales')
  assert.doesNotMatch(p, /r\.source \|\| SIN_CANAL/, 'nada de origen de registro crudo en el filtro ni en la tabla')
})

// La tabla first-vs-last por contacto pintaba `first_utm_source`/`last_utm_source` en crudo: «IG»,
// «120252786405750750» y vacíos con «—», mientras las barras ya hablaban de canales. Estas columnas
// usan `canalDe`, igual que las barras y el filtro de calidad, y el hueco se pinta con `SIN_CANAL`.
test('la tabla first-vs-last por contacto pinta el canal de cada toque y no el utm crudo', () => {
  const p = pagina()
  assert.match(
    p,
    /first_canal: canalDe\(\{ source: r\.source, utm_source: r\.first_utm_source \?\? r\.utm_source \}\) \|\| SIN_CANAL/,
    'la columna del primer toque debe salir de canalDe'
  )
  assert.match(
    p,
    /last_canal: canalDe\(\{ source: r\.source, utm_source: r\.last_utm_source \?\? r\.utm_source \}\) \|\| SIN_CANAL/,
    'la columna del último toque debe salir de canalDe'
  )
  assert.match(p, /\{r\.first_canal\}/, 'la celda del primer toque no pinta el canal')
  assert.match(p, /\{r\.last_canal\}/, 'la celda del último toque no pinta el canal')
  assert.doesNotMatch(p, /\{r\.first_utm_source \|\| '—'\}/, 'vuelve el utm crudo en la columna del primer toque')
  assert.doesNotMatch(p, /\{r\.last_utm_source \|\| '—'\}/, 'vuelve el utm crudo en la columna del último toque')
})

// Dos nombres para lo mismo confunden: la tabla y los selectores decían «Fuente» cuando ya pintaban
// canales. Un solo nombre en toda la pantalla.
test('la pantalla llama «canal» a lo que pinta como canal, también en los selectores', () => {
  const p = pagina()
  assert.doesNotMatch(p, /<option value="all">Todas las fuentes<\/option>/, 'el selector sigue diciendo «fuentes»')
  assert.match(p, /<option value="all">Todos los canales<\/option>/)
})

// El hueco «sin canal» tuvo dos nombres a la vez: «Directo/Sin UTM» en las barras de la pantalla y
// «Directo / Sin atribuir» en el embudo y la cobertura. El lector no podía saber si eran dos cosas.
// Ahora hay UNA constante en `canal-alias` y ningún fichero de la cadena escribe el literal.
test('el hueco «sin canal» tiene una sola etiqueta en toda la pantalla de Atribución', () => {
  const p = pagina()
  assert.match(
    p,
    /import \{[^}]*SIN_CANAL[^}]*\} from '@\/lib\/contacts\/canal-alias'/,
    'la pantalla no lee la etiqueta compartida'
  )
  assert.doesNotMatch(p, /NO_UTM|SIN_ATRIBUCION/, 'vuelve un segundo nombre para el mismo hueco')
  assert.doesNotMatch(p, /'Directo\/Sin UTM'/, 'la pantalla vuelve a escribir el literal del hueco')

  // La constante es la etiqueta que devuelve el embudo: si alguien cambia una y no la otra, esto falla.
  const filas = funnelBySource(
    ['sin-canal'],
    [{ contact_id: 'sin-canal', source: 'ghl_import', utm_source: null, is_primary: true }],
    [],
    []
  )
  assert.equal(SIN_CANAL, 'Directo/Sin UTM')
  assert.equal(filas.length, 1)
  assert.equal(filas[0].source, SIN_CANAL, 'el embudo y la pantalla deben usar la MISMA etiqueta')

  // Ningún eslabón de la cadena repite el texto a mano.
  for (const f of ['lib/analytics.ts', 'lib/ads/funnel.ts', 'components/os/AttributionCoverage.tsx']) {
    const src = readFileSync(f, 'utf8')
    assert.doesNotMatch(src, /'Directo\/Sin UTM'|'Directo \/ Sin atribuir'/, `${f} repite el literal del hueco`)
    assert.match(src, /SIN_CANAL/, `${f} debe usar la etiqueta compartida`)
  }
  assert.doesNotMatch(p, />Fuente<\/th>/, 'la tabla de calidad sigue titulando la columna «Fuente»')
  assert.match(p, />Canal<\/th>/)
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
  // Las agendas también van al contacto canónico: si no, la cita de una persona fusionada cae en
  // el hueco «sin canal» aunque su ficha sí tenga canal.
  assert.match(
    p,
    /contact_id: aliases\.get\(a\.contact_id\) \?\? a\.contact_id/,
    'las agendas del embudo no se aliasan'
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
  assert.match(p, /import \{ esOrigenDeRegistro, etiquetaDeCanal, SIN_CANAL \} from '@\/lib\/contacts\/canal-alias'/)
})
