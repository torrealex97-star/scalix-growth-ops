// FASE 6: abrir cada etapa del embudo de Ads (Agendas, Asistencias y Cierres) muestra los
// contactos que la componen. El cruce es el mismo que el de la sincronización de Meta, para que
// el total de la lista coincida con la cifra de la etapa.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { contactosDeEtapa } from '../../lib/ads/etapas-contactos.ts'

const leer = (ruta) => readFileSync(ruta, 'utf8')

const campana = { id: 'camp-a', externalId: '120252786405750750', name: 'Captación' }
const campanaOtra = { id: 'camp-b', externalId: '120252786405750999', name: 'Retargeting' }

const attributions = [
  // c1: coincide por nombre de campaña.
  { contact_id: 'c1', utm_source: 'facebook', utm_campaign: 'Captación' },
  // c2: coincide por id de Meta en utm_source (aunque el nombre no case).
  { contact_id: 'c2', utm_source: '120252786405750750', utm_campaign: 'Renombrada' },
  // c3: no es Meta.
  { contact_id: 'c3', utm_source: 'google', utm_campaign: 'Captación' },
  // c4: es de otra campaña.
  { contact_id: 'c4', utm_source: 'facebook', utm_campaign: 'Retargeting' },
]

const citas = [
  { contact_id: 'c1', status: 'show', appointment_datetime: '2026-10-02T10:00:00Z' },
  { contact_id: 'c1', status: 'completed', appointment_datetime: '2026-10-01T10:00:00Z' },
  { contact_id: 'c2', status: 'pending', appointment_datetime: '2026-10-03T10:00:00Z' },
  { contact_id: 'c3', status: 'show', appointment_datetime: '2026-10-04T10:00:00Z' },
  { contact_id: 'c4', status: 'show', appointment_datetime: '2026-10-05T10:00:00Z' },
]

const ventas = [
  { contact_id: 'c1', status: 'active', sale_date: '2026-10-10', gross_amount: 1200 },
  { contact_id: 'c1', status: 'refunded', sale_date: '2026-10-11', gross_amount: 300 },
  { contact_id: 'c2', status: 'partial_refund', sale_date: '2026-10-12', gross_amount: 500 },
  { contact_id: 'c3', status: 'active', sale_date: '2026-10-13', gross_amount: 900 },
  { contact_id: 'c4', status: 'active', sale_date: '2026-10-14', gross_amount: 900 },
]

const base = { campanas: [campana], attributions, citas, ventas }

test('agendas: todas las citas de los contactos atribuidos a las campañas elegidas', () => {
  const filas = contactosDeEtapa({ ...base, etapa: 'agendas' })
  assert.deepEqual(
    filas.map((f) => f.contact_id).sort(),
    ['c1', 'c1', 'c2'],
    'c3 (no Meta) y c4 (otra campaña) quedan fuera'
  )
  assert.equal(filas[0].fecha, '2026-10-03T10:00:00Z', 'ordenadas de más reciente a más antigua')
})

test('asistencias: solo citas con estado de asistencia (show/completed)', () => {
  const filas = contactosDeEtapa({ ...base, etapa: 'asistencias' })
  assert.equal(filas.length, 2)
  assert.ok(filas.every((f) => f.contact_id === 'c1'))
  assert.match(filas[0].detalle, /Agenda · (show|completed)/)
})

test('cierres: solo ventas activas o con reembolso parcial de los contactos atribuidos', () => {
  const filas = contactosDeEtapa({ ...base, etapa: 'cierres' })
  assert.deepEqual(
    filas.map((f) => f.contact_id),
    ['c2', 'c1']
  )
  assert.match(filas[0].detalle, /^Venta · 500,00\s?€$/)
  assert.match(filas[1].detalle, /^Venta · 1[.,]?200,00\s?€$/)
})

test('sin campañas elegidas no hay contactos', () => {
  assert.deepEqual(contactosDeEtapa({ ...base, campanas: [], etapa: 'agendas' }), [])
  assert.deepEqual(contactosDeEtapa({ ...base, campanas: [campanaOtra], etapa: 'agendas' }).length, 1)
})

test('la ruta valida sesión, rol, etapa y campañas, y lee con el mismo cruce que el sync', () => {
  const route = leer('app/api/[tenant]/evergreen/meta/campaign-contacts/route.ts')
  assert.match(route, /requireTenant\(tenant\)/)
  assert.match(route, /ALLOWED_ROLES/)
  assert.match(route, /etapa no válida/)
  assert.match(route, /Campañas no válidas/)
  assert.match(route, /\.eq\('tenant_id', t\.tenantId\)\s*\n\s*\.in\('id', ids\)/)
  assert.match(route, /contactosDeEtapa\(/)
  assert.match(route, /truncated: todas\.length > MAX_FILAS/)
})

test('el embudo de Ads abre las tres etapas con contactos en un diálogo', () => {
  const panel = leer('components/os/AdsFunnelPanel.tsx')
  assert.match(panel, /useState<EtapaContactos \| null>\(null\)/)
  assert.match(panel, /abrirEtapa\('agendas', f\.agendas\)/)
  assert.match(panel, /abrirEtapa\('asistencias', f\.llamadas\)/)
  assert.match(panel, /abrirEtapa\('cierres', f\.cierres\)/)
  assert.match(panel, /\/api\/\$\{tenant\}\/evergreen\/meta\/campaign-contacts\?\$\{q\}/)
  assert.match(panel, /DialogTitle/)
  assert.match(panel, /href=\{`\/\$\{tenant\}\/crm\/contactos\/\$\{c\.contactId\}`\}/)
})
