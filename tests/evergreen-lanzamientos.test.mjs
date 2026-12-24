import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { pasoFlojo, tramoTrafico } from '../lib/funnels/paso-flojo.ts'
import { mayoresCaidas } from '../lib/vsl/caidas.ts'
import { construirEmbudo } from '../lib/launch/informe.ts'
import { agregarPanel } from '../lib/launch/panel.ts'
import { diasHasta, tonoBuenos, tonoNota } from '../components/lanzamiento/tipos.ts'

const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

const etapa = (id, value, status = 'ok', counts = 'eventos') => ({
  stage: { id, label: id, counts, source: 'meta' },
  count: { value, status, source: 'meta', lastSync: null },
})
const cohorte = (x) => ({ leads: 300, conAgenda: 100, conAsistencia: 60, conVenta: 20, enMaduracion: false, ...x })

test('paso flojo: señala la página que no carga, no la caída de impresión a clic', () => {
  const { flojo } = pasoFlojo(
    [etapa('impresiones', 100000), etapa('clics', 1000), etapa('visitas', 700)],
    cohorte({ conVenta: 20 })
  )
  assert.equal(flojo.paso, 'visitas')
  assert.equal(Math.round(flojo.tasa), 70)
  assert.equal(flojo.perdidos, 300)
})

test('paso flojo: entre dos, el que está más lejos de su mínimo', () => {
  const etapas = [etapa('clics', 1000), etapa('visitas', 780)]
  assert.equal(pasoFlojo(etapas, cohorte({ conVenta: 3 })).flojo.paso, 'ventas')
})

test('paso flojo: sin muestra, sin fuente o con leads recientes no se acusa a nadie', () => {
  assert.deepEqual(pasoFlojo([etapa('clics', 40), etapa('visitas', 5)], null), { flojo: null, juzgados: 0 })
  assert.equal(pasoFlojo([etapa('clics', 1000), etapa('visitas', null, 'error_fuente')], null).flojo, null)
  assert.equal(pasoFlojo([], cohorte({ conVenta: 1, enMaduracion: true })).flojo, null)
  assert.equal(pasoFlojo([], cohorte({ conVenta: 0, conAsistencia: 8 })).flojo, null)
})

test('el tráfico separa lo que se pudo leer de los huecos, y deja fuera a las personas', () => {
  const t = tramoTrafico([
    etapa('clics', 10),
    etapa('visitas', null, 'no_configurada'),
    etapa('leads', 3, 'ok', 'personas'),
  ])
  assert.deepEqual(
    t.legibles.map((s) => s.stage.id),
    ['clics']
  )
  assert.deepEqual(
    t.huecos.map((s) => s.stage.id),
    ['visitas']
  )
})

test('caídas del vídeo: encuentra el tramo donde se va la gente y no repite el mismo', () => {
  const curva = Array.from({ length: 201 }, (_, s) => ({
    sec: s,
    pct: s < 100 ? 90 : s < 104 ? 90 - (s - 99) * 5 : 65,
  }))
  const c = mayoresCaidas(curva)
  assert.equal(c.length, 1, 'una sola caída no se cuenta dos veces')
  assert.equal(c[0].perdidos, 25)
  assert.ok(c[0].desde <= 100 && c[0].sec >= 103)
  assert.deepEqual(mayoresCaidas(Array.from({ length: 50 }, (_, sec) => ({ sec, pct: 80 }))), [])
  assert.deepEqual(mayoresCaidas([]), [])
})

test('informe: «invitados» no da un porcentaje por encima de 100', () => {
  const e = construirEmbudo({
    registrados: 684,
    confirmados: 351,
    invitados: 420,
    agendados: 96,
    asistieron: 61,
    ventas: 17,
  })
  assert.ok(e.every((p) => p.pctSobreAnterior === null || p.pctSobreAnterior <= 100))
  assert.match(leer('app/[tenant]/lanzamiento/informe/page.tsx'), /p\.id !== 'invitados'/)
})

test('panel del lanzamiento: los últimos apuntados traen sus respuestas para abrir la ficha sin otra petición', () => {
  const fila = {
    id: '1',
    created_at: '2026-12-01T10:00:00Z',
    confirmed_at: null,
    utm: null,
    contact_id: 'c1',
    contacts: {
      full_name: 'Persona',
      email: null,
      phone: null,
      qualification: { respuestas: [{ q: '¿Qué te frena?', a: 'El tiempo' }] },
    },
  }
  const r = agregarPanel([fila], { total: 1, confirmados: 0, truncado: false, conversiones: null })
  assert.deepEqual(r.recientes[0].respuestas, [{ q: '¿Qué te frena?', a: 'El tiempo' }])
})

test('lanzamiento: días que faltan por calendario y colores comparados con la media', () => {
  assert.equal(diasHasta('2027-01-07', new Date(2026, 11, 24, 23, 50)), 14)
  assert.equal(diasHasta('2026-12-24', new Date(2026, 11, 24, 0, 5)), 0)
  assert.equal(diasHasta('2026-12-20', new Date(2026, 11, 24)), -4)
  assert.deepEqual([9, 6, 3].map(tonoNota), ['verde', 'ambar', 'rojo'])
  const ads = [60, 30, 5].map((pctBuenos) => ({ pctBuenos, conEncuesta: 100, muestraCorta: false }))
  assert.deepEqual(
    ads.map((a) => tonoBuenos(a, ads)),
    ['verde', 'ambar', 'rojo']
  )
  assert.equal(tonoBuenos({ ...ads[2], muestraCorta: true }, ads), 'gris', 'con pocas encuestas no se acusa')
})

test('las rutas devuelven lo que la pantalla enseña y no cuentan vídeos borrados', () => {
  assert.match(leer('app/api/[tenant]/evergreen/funnels/route.ts'), /cohorte,\s+conciliacionVisitas,/)
  assert.match(leer('app/api/[tenant]/evergreen/vsl/ab-comparativa/route.ts'), /v\.deleted_at IS NULL/)
  assert.match(leer('components/vsl/VslDashboard.tsx'), /No se pudo borrar el vídeo/)
})
