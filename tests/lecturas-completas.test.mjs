import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

import { leerHasta, leerTodas } from '../lib/supabase/paginate.ts'

const TOPE = 1000
const servidor = (total) => () => ({
  range: async (desde, hasta) => ({
    data: Array.from({ length: Math.max(0, Math.min(total, hasta + 1, desde + TOPE) - desde) }, (_, i) => desde + i),
    error: null,
  }),
})

test('leerTodas junta todas las páginas aunque el servidor corte en 1.000', async () => {
  for (const total of [0, 1, 999, 1000, 1001, 2500]) {
    const { data, error } = await leerTodas(servidor(total))
    assert.equal(error, null)
    assert.equal(new Set(data).size, total)
  }
})

test('leerTodas no devuelve datos a medias: fallo en una página o demasiadas páginas es error', async () => {
  let n = 0
  const falla = () => ({
    range: async () =>
      ++n === 2
        ? { data: null, error: { message: 'x' } }
        : { data: Array.from({ length: TOPE }, (_, i) => i), error: null },
  })
  assert.deepEqual(await leerTodas(falla), { data: null, error: { message: 'x' } })
  const infinita = await leerTodas(servidor(10_000_000))
  assert.equal(infinita.data, null)
  assert.ok(infinita.error)
})

test('leerHasta da las N primeras y avisa solo si había más', async () => {
  for (const [total, max, n, truncado] of [
    [0, 2000, 0, false],
    [2000, 2000, 2000, false],
    [2001, 2000, 2000, true],
    [900, 500, 500, true],
    [5200, 5000, 5000, true],
  ]) {
    const r = await leerHasta(servidor(total), max)
    assert.deepEqual([new Set(r.data).size, r.truncado, r.error], [n, truncado, null])
  }
  const r = await leerHasta(() => ({ range: async () => ({ data: null, error: { message: 'x', code: '42P01' } }) }), 10)
  assert.equal(r.error.code, '42P01')
})

const ficheros = ['app', 'components', 'lib'].flatMap((d) =>
  readdirSync(new URL(`../${d}`, import.meta.url), { recursive: true })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => `${d}/${f}`)
)
const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '')

test('nadie pide «todo» con un rango gigante: el servidor corta en 1.000 y no avisa', () => {
  const malos = ficheros.filter((f) => /\.range\(0,\s*(\d{2}_?\d{3,}|[A-Z_]*CAP)\)/.test(leer(f)))
  assert.deepEqual(malos, [])
})

test('ningún `.limit()` pasa de 1.000: devolvería 1.000 y su aviso de «parcial» no saltaría nunca', () => {
  const malos = []
  for (const f of ficheros) {
    const s = leer(f)
    for (const [, v] of s.matchAll(/\.limit\(([\w]+)\)/g)) {
      const n = /^\d/.test(v) ? v : s.match(new RegExp(`const ${v} = ([\\d_]+)`))?.[1]
      if (n && Number(n.replaceAll('_', '')) > 1000) malos.push(`${f}: ${v}`)
    }
  }
  assert.deepEqual(malos, [])
})

test('toda lectura con leerTodas ordena por una columna única', () => {
  let vistas = 0
  for (const f of ficheros) {
    if (f === 'lib/supabase/paginate.ts') continue
    const s = leer(f)
    for (const m of s.matchAll(/leerTodas\(\(\) =>/g)) {
      vistas++
      let prof = 0
      let fin = m.index + 'leerTodas'.length
      do {
        if (s[fin] === '(') prof++
        if (s[fin] === ')') prof--
        fin++
      } while (prof > 0 && fin < s.length)
      assert.match(s.slice(m.index, fin), /\.order\('(id|payment_id|stripe_customer_id)'\)\s*\}?\s*\)$/, f)
    }
  }
  assert.ok(vistas > 60, `solo ${vistas}`)
})
