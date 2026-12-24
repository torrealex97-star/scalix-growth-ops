import test from 'node:test'
import assert from 'node:assert/strict'
import { hoyDeAlumno, sinEmpezar } from '../lib/students/hoy.ts'
import { validarValoracion } from '../lib/students/valoracion.ts'
import {
  asegurarFicha,
  asegurarFichaSinBloquear,
  fichaDeVenta,
  ventaNecesitaFicha,
} from '../lib/students/fichas-auto.ts'
import { construirMensajeReactivacion, PLANTILLAS_ALUMNO, secuenciaReactivacion } from '../lib/students/seguimiento.ts'

const ahora = new Date('2026-12-24T12:00:00Z')
const base = {
  seguimiento: 'leido',
  estadoVenta: 'active',
  fechaVenta: '2026-10-01',
  onboarded: true,
  terminado: false,
  sesionOnboarding: null,
  diasParaAcabar: 200,
  promesa: null,
  motivos: [],
  contactos: [],
  ahora,
}
const hoy = (x = {}) => hoyDeAlumno({ ...base, ...x })
const parado = { clave: 'sin_avanzar', dias: 21, detalle: '21 días sin avanzar' }
const toque = (dia, extra = {}) => ({
  template_key: 'seguimiento',
  outcome: 'enviado',
  contacted_at: `2026-12-${dia}T10:00:00Z`,
  ...extra,
})

test('si no se pudo leer el seguimiento no se inventa ninguna alerta', () => {
  const peor = { onboarded: false, fechaVenta: '2026-10-01', diasParaAcabar: 5, motivos: [parado] }
  assert.equal(hoy(peor).pendiente, true)
  for (const [seguimiento, texto] of [
    ['ilegible', 'Sin datos'],
    ['leyendo', 'Leyendo…'],
  ])
    assert.deepEqual([hoy({ ...peor, seguimiento }).texto, hoy({ ...peor, seguimiento }).pendiente], [texto, false])
  assert.equal(hoy({ seguimiento: 'ilegible', estadoVenta: 'refunded' }).grupo, 'baja')
})

test('cada alumno tiene un motivo y una acción; sin dato no hay alerta', () => {
  assert.deepEqual([hoy().texto, hoy().pendiente], ['Al día', false])
  const nuevo = hoy({ onboarded: false, fechaVenta: '2026-12-20' })
  assert.deepEqual([nuevo.texto, nuevo.accion, nuevo.plantilla], ['4 días sin empezar', 'escribir', 'onboarding'])
  assert.equal(hoy({ onboarded: false, fechaVenta: '2026-12-24' }).pendiente, false)
  assert.equal(hoy({ onboarded: false, sesionOnboarding: '2026-12-28T10:00:00Z' }).texto, 'Onboarding agendado')
  assert.equal(hoy({ onboarded: false, sesionOnboarding: '2026-12-01T10:00:00Z' }).pendiente, true)
  assert.equal(hoy({ motivos: [parado] }).texto, '21 días en el mismo paso')
  assert.deepEqual(
    [hoy({ diasParaAcabar: 12 }).texto, hoy({ diasParaAcabar: 12 }).accion],
    ['Acaba en 12 días', 'renovar']
  )
  assert.equal(hoy({ diasParaAcabar: -1 }).texto, 'Acabó hace 1 día')
  assert.equal(hoy({ diasParaAcabar: null }).pendiente, false)
})

test('quien terminó pide testimonio una vez, y no a quien no cumplió la promesa', () => {
  const fin = hoy({ terminado: true, diasParaAcabar: -30 })
  assert.deepEqual([fin.accion, fin.grupo, fin.pendiente], ['testimonio', 'terminado', true])
  assert.equal(hoy({ terminado: true, promesa: 'no' }).pendiente, false)
  assert.equal(hoy({ terminado: true, contactos: [toque('01', { template_key: 'testimonio' })] }).pendiente, false)
})

