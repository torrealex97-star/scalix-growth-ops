import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

// BRANDING: el color de acento cambia por subcuenta (`data-accent` reescribe --brand-* y --primary). Un
// `cyan-*` o un hex fijo no cambia con ella y deja un trozo de la pantalla con otra marca.
function ficheros(dir, salida = []) {
  for (const f of readdirSync(dir)) {
    const ruta = join(dir, f)
    if (statSync(ruta).isDirectory()) ficheros(ruta, salida)
    else if (ruta.endsWith('.tsx')) salida.push(ruta)
  }
  return salida
}

test('ninguna pantalla usa clases cyan-*: el acento sale de los tokens brand-*', () => {
  const infractores = [...ficheros('app'), ...ficheros('components')].filter((f) =>
    /\bcyan-\d+/.test(readFileSync(f, 'utf8'))
  )
  assert.deepEqual(infractores, [])
})

test('las gráficas de ventas y finanzas pintan con el token de marca, no con un hex fijo', () => {
  // Los colores salen de las piezas comunes: cada concepto lleva el mismo en la línea, la leyenda y el globo.
  const piezas = readFileSync('components/os/grafica.tsx', 'utf8')
  assert.match(piezas, /marca: 'hsl\(var\(--brand-500\)\)'/)
  assert.match(piezas, /cobrado: 'hsl\(var\(--serie-3\)\)'/)
  for (const f of [
    'components/os/grafica.tsx',
    'components/os/SalesChart.tsx',
    'components/dashboard/PanelDinero.tsx',
    'components/finanzas/FinanceCharts.tsx',
  ]) {
    const src = readFileSync(f, 'utf8')
    assert.ok(!/#[0-9a-f]{6}\b/i.test(src), `${f}: hex fijo`)
    if (f !== 'components/os/grafica.tsx') assert.match(src, /COLOR\b/)
  }
})

test('ninguna gráfica mezcla dos escalas ni monta sus propios ejes, globos o leyendas', () => {
  const con = [...ficheros('app'), ...ficheros('components')].filter(
    (f) => f.endsWith('.tsx') && readFileSync(f, 'utf8').includes("from 'recharts'")
  )
  assert.ok(con.length > 10)
  for (const f of con) {
    const src = readFileSync(f, 'utf8')
    assert.doesNotMatch(src, /yAxisId|orientation="right"/, `${f}: dos escalas en un gráfico`)
    if (f !== 'components/os/grafica.tsx')
      assert.doesNotMatch(src, /<(XAxis|YAxis|Tooltip|CartesianGrid|Legend)\b/, `${f}: usa las piezas comunes`)
  }
})

test('el tema oscuro es negro neutro: ni fondo ni tarjetas llevan tinte', () => {
  const css = readFileSync('app/globals.css', 'utf8')
  const oscuro = css.slice(css.indexOf('\n.dark {'))
  for (const t of ['background', 'card', 'popover', 'muted', 'border'])
    assert.match(oscuro, new RegExp(`--${t}: 0 0% `), `--${t} con tinte`)
})
