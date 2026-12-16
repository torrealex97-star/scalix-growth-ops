import { test } from 'node:test'
import assert from 'node:assert/strict'
import { datosDesdeGuion, renderizarPlantilla } from '../lib/conversaciones/plantilla-guion.ts'
import { aGuardable, GUION_POR_DEFECTO, leerConfigAgente } from '../lib/conversaciones/config.ts'
import { marcadoresPendientes } from '../lib/conversaciones/guion.ts'
import { detectarBloqueos } from '../lib/conversaciones/redactor.ts'

// Tenants FICTICIOS: ningún dato real de negocios ni de personas.
const A = {
  negocio: 'Estudio Alfa',
  oferta: 'Programa de ejemplo alfa',
  avatar: 'dueños de pequeñas tiendas',
  tono: 'cercano y directo',
  enlaceAgenda: 'https://agenda.alfa.example/llamada',
  hechos: ['Incluye una revisión semanal'],
  llamada: 'llamada de diagnóstico de 20 minutos',
}
const B = {
  negocio: 'Taller Beta',
  oferta: 'Mentoría de muestra beta',
  avatar: 'profesionales independientes',
  tono: 'sereno y profesional',
  enlaceAgenda: 'https://reservas.beta.example/hueco',
  hechos: ['Grupos de seis personas'],
  llamada: 'sesión de orientación de 30 minutos',
}
const VACIOS = {
  negocio: null,
  oferta: null,
  avatar: null,
  tono: null,
  enlaceAgenda: null,
  hechos: [],
  llamada: null,
}

test('con datos completos de un tenant, el texto lleva cada valor y ningún marcador pendiente', () => {
  const t = renderizarPlantilla(A)
  for (const v of [A.negocio, A.oferta, A.avatar, A.tono, A.enlaceAgenda, A.hechos[0], A.llamada])
    assert.ok(t.includes(v), `falta «${v}»`)
  assert.deepEqual(marcadoresPendientes(t), [])
  assert.ok(!t.includes('{{'), 'no deben quedar variables sin sustituir')
})

test('renderizar un tenant y luego otro no deja ningún valor del primero (sin contaminación entre tenants)', () => {
  renderizarPlantilla(A)
  const t = renderizarPlantilla(B)
  for (const v of [A.negocio, A.oferta, A.avatar, A.tono, A.enlaceAgenda, A.hechos[0], A.llamada])
    assert.ok(!t.includes(v), `«${v}» de otro tenant se ha colado`)
})

test('sin datos aparece un marcador [COMPLETAR: …] por cada una de las 7 variables', () => {
  const pendientes = marcadoresPendientes(renderizarPlantilla(VACIOS))
  assert.equal(new Set(pendientes).size, 7)
  assert.ok(pendientes.length >= 7)
})

test('un dato ausente deja marcador solo de ese dato', () => {
  const pendientes = marcadoresPendientes(renderizarPlantilla({ ...A, oferta: null }))
  assert.ok(pendientes.length >= 1)
  assert.equal(new Set(pendientes).size, 1)
  assert.match(pendientes[0], /oferta/i)
})

test('datosDesdeGuion: el valor por defecto «tu negocio» cuenta como dato ausente', () => {
  const d = datosDesdeGuion({ ...GUION_POR_DEFECTO })
  assert.equal(d.negocio, null)
  assert.equal(d.enlaceAgenda, null)
  assert.deepEqual(d.hechos, [])
  const real = datosDesdeGuion({ ...GUION_POR_DEFECTO, negocio: 'Estudio Alfa', oferta: 'x', llamada: 'y' })
  assert.equal(real.negocio, 'Estudio Alfa')
  assert.equal(real.oferta, 'x')
  assert.equal(real.llamada, 'y')
})

test('la plantilla no introduce enlaces, precios ni pagos por su cuenta', () => {
  const b = detectarBloqueos(renderizarPlantilla(VACIOS))
  assert.deepEqual(b, { precio: false, enlace: false, pago: false })
  // Con datos completos solo puede aparecer el enlace de agenda del tenant.
  const urls = renderizarPlantilla(A).match(/https?:\/\/\S+/g) ?? []
  assert.deepEqual(urls, [A.enlaceAgenda])
})

test('la plantilla no ordena ocultar que es una IA y manda traspasar si preguntan', () => {
  const t = renderizarPlantilla(A)
  assert.ok(!/nunca.{0,60}(reveles|digas|dices|admitas).{0,60}(ia\b|bot|asistente)/i.test(t))
  assert.ok(!/quit[aá]ndole importancia/i.test(t))
  assert.match(t, /TRASPASO/)
})

test('config: oferta, avatar y llamada se leen con tope (300/300/200) y se persisten; vacíos quedan sin definir', () => {
  const g = leerConfigAgente({ oferta: 'x'.repeat(400), avatar: 'y'.repeat(400), llamada: 'z'.repeat(300) }).guion
  assert.equal(g.oferta.length, 300)
  assert.equal(g.avatar.length, 300)
  assert.equal(g.llamada.length, 200)
  const ida = leerConfigAgente(aGuardable({ oferta: 'Oferta X', avatar: 'Avatar Y', llamada: 'Llamada Z' })).guion
  assert.deepEqual([ida.oferta, ida.avatar, ida.llamada], ['Oferta X', 'Avatar Y', 'Llamada Z'])
  const vacio = leerConfigAgente({ oferta: '   ', avatar: 5 }).guion
  assert.equal(vacio.oferta, undefined)
  assert.equal(vacio.avatar, undefined)
  assert.equal(vacio.llamada, undefined)
})
