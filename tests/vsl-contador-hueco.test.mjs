import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// El contador de prueba social ("viendo ahora / ya lo vieron") es público y se lee cada 10 s.
// Antes, si la base de datos fallaba, la ruta respondía 200 con {watching:0, watched:0}: un hueco
// pintado como cero. Aquí se fija el contrato: error de lectura = 503 sin contadores y con código
// explícito, y el player NO convierte una respuesta no-ok en ceros ni repite el último número:
// muestra «no se pudo leer» con reintento.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')

test('el contador devuelve 503 con código (no ceros) cuando la lectura falla', () => {
  const src = leer('app/api/vsl/live/[slug]/route.ts')
  assert.match(src, /status: 503/, 'la ruta debe declarar el fallo de lectura')
  assert.match(src, /'Contador no disponible'/, 'sin mensaje no se distingue de un cero real')
  assert.match(src, /code: 'contador_no_disponible'/, 'el cliente necesita un código explícito')
  assert.doesNotMatch(
    src.slice(src.indexOf('catch (e)')),
    /\b(watching|watched)\s*:/,
    'la respuesta de error no puede llevar contadores: 0 sería un cero inventado'
  )
})

test('el player muestra «no se pudo leer» con reintento y no pinta ceros', () => {
  const src = leer('components/vsl/VslPlayer.tsx')
  assert.match(src, /r\.ok \? r\.json\(\) : null/, 'el player debe comprobar r.ok antes de leer el contador')
  assert.match(src, /setSpIlegible\(true\)/, 'un 503 debe marcar el contador como ilegible')
  assert.match(src, /setSpIlegible\(false\)/, 'una lectura buena debe limpiar la marca')
  assert.match(src, /No se pudo leer el contador/, 'el hueco se representa como desconocido, no como cero')
  assert.match(src, /setSpReintento\(\(n\) => n \+ 1\)/, 'el reintento vuelve a pedir el contador')
  assert.match(
    src,
    /\}, \[cfg\.socialProof, video\.slug, spReintento\]\)/,
    '`spReintento` tiene que estar en las dependencias o el botón no vuelve a pedir nada'
  )
  assert.match(src, /!spIlegible && sp &&/, 'mientras es ilegible no se pinta el contador')
})

test('identify rechaza ids que no son UUID y sesiones inexistentes', () => {
  const src = leer('app/api/vsl/identify/route.ts')
  assert.match(src, /UUID_RE\.test\(sessionId\)/, 'el id de sesión se valida antes de tocar la BD')
  assert.match(src, /status: 404/, 'una sesión que no existe no puede responder ok')
})