test('recién escrito sale de la lista; la deuda no se esconde; una baja no se persigue', () => {
  assert.equal(hoy({ motivos: [parado], contactos: [toque('23')] }).pendiente, false)
  assert.equal(hoy({ motivos: [parado], contactos: [toque('10'), toque('20')] }).pendiente, true)
  assert.equal(hoy({ motivos: [parado], contactos: [toque('01', { outcome: 'no_interesado' })] }).pendiente, false)
  const debe = hoy({ motivos: [parado, { clave: 'impago', detalle: '' }], contactos: [toque('24')] })
  assert.deepEqual([debe.texto, debe.accion, debe.pendiente], ['Cuota vencida', 'ficha', true])
  for (const estadoVenta of ['refunded', 'chargeback', 'cancelled']) {
    assert.equal(hoy({ estadoVenta, onboarded: false }).grupo, 'baja')
    assert.equal(sinEmpezar({ ...base, estadoVenta, onboarded: false }), false)
  }
})

test('valoración: solo sus cuatro campos, con valores válidos; null borra', () => {
  assert.deepEqual(validarValoracion({ nps: 0, email: 'x' }).data, { nps: 0 })
  assert.deepEqual(validarValoracion({ engagement_score: null }).data, { engagement_score: null })
  for (const malo of [{}, null, { email: 'x' }, { nps: 11 }, { nps: 7.5 }, { nps: '8' }, { ttfv_date: '2026-02-30' }])
    assert.equal(validarValoracion(malo).ok, false, JSON.stringify(malo))
  assert.equal(validarValoracion({ ttfv_date: '2026-02-28', promise_fulfilled: 'si' }).ok, true)
})

const venta = {
  id: 'v1',
  status: 'active',
  sale_date: '2026-12-01',
  onboarding_date: null,
  products: { name: ' Programa ' },
  payment_plans: { method: 'full' },
}

test('ficha automática: ni reservas ni bajas, con los datos de la venta', () => {
  assert.equal(ventaNecesitaFicha(venta), true)
  assert.equal(ventaNecesitaFicha({ ...venta, payment_plans: [{ method: 'reserva' }] }), false)
  assert.equal(ventaNecesitaFicha({ ...venta, products: null }), false)
  for (const status of ['cancelled', 'refunded', 'chargeback', null])
    assert.equal(ventaNecesitaFicha({ ...venta, status }), false)
  const f = fichaDeVenta({ ...venta, onboarding_date: '2026-12-05T00:00:00Z' }, 't1', 'u1')
  assert.deepEqual([f.program_name, f.start_date, f.tenant_id], ['Programa', '2026-12-05', 't1'])
})

function sbFalso({ venta: v, errorAlta = null }) {
  const filtros = []
  let opciones = null
  const sb = {
    from: (tabla) => {
      const q = {
        select: () => q,
        eq: (c, x) => (filtros.push([tabla, c, x]), q),
        upsert: (_f, o) => (
          (opciones = o),
          { select: async () => ({ data: errorAlta ? null : [], error: errorAlta }) }
        ),
        maybeSingle: async () => ({ data: tabla === 'sales' ? v : { id: 'f1' }, error: null }),
      }
      return q
    },
  }
  return { sb, filtros, opciones: () => opciones }
}

test('ficha automática: no pisa una existente, filtra por subcuenta y nunca tumba la venta', async () => {
  const f = sbFalso({ venta })
  assert.deepEqual(await asegurarFicha(f.sb, 't1', 'v1', 'u1'), { ok: true, formationId: 'f1' })
  assert.deepEqual(f.opciones(), { onConflict: 'tenant_id,sale_id', ignoreDuplicates: true })
  for (const tabla of ['sales', 'student_formations'])
    assert.ok(f.filtros.some(([t, c, x]) => t === tabla && c === 'tenant_id' && x === 't1'))
  const original = console.error
  console.error = () => {}
  try {
    await asegurarFichaSinBloquear(sbFalso({ venta, errorAlta: { message: 'x' } }).sb, 't1', 'v1', 'u1')
    await asegurarFichaSinBloquear({ from: () => assert.fail('red') }, 't1', 'v1', 'u1')
  } finally {
    console.error = original
  }
})

test('los mensajes de momento no gastan la secuencia de reactivación', () => {
  for (const p of PLANTILLAS_ALUMNO) {
    const texto = construirMensajeReactivacion(p.clave, { nombre: 'Ana', formacion: 'Programa' })
    assert.doesNotMatch(texto, /\{\{|undefined/)
  }
  const s = secuenciaReactivacion([toque('20', { template_key: 'renovacion', outcome: 'no_interesado' })])
  assert.deepEqual([s.estado, s.plantilla], ['activa', 'primer_contacto'])
})
