import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { actualizarLead } from '../lib/cold-calling/operaciones.ts'
import { ordenarLeadsDeLista } from '../lib/cold-calling/orden.ts'
import { pedirMas, sinRepetidos, tel9 } from '../lib/cold-calling/reparto.ts'
import { sbMemoria } from './fixtures/sb-memoria.mjs'

const T = 'tenant-a'
const unicos = {
  cold_calling_assignments: [['launch_id', 'contact_id']],
}
const LANZ = {
  id: 'L1',
  slug: 'l',
  label: 'Evento',
  fecha: '2026-11-20',
  estado: 'abierto',
  abierto: true,
  abiertoAt: '2026-11-01T00:00:00Z',
  cerradoAt: null,
}
const AJ = { tramos: [], tanda: 20, pedirMasSiQuedan: 10, objetivoConfirmados: null, guardado: true }

test('sin repetidos: mismos últimos 9 dígitos o mismo email, también contra lo ya repartido', () => {
  const c = (contactId, email, phone) => ({ contactId, email, phone })
  const r = sinRepetidos(
    [
      c('a', ' Uno@Ejemplo.com ', '+34 600 111 222'),
      c('b', 'uno@ejemplo.com', '611111111'),
      c('c', null, '600 111 222'),
      c('d', 'nuevo@ejemplo.com', '600 333 444'),
      c('e', 'asignado@ejemplo.com', '600 555 555'),
      c('f', 'otro@ejemplo.com', '+34 699 999 999'),
    ],
    10,
    { emails: ['ASIGNADO@ejemplo.com'], telefonos: ['699999999'] }
  )
  assert.deepEqual(
    r.map((x) => x.contactId),
    ['a', 'd']
  )
  assert.equal(tel9('+34 600 111 222'), '600111222')
})

test('repartir: no repite a la misma persona ya asignada ni dentro de la misma tanda', async () => {
  const apuntado = (i, contactId, email, phone, created) => ({
    id: `cl-${i}`,
    tenant_id: T,
    launch_id: 'L1',
    contact_id: contactId,
    created_at: created,
    contacts: { email, phone, qualification: null },
  })
  const { sb, datos } = sbMemoria(
    {
      contact_launches: [
        apuntado(1, 'c1', 'otro1@ejemplo.com', '+34 600 111 111', '2026-11-06T10:00:00Z'),
        apuntado(2, 'c2', ' Asignado@Ejemplo.com ', '600555111', '2026-11-06T09:00:00Z'),
        apuntado(3, 'c3', 'Persona@Ejemplo.com', '600 222 333', '2026-11-05T10:00:00Z'),
        apuntado(4, 'c4', 'otra4@ejemplo.com', '+34600222333', '2026-11-04T10:00:00Z'),
        apuntado(5, 'c6', ' persona@ejemplo.com ', '600999666', '2026-11-03T10:00:00Z'),
        apuntado(6, 'c5', 'unica@ejemplo.com', '600444555', '2026-11-02T10:00:00Z'),
        apuntado(7, 'c7', 'sintel@ejemplo.com', null, '2026-11-07T10:00:00Z'),
      ],
      cold_calling_assignments: [
        {
          id: 'prev',
          tenant_id: T,
          launch_id: 'L1',
          contact_id: 'c0',
          caller_id: 'bea',
          status: 'pendiente',
          contacts: { email: 'asignado@ejemplo.com', phone: '+34 600 111 111' },
        },
      ],
      cold_calling_events: [],
      appointments: [],
      sales: [],
    },
    { unicos }
  )

  const r = await pedirMas(sb, T, {
    launch: LANZ,
    callerId: 'ana',
    actorId: 'ana',
    ajustes: AJ,
    forzar: true,
    cantidad: 10,
  })
  assert.deepEqual(r, { asignados: 2, quedanEnBolsa: 0 })
  assert.deepEqual(
    datos.cold_calling_assignments.map((a) => a.contact_id),
    ['c0', 'c3', 'c5']
  )
  assert.equal(datos.cold_calling_events.filter((e) => e.tipo === 'asignado').length, 2)
})

