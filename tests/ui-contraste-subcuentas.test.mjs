import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

// ── W9-02 · APROXIMACIÓN ARITMÉTICA (la prueba real es el navegador) ──────────────────────────
//
// OJO: esto NO es la prueba de W9-02. La prueba es `npm run audit:ui`
// (`scripts/verificar-ui-subcuentas.mjs`), que abre Chromium con el CSS compilado y mide los colores
// computados y el anillo de foco que ve el usuario. Este fichero solo hace la misma cuenta sobre los
// tokens del CSS para que el gate rápido avise si alguien cambia un gris a ciegas. Si discrepan, manda
// el navegador.
//
// La fila pedía «verificar en navegador el contraste y el foco» de la pantalla de subcuentas. El
// contraste no es una impresión visual: es una razón aritmética entre dos colores, y los colores
// están en `app/globals.css` como tripletes HSL. Aquí se leen los tokens de verdad, se convierten
// a sRGB y se comprueba WCAG AA (4.5:1 para texto normal). Y el foco no es de esa pantalla: es una
// regla global de `globals.css` que hay que seguir teniendo.
//
// Lo que esto NO sustituye: ver la pantalla con datos reales en un navegador. Eso queda dicho.
//
// Lo accesible del «s/d» (aria-label, sr-only, title, el aviso de contadores ilegibles) NO se repite
// aquí: vive en `tests/subcuentas-estado-desconocido.test.mjs`, que es donde se fija ese contrato.
// Este fichero solo mide color y foco.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const globals = readFileSync(join(root, 'app/globals.css'), 'utf8')
const pantalla = readFileSync(join(root, 'app/[tenant]/settings/subcuentas/page.tsx'), 'utf8')

/** Valor HSL de un token dentro de un bloque de `globals.css` (`:root` o `.dark`). */
function token(bloque, nombre) {
  // El fichero tiene varios `:root` (rampa de marca primero, tokens de Growth Ops después): se
  // busca el bloque que de verdad declara el token, no el primero que aparece.
  const selector = `${bloque} {`
  const patron = new RegExp(`--${nombre}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`)
  for (let i = globals.indexOf(selector); i > 0; i = globals.indexOf(selector, i + 1)) {
    const cuerpo = globals.slice(i, globals.indexOf('}', i))
    const m = cuerpo.match(patron)
    if (m) return { h: Number(m[1]), s: Number(m[2]) / 100, l: Number(m[3]) / 100 }
  }
  assert.fail(`el token --${nombre} no está en ningún bloque ${bloque}`)
}

/** HSL → RGB 0..1 (fórmula CSS). */
function aRgb({ h, s, l }) {
  const c = (1 - Math.abs(2 * l - 1)) * s
  const hp = h / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  const [r1, g1, b1] =
    hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x]
  const m = l - c / 2
  return [r1 + m, g1 + m, b1 + m]
}

/** Luminancia relativa WCAG 2.x. */
function luminancia([r, g, b]) {
  const f = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}

function contraste(a, b) {
  const la = luminancia(a)
  const lb = luminancia(b)
  const [claro, oscuro] = la > lb ? [la, lb] : [lb, la]
  return (claro + 0.05) / (oscuro + 0.05)
}

test('subcuentas: «s/d» (muted-foreground sobre card) supera WCAG AA en claro y en oscuro', () => {
  for (const bloque of [':root', '.dark']) {
    const ratio = contraste(aRgb(token(bloque, 'muted-foreground')), aRgb(token(bloque, 'card')))
    assert.ok(ratio >= 4.5, `${bloque}: contraste ${ratio.toFixed(2)}:1 < 4.5:1 — «s/d» no sería legible`)
  }
})

test('la cuenta usa los mismos tokens que consume la fila (no otros grises)', () => {
  // El `dd` del «s/d» lleva `text-muted-foreground` y vive en un `article` con `bg-card`; si el
  // componente cambiara de clase, esta aproximación mediría pares que el usuario no ve.
  assert.match(pantalla, /value === null \? 'text-muted-foreground'/, 'el «s/d» usa text-muted-foreground')
  assert.match(pantalla, /className="border-border bg-card rounded-xl border p-4"/, 'la tarjeta usa bg-card')
  assert.match(pantalla, /<dd[\s\S]{0,400}?text-muted-foreground/, 'el valor nulo se pinta con ese token')
})

// Contrapartida barata de la medida del navegador: aquí se lee el texto de la regla (corre en el gate
// sin build); `npm run audit:ui` comprueba el `box-shadow` computado que produce de verdad.
test('foco visible: la regla global sigue existiendo y es un anillo de 4px con color de marca', () => {
  const regla = globals.slice(globals.indexOf(':focus-visible {'))
  assert.ok(regla.startsWith(':focus-visible {'), 'falta la regla global de foco')
  const cuerpo = regla.slice(0, regla.indexOf('}'))
  assert.match(cuerpo, /outline:\s*none/, 'el outline nativo se sustituye, no se deja duplicado')
  assert.match(cuerpo, /0 0 0 4px hsl\(var\(--primary\)/, 'anillo visible de 4px con el color de acento')
  assert.match(
    cuerpo,
    /0 0 0 2px hsl\(var\(--background\)/,
    'separación contra el fondo para que se vea en cualquier tarjeta'
  )
})
