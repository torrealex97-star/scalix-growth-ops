import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  PASOS_SEMILLA,
  agruparPasosPorCategoria,
  indexarProgreso,
  ordenarPasos,
  pasosDeCategoria,
  posicionesSegunOrden,
  slugDePaso,
  slugDePasoLibre,
} from '../lib/students/journey.ts'

// ── JOURNEY DEL ALUMNO ───────────────────────────────────────────────────────────────────────
// Los pasos son el vocabulario que usa el negocio en la pantalla Alumnos: si alguien los «mejora» (traduce, unifica
// guiones o duplica uno), el kanban deja de coincidir con la lista que el equipo conoce. El slug es la clave estable:
// dos pasos con el mismo nombre son dos columnas indistinguibles.

const paso = (over) => ({
  id: over.slug,
  journey: 'Formación',
  category: 'Roleplay',
  slug: over.slug,
  name: over.name ?? over.slug,
  position: 0,
  is_terminal: false,
  ...over,
})

test('la semilla conserva los nombres del negocio, en orden y sin duplicados', () => {
  assert.deepEqual(
    PASOS_SEMILLA.map((p) => p.name),
    [
      'Onboarding',
      'Roleplay - Inicio de llamada',
      'Roleplay - Objeciones',
      'Roleplay - Llamada completa',
      'Captación de proyectos',
      'Caso de éxito grabado',
      'Inactiva - Roleplay',
      'Formación Finalizada',
      'Devoluciones',
      'Impagos',
    ]
  )
  const slugs = PASOS_SEMILLA.map((p) => p.slug)
  assert.equal(new Set(slugs).size, slugs.length, 'un slug repetido no se puede sembrar dos veces')
  // Un solo paso de cierre: el kanban marca el final, no lo esconde. Las incidencias van detrás y NO son cierre.
  const cierre = PASOS_SEMILLA.filter((p) => p.isTerminal)
  assert.equal(cierre.length, 1)
  assert.equal(cierre[0].slug, 'formacion_finalizada')
  assert.deepEqual(
    PASOS_SEMILLA.filter((p) => p.category === 'Incidencias').map((p) => p.name),
    ['Devoluciones', 'Impagos']
  )
})

test('agrupar por categoría respeta el orden del pipeline, no el alfabético', () => {
  const pasos = [
    paso({ slug: 'c', name: 'C', position: 2, category: 'Roleplay' }),
    paso({ slug: 'a', name: 'A', position: 0, category: 'Onboarding' }),
    paso({ slug: 'b', name: 'B', position: 1, category: 'Roleplay' }),
  ]
  const grupos = agruparPasosPorCategoria(pasos)
  assert.deepEqual(
    grupos.map((g) => g.category),
    ['Onboarding', 'Roleplay']
  )
  assert.deepEqual(
    grupos[1].pasos.map((p) => p.slug),
    ['b', 'c']
  )
  assert.deepEqual(
    ordenarPasos(pasos).map((p) => p.slug),
    ['a', 'b', 'c']
  )
})

test('el filtro de categoría no inventa pasos ni pierde los de la categoría elegida', () => {
  const pasos = [
    paso({ slug: 'a', position: 0, category: 'Onboarding' }),
    paso({ slug: 'b', position: 1, category: 'Roleplay' }),
    paso({ slug: 'c', position: 2, category: 'Roleplay' }),
  ]
  assert.deepEqual(
    pasosDeCategoria(pasos, 'Roleplay').map((p) => p.slug),
    ['b', 'c']
  )
  assert.equal(pasosDeCategoria(pasos, 'all').length, 3)
  assert.deepEqual(pasosDeCategoria(pasos, 'Inexistente'), [])
})

test('un progreso vacío es «sin paso», no el primer paso del journey', () => {
  const progreso = indexarProgreso([
    { sale_id: 'venta-1', step_id: 'paso-b' },
    { sale_id: 'venta-2', step_id: null },
  ])
  assert.equal(progreso['venta-1'], 'paso-b')
  assert.equal('venta-2' in progreso, false, 'una fila sin paso no asigna el paso vacío')
  assert.equal('venta-3' in progreso, false, 'una venta sin fila no está en ningún paso')
})

// ── CATÁLOGO EDITABLE ─────────────────────────────────────────────────────────────────────────
// Añadir pasos a mano no puede generar una clave que el CHECK de la base rechace ni pisar la de otro paso: el slug es
// la clave de sembrado (tenant_id, journey, slug), y un choque se lleva por delante el alta entera.

