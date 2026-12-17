import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Comprobaciones de código fuente de las rutas del guion (el patrón de `conversaciones-nucleo.test.mjs`): no hay
// servidor Next en CI, así que se fija lo que NO puede romperse sin que nadie lo note — quién puede llamar, de dónde
// sale el tenant y que la puerta de activación existe.

const BASE = 'app/api/[tenant]/evergreen/conversaciones/agente'
const leer = (f) => readFileSync(`${BASE}/${f}`, 'utf8')
const RUTAS = {
  guion: leer('guion/route.ts'),
  restaurar: leer('guion/restaurar/route.ts'),
  agente: leer('route.ts'),
}

// Corta la función exportada (GET/PUT/POST) para no mezclar lo que hace una con lo que hace otra.
const funcion = (src, metodo) => {
  const i = src.indexOf(`export async function ${metodo}(`)
  assert.notEqual(i, -1, `falta ${metodo}`)
  const sig = src.indexOf('\nexport async function ', i + 10)
  return src.slice(i, sig === -1 ? undefined : sig)
}

const HANDLERS = [
  ['guion', 'GET'],
  ['guion', 'PUT'],
  ['restaurar', 'POST'],
  ['agente', 'PUT'],
]

for (const [ruta, metodo] of HANDLERS) {
  test(`${ruta} ${metodo}: exige sesión del tenant y rol de IA ANTES de leer el cuerpo`, () => {
    const f = funcion(RUTAS[ruta], metodo)
    const iSesion = f.indexOf('requireTenant(')
    const iRol = f.indexOf('permitido(')
    assert.ok(iSesion !== -1, 'no llama a requireTenant')
    assert.ok(iRol > iSesion, 'no comprueba el rol tras la sesión')
    assert.match(f, /status:\s*403/)
    const iCuerpo = f.indexOf('req.json()')
    if (iCuerpo !== -1) assert.ok(iRol < iCuerpo, 'lee el cuerpo antes de comprobar el rol')
    assert.match(RUTAS[ruta], /ROLES_IA/)
  })

  test(`${ruta} ${metodo}: el tenant sale de la sesión, nunca del cuerpo`, () => {
    const f = funcion(RUTAS[ruta], metodo)
    assert.match(f, /sesion\.tenantId/)
    assert.doesNotMatch(f, /cuerpo\??\.(tenant|tenantId|tenant_id)\b|cuerpo\[['"]tenant/)
    assert.doesNotMatch(f, /tenant_id:\s*cuerpo/)
  })
}

test('guion PUT: valida con validarGuion, guarda con guardarGuion y audita', () => {
  const f = funcion(RUTAS.guion, 'PUT')
  assert.match(f, /validarGuion\(/)
  assert.match(f, /guardarGuion\(/)
  assert.match(f, /status:\s*400/)
  assert.match(f, /entity_type:\s*'conversaciones_guion'/)
  assert.match(f, /caracteres/)
})

test('guion GET: lista versiones y no devuelve el texto de las antiguas', () => {
  const f = funcion(RUTAS.guion, 'GET')
  assert.match(f, /listarVersionesGuion\(/)
  assert.match(f, /status:\s*500/)
})

test('restaurar POST: crea una versión NUEVA con el texto antiguo y da 404 si no existe', () => {
  const f = funcion(RUTAS.restaurar, 'POST')
  assert.match(f, /textoDeVersion\(/)
  assert.match(f, /guardarGuion\(/)
  assert.match(f, /status:\s*404/)
  assert.match(f, /entity_type:\s*'conversaciones_guion'/)
  assert.doesNotMatch(f, /\.update\(/, 'restaurar no debe reescribir versiones antiguas')
})

test('agente: puerta de activación — con marcadores sin resolver responde 409 con la lista, en PUT y en PATCH', () => {
  // La puerta vive en `guardar()`, que usan el guardado completo (PUT) y el interruptor de modo (PATCH): ninguna de las
  // dos vías puede encender el agente con un guion a medias.
  const f = funcion(RUTAS.agente, 'PUT')
  const g = RUTAS.agente.slice(
    RUTAS.agente.indexOf('async function guardar('),
    RUTAS.agente.indexOf('export async function GET')
  )
  assert.match(g, /marcadoresPendientes\(/)
  assert.match(g, /leerGuionActivo\(/)
  assert.match(g, /status:\s*409/)
  assert.match(g, /pendientes/)
  // La puerta va ANTES de guardar la configuración.
  assert.ok(g.indexOf('marcadoresPendientes(') < g.indexOf(".from('integration_settings')"))
  assert.match(f, /guardar\(/, 'PUT pasa por la puerta')
  assert.match(funcion(RUTAS.agente, 'PATCH'), /guardar\(/, 'PATCH (cambio de modo) pasa por la misma puerta')
})
