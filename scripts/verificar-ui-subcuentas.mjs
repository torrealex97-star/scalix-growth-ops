#!/usr/bin/env node
// ── W9-02 EN UN NAVEGADOR DE VERDAD ─────────────────────────────────────────────────────────────
//
// Mide la fila de subcuentas con el CSS COMPILADO de la app (`.next/static/css/*.css`, el que sirve
// producción) en Chromium real: contraste WCAG del «s/d» en tema claro y oscuro, y el anillo de
// foco que produce `:focus-visible` al llegar con el teclado.
//
// Por qué así y no con un E2E de la ruta: `/settings/subcuentas` exige sesión y datos reales de una
// subcuenta, y este repo no tiene credenciales de tenant en el entorno de pruebas. El marcado de
// abajo es EXACTAMENTE el de la fila (mismas clases Tailwind, mismo `dd`), y el CSS es el compilado
// real, así que lo que Chromium calcula son los colores y el foco que ve el usuario.
//
// Uso:
//   npm run build                 # genera .next/static/css
//   node scripts/verificar-ui-subcuentas.mjs
//
// Autocomprobación (debe SALIR EN ROJO; demuestra que el script detecta la rotura):
//   node scripts/verificar-ui-subcuentas.mjs --fracaso=token   # empeora el contraste
//   node scripts/verificar-ui-subcuentas.mjs --fracaso=foco    # anula el anillo de foco
//
// Un `--fracaso` desconocido (una errata) sale con 2 en vez de pasar en verde: si no se inyecta
// ninguna rotura real, el verde no demuestra nada.
//
// Salidas: 0 OK · 1 la pantalla no cumple · 2 no se pudo medir (sin build, sin tokens, sin navegador
// o marcado desincronizado con la pantalla).

import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const raiz = dirname(dirname(fileURLToPath(import.meta.url)))

const FRACASOS = ['token', 'foco']
const fracaso = (process.argv.find((a) => a.startsWith('--fracaso=')) ?? '').split('=')[1] ?? null
if (fracaso !== null && !FRACASOS.includes(fracaso)) {
  console.error(`✗ --fracaso=${fracaso} no existe (usa: ${FRACASOS.join(', ')}).`)
  process.exit(2)
}

const dirCss = join(raiz, '.next/static/css')
let css
try {
  // Se INLINEAN TODAS las hojas compiladas, no «la más reciente»: Tailwind reparte las reglas en
  // varios ficheros y elegir una por fecha podía medir una hoja sin los tokens (falso rojo). Se
  // ignora la copia `* 2.css` que deja iCloud en la carpeta.
  // Inlinear es obligatorio: Chromium no carga `file://` desde una página `about:blank` de setContent,
  // y sin hojas el test mediría negro sobre blanco (un falso verde de 21:1).
  css = readdirSync(dirCss)
    .filter((f) => f.endsWith('.css') && !f.includes(' 2.css'))
    .sort()
    .map((f) => readFileSync(join(dirCss, f), 'utf8'))
    .join('\n')
  if (!css.includes('--muted-foreground')) throw new Error('sin tokens')
} catch {
  console.error('✗ No hay CSS compilado con los tokens de la app en .next/static/css. Ejecuta `npm run build` antes.')
  process.exit(2)
}

const { chromium } = await import('playwright')

// El marcado de la fila de `app/[tenant]/settings/subcuentas/page.tsx` (estado «no se pudo leer»).
const marcado = `
<article class="border-border bg-card rounded-xl border p-4">
  <header class="flex flex-wrap items-center justify-between gap-2">
    <div class="text-foreground flex items-center gap-2 text-sm font-medium">
      Subcuenta de prueba <code class="text-muted-foreground font-normal">/demo</code>
    </div>
    <button id="restaurar" class="text-muted-foreground hover:text-emerald-400 inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs disabled:opacity-50">
      Restaurar
    </button>
  </header>
  <dl class="text-muted-foreground mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
    <div><dt>Miembros</dt>
      <dd id="sd" class="text-muted-foreground" aria-label="Miembros: no se pudo leer">
        <span aria-hidden="true">s/d</span><span class="sr-only">no se pudo leer</span>
      </dd>
    </div>
  </dl>
</article>`

// El marcado de arriba es una COPIA de la fila real, así que puede desincronizarse: si el componente
// cambia de clases, se mediría algo que el usuario no ve. Antes de abrir el navegador se comprueba
// que las clases copiadas siguen en la pantalla; si no, se sale con 2 y se pide actualizar la copia.
const pantalla = readFileSync(join(raiz, 'app/[tenant]/settings/subcuentas/page.tsx'), 'utf8')
const anclas = [
  ['la tarjeta (bg-card)', /border-border bg-card rounded-xl border p-4/],
  ['el «s/d»', /<span aria-hidden="true">s\/d<\/span>/],
  ['el color del contador ilegible', /value === null \? 'text-muted-foreground'/],
  [
    'el botón de la fila',
    /inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs disabled:opacity-50/,
  ],
]
const desincronizadas = anclas.filter(([, re]) => !re.test(pantalla)).map(([que]) => que)
if (desincronizadas.length) {
  console.error(
    `✗ El marcado de este script ya no coincide con app/[tenant]/settings/subcuentas/page.tsx (${desincronizadas.join(', ')}).`
  )
  console.error('  Actualiza el `marcado` de arriba con las clases reales antes de fiarte de la medida.')
  process.exit(2)
}

