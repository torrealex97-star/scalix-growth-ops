import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// UN CONCEPTO, UN NOMBRE EN PANTALLA.
//
// La auditoría de vocabulario encontró el mismo concepto pintado con dos o tres nombres en
// pantallas distintas (o en la misma tabla). Esto fija la elección y falla si un literal viejo
// vuelve a entrar en una etiqueta que ve el usuario.
//
// Las rutas y las columnas de la base de datos NO se renombran: `afiliados`, `affiliate_id` y
// `no_show` son identificadores, no copy. Solo cambia lo que se lee en pantalla.

const leer = (ruta) => readFileSync(ruta, 'utf8')

const PANTALLA = {
  metricasAgendas: 'components/appointments/AgendasMetricsView.tsx',
  adsFunnel: 'components/os/AdsFunnelPanel.tsx',
  cohortes: 'app/[tenant]/funnels/page.tsx',
  biblioteca: 'app/[tenant]/recursos/biblioteca/page.tsx',
  cabecera: 'components/os/Header.tsx',
  timeline: 'lib/contact-timeline.ts',
  registroIa: 'lib/ai/metrics/registry.ts',
  embudo: 'app/[tenant]/analitica/embudo/page.tsx',
  unitEconomics: 'app/[tenant]/unit-economics/page.tsx',
  atribucionIngresos: 'components/os/RevenueAttributionView.tsx',
  marcado: 'lib/agenda/marcado.ts',
  nav: 'lib/nav.ts',
  ventasLayout: 'app/[tenant]/ventas/layout.tsx',
  ventaDetalle: 'app/[tenant]/ventas/registro/[id]/page.tsx',
  contactoTimeline: 'app/[tenant]/crm/contactos/[id]/page.tsx',
  comisiones: 'app/[tenant]/comisiones/page.tsx',
  cola: 'components/commissions/CommissionControlCenter.tsx',
  departamento: 'components/os/DepartmentDashboard.tsx',
  auditoria: 'app/[tenant]/audit/page.tsx',
}

test('el importe vendido se llama «Facturación» en toda la app', () => {
  const agendas = leer(PANTALLA.metricasAgendas)
  assert.doesNotMatch(agendas, />Ingresos</, 'la tabla de closers vuelve a decir «Ingresos»')
  assert.match(agendas, />Facturación</)
  const unit = leer(PANTALLA.unitEconomics)
  assert.doesNotMatch(unit, />Revenue</, 'la tabla de canales vuelve a decir «Revenue»')
  assert.match(unit, />Facturación</)
})

test('la cita se llama «Agenda» y la inasistencia «No se presentó»', () => {
  const timeline = leer(PANTALLA.timeline)
  assert.doesNotMatch(timeline, /'Cita /, 'vuelve el estado «Cita …»')
  assert.doesNotMatch(timeline, /Reunión completada/)
  assert.match(timeline, /Agenda agendada/)
  assert.match(timeline, /No se presentó/)

  for (const ruta of [PANTALLA.biblioteca, PANTALLA.marcado]) {
    assert.doesNotMatch(leer(ruta), /'No[- ]?show'/, `${ruta} vuelve a decir «No show»`)
    assert.match(leer(ruta), /No se presentó/, `${ruta} debe decir «No se presentó»`)
  }
  assert.doesNotMatch(leer(PANTALLA.cabecera), /Ausencia registrada/)
  assert.doesNotMatch(leer(PANTALLA.atribucionIngresos), />No-show</)
})

test('la asistencia se llama «Asistencias» en el embudo y en las tablas', () => {
  assert.doesNotMatch(leer(PANTALLA.metricasAgendas), /Llamadas atendidas/)
  assert.doesNotMatch(leer(PANTALLA.adsFunnel), /show up/)
  assert.doesNotMatch(leer(PANTALLA.cohortes), /Con llamada celebrada/)
  assert.doesNotMatch(leer(PANTALLA.embudo), /Llamadas atendidas/)
  assert.match(leer('lib/metrics/embudo-ventas.ts'), /'Asistencias'/)
  assert.match(leer('lib/metrics/evolucion-ventas.ts'), /'Asistencias'/)
})

test('el cierre de una venta se llama «Cierres», no «Ventas nuevas»', () => {
  assert.doesNotMatch(leer(PANTALLA.embudo), /Ventas nuevas/)
  assert.doesNotMatch(leer(PANTALLA.unitEconomics), /Ventas nuevas/)
  assert.match(leer(PANTALLA.embudo), /title="Cierres"/)
  assert.match(leer('lib/metrics/embudo-ventas.ts'), /'Cierres'/)
  assert.match(leer('lib/metrics/evolucion-ventas.ts'), /'Cierres'/)
})

test('el rol se llama «Colaboradora» en las etiquetas de pantalla', () => {
  for (const ruta of [PANTALLA.nav, PANTALLA.ventasLayout]) {
    assert.doesNotMatch(leer(ruta), /label: 'Colaboradores'/, `${ruta} vuelve a «Colaboradores»`)
  }
  assert.match(leer(PANTALLA.nav), /label: 'Colaboradoras'/)
  assert.doesNotMatch(leer(PANTALLA.contactoTimeline), /Colaborador \(afiliado\)/)
  assert.doesNotMatch(leer(PANTALLA.comisiones), /Tipo \/ afiliado/)
  assert.doesNotMatch(leer(PANTALLA.ventaDetalle), /Comision afiliado|Comisión afiliado|Sin afiliado/)
  assert.match(leer(PANTALLA.ventaDetalle), /Comisión colaboradora/)
})

test('los cobros se llaman «Cobros» en el menú, no «Pagos»', () => {
  assert.doesNotMatch(leer(PANTALLA.nav), /label: 'Pagos'/)
  assert.doesNotMatch(leer(PANTALLA.ventasLayout), /label: 'Pagos'/)
  assert.match(leer(PANTALLA.nav), /label: 'Cobros'/)
})

test('el estado vacío se dice «Sin datos»', () => {
  assert.doesNotMatch(leer(PANTALLA.departamento), /Sin registros para esta métrica/)
  assert.doesNotMatch(leer(PANTALLA.cola), /No hay datos para los filtros/)
  assert.doesNotMatch(leer(PANTALLA.auditoria), />Sin registros</)
})
