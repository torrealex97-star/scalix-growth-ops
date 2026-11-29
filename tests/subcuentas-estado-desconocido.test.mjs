import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// Un contador que no se pudo leer no es 0. La pantalla de subcuentas ya pintaba «s/d», pero no
// ofrecía reintento ni una alternativa accesible al texto abreviado. Este test fija las tres cosas
// que ve (y oye) el usuario cuando la lectura falla.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const src = readFileSync(join(root, 'app/[tenant]/settings/subcuentas/page.tsx'), 'utf8')

test('un contador ilegible se anuncia como tal, no como cero', () => {
  assert.doesNotMatch(src, /value \?\? 's\/d'/, '«s/d» sin texto alternativo no se lee en un lector de pantalla')
  assert.match(src, /value === null \? \(/, 'el hueco debe tener rama propia')
  assert.match(
    src,
    /aria-label=\{value === null \? `\$\{label\}: no se pudo leer`/,
    'la etiqueta debe decir qué no se leyó'
  )
  assert.match(src, /<span className="sr-only">no se pudo leer<\/span>/, 'texto para lector de pantalla')
  assert.match(src, /title=\{value === null \? 'No se pudo leer esta tabla'/, 'title como pista visual')
  assert.match(src, /Algunos contadores no se pudieron leer\./, 'la pantalla no calla el hueco')
})

test('la pantalla ofrece reintento con foco visible', () => {
  assert.match(src, /role="alert"/, 'el error de carga debe anunciarse')
  assert.match(src, /onClick=\{\(\) => void load\(\)\}/, 'el reintento vuelve a pedir los datos')
  assert.match(src, />\s*Reintentar\s*</, 'el botón debe existir con texto explícito')
  assert.match(src, /focus-visible:ring-2 focus-visible:ring-\[#2563EB\]/, 'foco visible con el token de acento')
})
