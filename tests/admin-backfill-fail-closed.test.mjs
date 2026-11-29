import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// W1 — LA SUPERFICIE ADMIN TAMBIÉN DISTINGUE UN HUECO DE UN CERO.
//
// Dos grupos de defectos encontrados a mano en el barrido del 27-nov:
//
// (a) `backfill-stripe-sales` (dinero): leía usuario, membresía, venta existente, plan y cobro
//     existente sin mirar `{ error }`; sin presupuesto de tiempo, los clientes restantes morían con
//     la función; y el cuerpo no se validaba.
// (b) las siete rutas admin que deciden por rol: la lectura de `users.roles` descartaba el error, así
//     que un fallo de BD se respondía como «No autorizado» (403) — se culpaba a los permisos de la
//     persona en vez de decir que la comprobación no se pudo hacer.
//
// La regla es la misma que en el resto del ledger: un fallo de lectura es 500, nunca 403/404/cero.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')
const sinComentarios = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')

const ADMIN = 'app/api/[tenant]/evergreen/admin'

test('backfill-stripe-sales valida el cuerpo con zod antes de tocar la BD', () => {
  const src = sinComentarios(leer(`${ADMIN}/backfill-stripe-sales/route.ts`))
  assert.match(src, /import \{ z \} from 'zod'/)
  assert.match(src, /z\.string\(\)\.email\(\)/)
  assert.match(src, /esquemaCuerpo\.safeParse/)
  assert.match(src, /if \(!parseado\.success\)[\s\S]{0,240}status: 400/)
})

test('backfill-stripe-sales: un error al leer el responsable o su membresía es 500, no 404', () => {
  const src = sinComentarios(leer(`${ADMIN}/backfill-stripe-sales/route.ts`))
  assert.match(src, /if \(ownerCandidate\.error\)[\s\S]{0,200}status: 500/)
  assert.match(src, /if \(membresia\?\.error\)[\s\S]{0,200}status: 500/)
  assert.ok(
    src.indexOf('if (ownerCandidate.error)') < src.indexOf('No se encontró ningún usuario con email'),
    'el 500 va antes del 404 de «no existe»'
  )
  // Y no queda ninguna escritura colgando de un `owner` que ya no existe.
  assert.doesNotMatch(src, /owner\.data\.id/)
  assert.match(src, /closer_id: ownerId/)
  assert.match(src, /created_by: ownerId/)
})

test('backfill-stripe-sales no decide con lecturas dudosas de plan, venta ni cobro', () => {
  const src = sinComentarios(leer(`${ADMIN}/backfill-stripe-sales/route.ts`))
  assert.match(src, /if \(existing\.error\) throw new Error\(existing\.error\.message\)/)
  assert.match(src, /if \(existingSale\.error\)[\s\S]{0,200}results\.errors\.push/)
  assert.match(src, /if \(already\.error\)[\s\S]{0,240}results\.errors\.push/)
  // Un error en la venta existente no puede contarse como «ya tenía venta».
  const bloqueVenta = src.slice(src.indexOf('existingSale.error'), src.indexOf('skippedAlreadyHasSale++'))
  assert.match(bloqueVenta, /continue/)
})

test('backfill-stripe-sales corta por presupuesto y declara lo que queda pendiente', () => {
  const src = sinComentarios(leer(`${ADMIN}/backfill-stripe-sales/route.ts`))
  assert.match(src, /const deadline = Date\.now\(\) \+ 45_000/)
  assert.match(src, /if \(Date\.now\(\) > deadline\)[\s\S]{0,160}truncated = true/)
  assert.match(src, /results\.pendientes = lista\.length - i/)
  assert.match(src, /truncated: false,\n\s+pendientes: 0,/)
  // 45 s < 60 s de `maxDuration`: el corte deja margen para responder.
  assert.match(src, /maxDuration = 60\b/)
})

test('las siete rutas admin que deciden por rol consumen el error de la lectura', () => {
  const rutas = [
    'migrate-affiliates',
    'migrate-instagram',
    'migrate-meta',
    'migrate-page-overrides',
    'migrate-resource-links',
    'setup-instagram-cron',
    'setup-meta-cron',
  ]
  for (const ruta of rutas) {
    const src = sinComentarios(leer(`${ADMIN}/${ruta}/route.ts`))
    assert.match(src, /error: rolError/, `${ruta}: la lectura del rol tiene que capturar el error`)
    assert.match(src, /if \(rolError\)[\s\S]{0,200}status: 500/, `${ruta}: el fallo tiene que ser 500`)
    assert.ok(
      src.indexOf('if (rolError)') < src.indexOf('No autorizado'),
      `${ruta}: el 500 va antes del 403 de «No autorizado»`
    )
    assert.match(src, /roles\(key\)/, `${ruta}: sigue leyendo el rol de users.roles`)
  }
})
