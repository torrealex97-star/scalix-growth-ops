import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8')
const trend = read('../../components/os/TrendChart.tsx')
const css = read('../../app/globals.css')

test('la paleta categórica está en tokens y NO se cicla', () => {
  // Los seis tonos pasan los seis checks del validador (banda de luminosidad, croma, separación para
  // daltonismo, suelo de visión normal y contraste) en claro Y en oscuro. Medidos, no elegidos a ojo.
  for (let i = 1; i <= 6; i++) assert.match(css, new RegExp(`--serie-${i}:`), `falta el token --serie-${i}`)
  // Definidos también para modo oscuro: no es un volteo automático.
  const oscuro = css.slice(css.lastIndexOf('.dark {'))
  assert.match(oscuro, /--serie-1:/)
})

test('la tendencia usa UN eje y no interpola los huecos', () => {
  // Un doble eje deja que la forma de las curvas la decida la escala elegida, y con ella la
  // conclusión: dos métricas de escala distinta van en dos gráficas.
  assert.equal((trend.match(/<EjeY/g) ?? []).length, 1, 'nunca dos ejes Y')
  // HUECO ≠ CERO: un día sin dato parte la línea en vez de fingir una caída a 0.
  assert.match(trend, /connectNulls=\{false\}/)
  // Una sola serie: sin leyenda y sin un número sobre cada punto.
  assert.match(trend, /puntos = false/)
  assert.match(trend, /dot=\{puntos \? \{[^}]*\} : false\}/)
  assert.ok(!/<Legend/.test(trend), 'una sola serie no lleva leyenda')
})

test('la variación se compara contra el periodo anterior y no inventa porcentajes', () => {
  // De 0 a 5 no es "+500 %": es que antes no había base con la que comparar.
  assert.match(trend, /anterior != null && anterior !== 0/)
  assert.match(trend, /sin periodo anterior con el que comparar/)
  // Con muy pocos puntos no se parte la serie para inventar un periodo previo.
  assert.doesNotMatch(trend, /conDato\.slice\(/)
  assert.match(trend, /summarizeTrend\(data, aggregate, previousTotal\)/)
})

test('la tendencia usa el color de marca de la subcuenta', () => {
  assert.match(trend, /COLOR\.marca/)
  assert.match(read('../../components/os/grafica.tsx'), /marca: 'hsl\(var\(--brand-500\)\)'/)
  assert.doesNotMatch(trend, /--primary\)/, 'el neutro deja la línea en blanco')
  assert.ok(!/#[0-9a-fA-F]{6}/.test(trend), 'sin colores hardcodeados')
})

test('están en Gastos, con el reparto y el histórico del periodo activo', () => {
  const page = read('../../app/[tenant]/finanzas/gastos-facturas/gastos/page.tsx')
  assert.match(page, /<TrendChart/)
  // El reparto va en barras de un solo color, de más a menos: siete tonos distintos no decían más.
  assert.match(page, /gastoPorCategoria\.map\(\(c\) => \(\s*<BarraFila/)
  // Derivan del MISMO conjunto filtrado por el periodo que el resto de la pantalla.
  assert.match(page, /const gastoPorCategoria = useMemo\(\(\) => \{[\s\S]{0,400}monthItems/)
  assert.match(page, /const serieDiaria = useMemo\(\(\) => \{[\s\S]{0,400}monthItems/)
  // Un día sin gasto va a null, no a 0.
  assert.match(page, /value: porDia\.get\(date\) \?\? null/)
})
