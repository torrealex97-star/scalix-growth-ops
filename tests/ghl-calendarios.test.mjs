import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  calendariosPermitidos,
  decidirAviso,
  esCalendarioPermitido,
  filtrarCalendarios,
  resumenCalendarios,
} from '../lib/ghl/calendarios.ts'

// Una cuenta de GoHighLevel puede ser de varios negocios: solo entran los calendarios elegidos.

const PROPIO = { id: 'calPropio1', name: 'Llamada de venta' }
const AJENO = { id: 'calAjeno1', name: 'Llamada de venta | Otro negocio' }
const permitidos = calendariosPermitidos('Llamada de venta')
const leer = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('elige por ID o por nombre exacto; un nombre parecido no abre otro calendario', () => {
  assert.equal(esCalendarioPermitido({ id: null, nombre: '  llamada  de venta ' }, permitidos), true)
  assert.equal(esCalendarioPermitido({ id: 'calPropio1', nombre: null }, calendariosPermitidos('calPropio1')), true)
  assert.equal(esCalendarioPermitido({ id: AJENO.id, nombre: AJENO.name }, permitidos), false)
  assert.equal(esCalendarioPermitido({ id: null, nombre: null }, permitidos), false)
})

test('la sincronización solo recorre los elegidos', () => {
  assert.deepEqual(filtrarCalendarios([AJENO, PROPIO], permitidos), [PROPIO])
})

test('sin selección, o con un nombre que no existe, falla y lo dice: nunca importa todos ni calla', () => {
  assert.throws(() => filtrarCalendarios([AJENO, PROPIO], calendariosPermitidos('')), /No hay calendarios/)
  assert.throws(() => filtrarCalendarios([AJENO, PROPIO], calendariosPermitidos(' , ')), /No hay calendarios/)
  assert.throws(
    () => filtrarCalendarios([PROPIO], calendariosPermitidos('Llamada de venta, Llamada vieja')),
    /No existe en GoHighLevel: llamada vieja/
  )
})

test('webhook: entra la cita propia, se descarta la ajena y la de calendario desconocido', () => {
  const aviso = (c) => ({ appointment_id: 'a1', calendar: { id: c.id, calendarName: c.name } })
  assert.equal(decidirAviso(aviso(PROPIO), true, permitidos), 'procesar')
  assert.equal(decidirAviso(aviso(AJENO), true, permitidos), 'calendario_ajeno')
  assert.equal(decidirAviso({ calendarName: AJENO.name }, true, permitidos), 'calendario_ajeno')
  assert.equal(decidirAviso({ appointment_id: 'a1' }, true, permitidos), 'calendario_desconocido')
  assert.equal(decidirAviso(aviso(PROPIO), true, new Set()), 'sin_seleccion')
})

test('webhook: un alta de lead sin calendario pasa; con un calendario ajeno, no', () => {
  assert.equal(decidirAviso({ email: 'usuario@ejemplo.com' }, false, new Set()), 'procesar')
  assert.equal(decidirAviso({ calendar: { id: AJENO.id } }, false, permitidos), 'calendario_ajeno')
})

test('«Probar conexión» enseña los calendarios y avisa si no hay ninguno elegido', () => {
  const con = resumenCalendarios([PROPIO, AJENO], permitidos)
  assert.match(con, /Llamada de venta \(se importa\) · Llamada de venta \| Otro negocio\./)
  assert.match(resumenCalendarios([PROPIO], new Set()), /no se importa ninguna cita/)
})

test('el webhook decide ANTES de guardar el sobre y de crear el contacto', () => {
  const ruta = leer('app/api/[tenant]/evergreen/webhooks/ghl/route.ts')
  const decide = ruta.indexOf('let decision = decidirAviso(')
  const corta = ruta.indexOf("if (decision !== 'procesar')")
  assert.ok(decide > -1 && corta > decide)
  assert.ok(corta < ruta.indexOf(".from('raw_events')"), 'de una cita ajena no se guarda ni el payload')
  assert.ok(corta < ruta.indexOf('await getOrCreateContact('))
})

test('syncGhl filtra los calendarios y no lista los contactos de la cuenta', () => {
  const sync = leer('lib/integrations/citas-sync.ts')
  const ghl = sync.slice(sync.indexOf('export async function syncGhl'))
  assert.match(ghl, /const calendars = filtrarCalendarios\(calendarsBody\.calendars \?\? \[\], permitidos\)/)
  assert.doesNotMatch(ghl, /startAfterId/)
})
