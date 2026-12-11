// Presupuesto de CPU activa de Vercel Hobby (4 h/mes por equipo): el reproductor VSL es público y
// cada espectador multiplica invocaciones. Estos topes impiden volver a latidos de 3/15 s y a sondeos de 10/30 s.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const player = readFileSync('components/vsl/VslPlayer.tsx', 'utf8')
const live = readFileSync('app/api/vsl/live/[slug]/route.ts', 'utf8')
const loader = readFileSync('app/embed/loader.js/route.ts', 'utf8')
const tracker = readFileSync('app/tracker.js/route.ts', 'utf8')

const constante = (src, nombre) => {
  const m = src.match(new RegExp(`const ${nombre} = ([\\d_]+)`))
  assert.ok(m, `no se encuentra ${nombre}`)
  return Number(m[1].replaceAll('_', ''))
}

test('el latido periódico del player no baja de 30 s', () => {
  assert.ok(constante(player, 'BEAT_MS') >= 30_000)
})

test('el sondeo de «viendo ahora» no baja de 60 s y se pausa con la pestaña oculta', () => {
  assert.ok(constante(player, 'LIVE_POLL_MS') >= 60_000)
  assert.match(player, /setInterval\(pull, LIVE_POLL_MS\)/)
  assert.match(player, /visibilityState === 'hidden'\) return/)
})

test('la ventana «viendo ahora» del servidor cubre al menos 2 latidos del player', () => {
  const beatS = constante(player, 'BEAT_MS') / 1000
  const ventanas = [...live.matchAll(/interval '(\d+) seconds'/g)].map((m) => Number(m[1]))
  assert.ok(ventanas.length >= 1)
  for (const v of ventanas) assert.ok(v >= beatS * 2, `ventana ${v}s < 2 latidos (${beatS}s)`)
})

test('el contador público se cachea en CDN solo en éxito; el error sigue en no-store', () => {
  assert.match(live, /s-maxage=\d+/)
  assert.match(live, /status: 503, headers: \{ 'Cache-Control': 'no-store' \}/)
})

test('los scripts públicos se cachean en el edge: una Function por visita es CPU tirada', () => {
  // Sin `s-maxage` Vercel no cachea la respuesta y cada carga de una landing/embed ejecuta una
  // Function. Los dos scripts son idénticos para todos: no dependen de la petición ni de la sesión.
  for (const [nombre, src] of [
    ['embed/loader.js', loader],
    ['tracker.js', tracker],
  ]) {
    assert.match(src, /s-maxage=\d+/, `${nombre}: sin s-maxage el CDN no lo cachea`)
    assert.match(src, /stale-while-revalidate=\d+/, `${nombre}: sin revalidación en segundo plano`)
    assert.match(src, /export async function GET\((\)|_req: NextRequest\))/, `${nombre}: el GET no usa la petición`)
  }
})