test('el slug de un paso nuevo respeta el alfabeto de la base y no pisa el de otro', () => {
  assert.equal(slugDePaso('Caso de éxito grabado'), 'caso_de_exito_grabado')
  assert.equal(slugDePaso('  Roleplay - Objeciones  '), 'roleplay_objeciones')
  // Un nombre sin ningún carácter ASCII no puede dejar la clave vacía.
  assert.equal(slugDePaso('¿?!!'), 'paso')
  assert.match(slugDePaso('ñandú ' + 'x'.repeat(80)), /^[a-z0-9_]{1,60}$/)

  assert.equal(slugDePasoLibre('Onboarding', []), 'onboarding')
  assert.equal(slugDePasoLibre('Onboarding', ['onboarding']), 'onboarding_2')
  assert.equal(slugDePasoLibre('Onboarding', ['onboarding', 'onboarding_2']), 'onboarding_3')
  assert.equal(slugDePasoLibre('Onboarding', ['otro']), 'onboarding')
})

// ── PASO INICIAL AUTOMÁTICO ────────────────────────────────────────────────────────────────────
// Una matrícula nueva entra sola en «Roleplay - Inicio de llamada» desde un trigger de `sales`. El trigger busca el paso
// por slug, así que renombrar el slug de la semilla lo dejaría apuntando a nada sin que falle ninguna query: esta prueba
// es la que lo caza.

test('el paso inicial automático es el primero de la semilla', async () => {
  const sql = await readFile(
    new URL('../supabase/migrations/20261208160100_student_journey_paso_inicial_onboarding.sql', import.meta.url),
    'utf8'
  )
  const declarado = sql.match(/p\.slug = '([a-z0-9_]+)'/)
  assert.ok(declarado, 'el trigger tiene que declarar el slug del paso inicial')
  // Una matrícula nueva cae en el primer paso del journey: si la semilla se reordena, esto lo caza.
  assert.equal(declarado[1], PASOS_SEMILLA[0].slug)
  // Y no debe asignar reservas: no son alumnas hasta que se completa el pago.
  assert.match(sql, /method = 'reserva'/)
})

test('el movimiento automático por impago usa un paso de Incidencias de la semilla', async () => {
  const sql = await readFile(
    new URL('../supabase/migrations/20261208180000_student_journey_impagos_automatico.sql', import.meta.url),
    'utf8'
  )
  const declarado = sql.match(/p\.slug = '([a-z0-9_]+)'/)
  assert.ok(declarado, 'el trigger de impagos tiene que declarar el slug del paso')
  assert.ok(
    PASOS_SEMILLA.some((p) => p.slug === declarado[1] && p.category === 'Incidencias'),
    `«${declarado[1]}» tiene que ser un paso de Incidencias de la semilla`
  )
  // Solo cuotas vencidas Y marcadas en mora: vencida sin flag no mueve a nadie.
  assert.match(sql, /flagged_delinquent/)
  assert.match(sql, /NEW\.status = 'overdue'/)
  // Ni reservas ni ventas canceladas entran al journey.
  assert.match(sql, /'reserva'/)
  assert.match(sql, /'cancelled'/)
})

test('las funciones trigger del journey no son ejecutables por anon ni authenticated', async () => {
  const sql = await readFile(
    new URL('../supabase/migrations/20261223010000_student_journey_triggers_revoke_execute.sql', import.meta.url),
    'utf8'
  )
  for (const fn of ['student_journey_asignar_paso_inicial', 'student_journey_mover_a_impagos']) {
    assert.ok(
      sql.includes(`REVOKE ALL ON FUNCTION public.${fn}() FROM PUBLIC, anon, authenticated;`),
      `falta el REVOKE de ${fn}`
    )
  }
})

test('reordenar exige el orden completo: ni falta, ni sobra, ni se repite', () => {
  const pasos = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
  assert.deepEqual(posicionesSegunOrden(pasos, ['c', 'a', 'b']), [
    { id: 'c', position: 0 },
    { id: 'a', position: 1 },
    { id: 'b', position: 2 },
  ])
  // Un orden parcial dejaría el pipeline en un estado que nadie eligió: se rechaza entero.
  assert.equal(posicionesSegunOrden(pasos, ['a', 'b']), null)
  assert.equal(posicionesSegunOrden(pasos, ['a', 'b', 'b']), null)
  assert.equal(posicionesSegunOrden(pasos, ['a', 'b', 'z']), null)
})