function conLead() {
  return sbMemoria(
    {
      cold_calling_assignments: [
        {
          id: 'a1',
          tenant_id: T,
          launch_id: 'L1',
          contact_id: 'c1',
          caller_id: 'ana',
          status: 'pendiente',
          notes: null,
          recordatorio_at: null,
          intentos: 0,
          first_called_at: null,
          confirmed_at: null,
          updated_at: '2026-11-01T00:00:00.000Z',
        },
      ],
      cold_calling_events: [],
      sales: [],
    },
    { unicos }
  )
}

test('nota y estado en una sola petición: el reintento no suma otro intento ni otro evento', async () => {
  const { sb, datos } = conLead()
  const cambios = {
    assignmentId: 'a1',
    actorId: 'ana',
    esGestor: false,
    status: 'llamado',
    notes: ' Me lo piensa ',
    esperado: '2026-11-01T00:00:00.000Z',
  }
  const r = await actualizarLead(sb, T, cambios)
  assert.equal(r.status, 'llamado')
  assert.equal(r.notes, 'Me lo piensa')
  assert.equal(r.intentos, 1)
  assert.deepEqual(
    datos.cold_calling_events.map((e) => e.tipo),
    ['estado', 'nota']
  )

  // Reintento con el mismo cuerpo y el `esperado` ya viejo: no falla ni duplica.
  const r2 = await actualizarLead(sb, T, cambios)
  assert.equal(r2.status, 'llamado')
  assert.equal(r2.notes, 'Me lo piensa')
  assert.equal(r2.intentos, 1)
  assert.equal(datos.cold_calling_events.length, 2)
  assert.equal(datos.cold_calling_assignments[0].intentos, 1)

  // Mismo estado con nota nueva: solo se guarda la nota, sin otro intento.
  const r3 = await actualizarLead(sb, T, { ...cambios, notes: 'Otra nota', esperado: r2.updated_at })
  assert.equal(r3.intentos, 1)
  assert.equal(r3.notes, 'Otra nota')
  assert.deepEqual(
    datos.cold_calling_events.map((e) => e.tipo),
    ['estado', 'nota', 'nota']
  )

  // Un cambio real con versión vieja sigue dando 409.
  await assert.rejects(
    () => actualizarLead(sb, T, { ...cambios, status: 'confirmado', esperado: '2026-10-31T00:00:00.000Z' }),
    (e) => e.status === 409
  )
})

test('orden de la lista: estable y con desempate fijo', () => {
  const base = {
    status: 'llamado',
    recordatorioAt: null,
    quality: 7,
    assignedAt: '2026-11-02T10:00:00Z',
    nombre: 'Ana',
  }
  const leads = [
    { ...base, id: 'c' },
    { ...base, id: 'a' },
    { ...base, id: 'b' },
    { ...base, id: 'z', status: 'pendiente' },
    { ...base, id: 'y', recordatorioAt: '2026-11-01T10:00:00Z' },
    { ...base, id: 'x', quality: 9 },
  ]
  const ahora = Date.parse('2026-11-03T10:00:00Z')
  const orden = ordenarLeadsDeLista(leads, ahora).map((l) => l.id)
  assert.deepEqual(orden, ['y', 'z', 'x', 'a', 'b', 'c'])
  const alReves = [...leads].reverse()
  assert.deepEqual(
    ordenarLeadsDeLista(alReves, ahora).map((l) => l.id),
    orden
  )
})

test('pantallas de cold calling: móvil (44 px / 16 px) y nota + estado juntos', () => {
  const llamadas = readFileSync('app/[tenant]/llamadas/page.tsx', 'utf8')
  assert.match(llamadas, /min-h-11/)
  assert.match(llamadas, /text-base/)
  assert.match(llamadas, /ordenarLeadsDeLista/)
  assert.match(llamadas, /guardarConEstado/)
  assert.match(llamadas, /cambios\.notes = nota\.trim\(\) \|\| null/)
  assert.match(llamadas, /data-cc-estado/)
  const equipo = readFileSync('app/[tenant]/cold-calling/page.tsx', 'utf8')
  assert.match(equipo, /min-h-11/)
  assert.match(equipo, /text-base/)
})