const roturaCss =
  fracaso === 'token'
    ? '.text-muted-foreground{color:hsl(215 16% 82%)!important}' // gris casi blanco: ilegible sobre la tarjeta
    : fracaso === 'foco'
      ? ':focus-visible{box-shadow:none!important}' // sin anillo
      : ''

const pagina = `<!doctype html><html><head><meta charset="utf-8">
<style>${css}</style>
<style>${roturaCss}</style></head>
<body class="p-8">${marcado}</body></html>`

const navegador = await chromium.launch()
const tab = await navegador.newPage()
await tab.setContent(pagina)

/** Contraste WCAG 2.x calculado DENTRO de la página, con los colores computados reales. */
const medirContraste = () =>
  tab.evaluate(() => {
    const parsear = (color) => {
      const m = color.match(/rgba?\(([^)]+)\)/)
      if (!m) return null
      const [r, g, b, a = '1'] = m[1].split(',').map((v) => Number(v.trim()))
      return { r, g, b, a }
    }
    const fondoEfectivo = (el) => {
      for (let n = el; n; n = n.parentElement) {
        const c = parsear(getComputedStyle(n).backgroundColor)
        if (c && c.a > 0) return c
      }
      return { r: 255, g: 255, b: 255, a: 1 }
    }
    const lum = ({ r, g, b }) => {
      const f = (v) => {
        const x = v / 255
        return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4
      }
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
    }
    const sd = document.getElementById('sd')
    const texto = getComputedStyle(sd).color
    const fondo = fondoEfectivo(sd)
    const a = lum(parsear(texto))
    const b = lum(fondo)
    const [claro, oscuro] = a > b ? [a, b] : [b, a]
    return {
      color: texto,
      fondo: `rgb(${fondo.r}, ${fondo.g}, ${fondo.b})`,
      ratio: Number(((claro + 0.05) / (oscuro + 0.05)).toFixed(2)),
    }
  })

const medirFoco = async () => {
  await tab.evaluate(() => {
    document.getElementById('restaurar').blur()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  // Un clic en el fondo devuelve el foco al documento; el Tab siguiente llega al botón como en
  // una navegación real con teclado.
  await tab.mouse.click(4, 4)
  await tab.keyboard.press('Tab')
  return tab.evaluate(() => {
    const el = document.activeElement
    const s = el ? getComputedStyle(el) : null
    return { id: el?.id ?? null, boxShadow: s?.boxShadow ?? 'none', outline: s?.outlineStyle ?? 'none' }
  })
}

const fallos = []
const resultados = {}

for (const tema of ['claro', 'oscuro']) {
  await tab.evaluate((t) => {
    document.documentElement.classList.toggle('dark', t === 'oscuro')
  }, tema)
  await tab.waitForTimeout(60)
  const c = await medirContraste()
  resultados[tema] = c
  if (c.ratio < 4.5) fallos.push(`${tema}: contraste ${c.ratio}:1 < 4.5:1 (${c.color} sobre ${c.fondo})`)
}

// Volver a claro para el foco (el anillo usa tokens que también cambian de tema; se prueban ambos).
for (const tema of ['claro', 'oscuro']) {
  await tab.evaluate((t) => {
    document.documentElement.classList.toggle('dark', t === 'oscuro')
  }, tema)
  await tab.waitForTimeout(60)
  const foco = await medirFoco()
  resultados[`foco-${tema}`] = foco
  const anillo = /(^|\s)(0px 0px 0px 4px|0 0 0 4px)/.test(foco.boxShadow)
  if (foco.id !== 'restaurar') fallos.push(`${tema}: el Tab no llegó al botón (activeElement=${foco.id})`)
  if (!anillo) fallos.push(`${tema}: sin anillo de foco visible (box-shadow=${foco.boxShadow})`)
}

await navegador.close()

console.log('Contraste medido en Chromium:', JSON.stringify(resultados.claro), '/', JSON.stringify(resultados.oscuro))
console.log('Foco:', JSON.stringify(resultados['foco-claro']), '/', JSON.stringify(resultados['foco-oscuro']))
if (fallos.length) {
  console.error('\n✗ W9-02 FALLA:')
  for (const f of fallos) console.error('  ·', f)
  process.exit(1)
}
console.log('\n✓ W9-02 OK en navegador: contraste AA en claro y oscuro, y anillo de foco de 4 px.')
