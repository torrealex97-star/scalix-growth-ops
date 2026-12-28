import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { NAV_PAGES, paginasPorDefectoDeRol, overrideDesdeSeleccion } from '../lib/auth/permissions.ts'

// PRESELECCIÓN POR POSICIÓN.
//
// En Configuración › Usuarios el selector de páginas salía VACÍO cuando la persona no tenía overrides,
// y el admin no veía lo que su rol ya le daba: o marcaba todo a mano o guardaba una lista a ciegas que
// congelaba a esa persona para siempre (los overrides mandan sobre el rol). Ahora la selección arranca
// de las páginas del rol, y solo se guarda una lista cuando el admin añade o quita algo.

test('cada rol arranca con las páginas de su posición', () => {
  const setter = paginasPorDefectoDeRol('setter')
  assert.ok(setter.includes('/crm/agendas'), 'el setter trabaja con agendas')
  assert.ok(setter.includes('/comisiones'), 'el setter ve sus comisiones')
  assert.ok(!setter.includes('/finanzas/analitica/pnl'), 'el setter no ve el P&L')
  assert.ok(!setter.includes('/marketing/adquisicion/atribucion'), 'el setter no ve Atribución')

  const affiliate = paginasPorDefectoDeRol('affiliate')
  assert.ok(affiliate.includes('/dashboard'), 'la colaboradora vive en su dashboard')
  assert.ok(affiliate.includes('/crm/contactos'), 've SOLO lo suyo, pero lo ve')
  assert.ok(!affiliate.includes('/comisiones'), 'las comisiones del equipo no son suyas')
  assert.ok(!affiliate.includes('/finanzas/cobros/cobros'), 'no ve los cobros de la subcuenta')

  const gestoria = paginasPorDefectoDeRol('gestoria')
  assert.ok(gestoria.includes('/finanzas/analitica/pnl'))
  assert.ok(!gestoria.includes('/crm/contactos'))

  // Liderazgo: sin lista propia en `ROLE_ALLOWED_PREFIXES` = sin restricción = todas.
  for (const rol of ['admin', 'director', 'manager']) {
    assert.equal(paginasPorDefectoDeRol(rol).length, NAV_PAGES.length, `${rol} debe arrancar con todas`)
  }
  assert.deepEqual(paginasPorDefectoDeRol(null), [], 'sin rol no se preselecciona nada')
})

test('igual que el rol no se guarda; quitar o añadir una página sí', () => {
  const porDefecto = paginasPorDefectoDeRol('setter')

  assert.equal(overrideDesdeSeleccion('setter', porDefecto), null, 'lo mismo que el rol hereda y seguirá al rol')
  assert.equal(overrideDesdeSeleccion('setter', []), null, 'vacío no puede dejar a la persona sin inicio')
  assert.equal(overrideDesdeSeleccion('setter', [...porDefecto].reverse()), null, 'el orden no cambia nada')
  assert.equal(overrideDesdeSeleccion('setter', [...porDefecto, '/crm/agendas']), null, 'un duplicado no es un cambio')

  const sinAgendas = porDefecto.filter((h) => h !== '/crm/agendas')
  assert.deepEqual(overrideDesdeSeleccion('setter', sinAgendas), ['-/crm/agendas'], 'se guarda solo lo que se quita')

  const conFinanzas = [...porDefecto, '/finanzas/analitica/pnl']
  assert.deepEqual(
    overrideDesdeSeleccion('setter', conFinanzas),
    ['+/finanzas/analitica/pnl'],
    'se guarda solo lo que se añade'
  )

  // Un rol de liderazgo arranca con todas: quitar una deja de ser «igual que el rol».
  const todas = paginasPorDefectoDeRol('admin')
  assert.equal(overrideDesdeSeleccion('admin', todas), null)
  assert.equal(overrideDesdeSeleccion('admin', todas.slice(1))?.length, todas.length - 1)
})

test('la pantalla de Usuarios preselecciona el rol y guarda solo el ajuste', () => {
  const p = readFileSync('app/[tenant]/settings/users/page.tsx', 'utf8')
  assert.match(p, /paginasPorDefectoDeRol\(rolGuardado\)/, 'sin overrides la selección vuelve a salir vacía')
  assert.match(
    p,
    /overrideDesdeSeleccion\(newRoleKey \?\? null, editPageOverrides\)/,
    'al guardar debe compararse con el rol, no escribir la lista tal cual'
  )
  assert.match(p, /handleEditRoleChange/, 'cambiar el rol debe recalcular la preselección')
  assert.match(p, /handleInviteRoleChange/, 'al invitar, el rol también preselecciona')
  assert.doesNotMatch(
    p,
    /editPageOverrides\.length > 0 \? editPageOverrides : null/,
    'vuelve a guardarse la lista cruda, que congela el rol'
  )
  assert.match(p, /Marcado = lo que ve su rol/, 'el admin tiene que saber que lo marcado viene del rol')
})
