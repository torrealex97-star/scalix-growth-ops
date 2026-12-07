import assert from 'node:assert/strict'
import test from 'node:test'

import {
  PASOS_SEMILLA,
  agruparPasosPorCategoria,
  indexarProgreso,
  ordenarPasos,
  pasoDeVenta,
  pasosDeCategoria,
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
    ]
  )
  const slugs = PASOS_SEMILLA.map((p) => p.slug)
  assert.equal(new Set(slugs).size, slugs.length, 'un slug repetido no se puede sembrar dos veces')
  // Un solo paso de cierre: el kanban marca el final, no lo esconde.
  assert.equal(PASOS_SEMILLA.filter((p) => p.isTerminal).length, 1)
  assert.equal(PASOS_SEMILLA[PASOS_SEMILLA.length - 1].isTerminal, true)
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
  assert.equal(pasoDeVenta(progreso, 'venta-1'), 'paso-b')
  assert.equal(pasoDeVenta(progreso, 'venta-2'), null, 'una fila sin paso no asigna el paso vacío')
  assert.equal(pasoDeVenta(progreso, 'venta-3'), null)
})
