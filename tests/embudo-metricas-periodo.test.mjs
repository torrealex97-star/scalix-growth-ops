import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

test('la analítica del embudo calcula los % del periodo con numerador y denominador reales', () => {
  const page = readFileSync('app/[tenant]/analitica/embudo/page.tsx', 'utf8')

  // Comparativa de equipo: los % salen de las mismas etapas del embudo y del periodo filtrado.
  assert.match(page, /const funnel = buildPeriodFunnel\(\[\], appts, pSales, true, range\)/)
  assert.match(page, /asistencia: funnel\.asistencia/)
  assert.match(page, /cierre: funnel\.cierre/)
  // Las tasas salen de la regla única: la página no divide asistencias entre agendas por su cuenta.
  assert.doesNotMatch(page, /liveSalesCalls \/ metrics\.bookedSalesCalls/)
  assert.doesNotMatch(page, /pct\((liveSC|closes|metrics\.closes|metrics\.liveSalesCalls),/)

  // Cada % del embudo sale de dividir las dos cifras que se ven (tests/metrics/embudo-ventas.test.mjs).
  assert.match(page, /pasosEmbudo\(\{/)
  assert.doesNotMatch(page, /conversion:/)
  // En los demás embudos, el % que pasa sale de los valores de las dos etapas.
  assert.match(readFileSync('components/os/ConnectedFunnel.tsx', 'utf8'), /actual\.value \/ previa\.value/)
  assert.doesNotMatch(page, /<ConnectedFunnel[\s\S]{0,120}activityOnly/)

  // Tres cierres, en el orden aprobado: asistidas, agendas y ofertas.
  const orden = ['Cierre sobre asistidas', 'Cierre sobre agendas', 'Cierre sobre ofertas'].map((t) => page.indexOf(t))
  assert.ok(orden[0] > 0 && orden[0] < orden[1] && orden[1] < orden[2], String(orden))
})

test('«Qué responde la gente» respeta el rango de fechas y la persona del filtro de la página', () => {
  const page = readFileSync('app/[tenant]/analitica/embudo/page.tsx', 'utf8')
  const panel = readFileSync('components/os/QualificationInsights.tsx', 'utf8')

  assert.match(page, /<QualificationInsights\s+desde=\{range\.from \? range\.from\.toISOString\(\) : null\}/)
  assert.match(page, /hasta=\{range\.to \? range\.to\.toISOString\(\) : null\}/)
  assert.match(page, /personId=\{personId !== 'all' \? personId : soloLoSuyo \? sesion\.userId : null\}/)

  // La consulta aplica el rango y la persona, pagina completo y no corta en 2.000 filas.
  assert.match(panel, /query = query\.gte\('appointment_datetime', desde\)/)
  assert.match(panel, /query = query\.lte\('appointment_datetime', hasta\)/)
  assert.match(panel, /query = query\.or\(`closer_id\.eq\.\$\{personId\},setter_id\.eq\.\$\{personId\}`\)/)
  assert.match(panel, /fetchAllRows<FilaCita>/)
  assert.doesNotMatch(panel, /\.limit\(2000\)/)

  // Lee también la cualificación ya fusionada y agrupa el resto para que los % sumen 100%.
  assert.match(panel, /qualification: r\.qualification \?\? null/)
  assert.match(panel, /Otros \(\$\{resto\.length\} opciones\)/)
})

test('el embudo conectado muestra siempre el % que pasa al siguiente paso, también en actividad del periodo', () => {
  const comp = readFileSync('components/os/ConnectedFunnel.tsx', 'utf8')
  // El % que pasa sale de los valores visibles; no depende de `activityOnly` ni de una conversión externa.
  assert.match(comp, /const pasan = \(i: number\)/)
  assert.match(comp, /actual\.value \/ previa\.value/)
  assert.match(comp, /\{pasan\(i\)\} pasan/)
  assert.match(comp, /text-3xs[^>]*>pasan</)
  assert.ok(!/activityOnly \|\| s\.conversion/.test(comp), 'el % que pasa no se oculta en actividad del periodo')
  assert.ok(!/conversion\?:/.test(comp), 'las etapas ya no necesitan conversión externa')
  assert.ok(!/caída/.test(comp), 'el porcentaje ya no se presenta como caída')
})

test('los KPIs de contacto y agenda comparan el mismo equipo: el filtro de persona va en los dos periodos', () => {
  const page = readFileSync('app/[tenant]/analitica/embudo/page.tsx', 'utf8')

  // Un contacto pertenece a la persona si alguna agenda o venta suya (de cualquier fecha) la tiene
  // como setter o closer: el equipo no cambia según la fecha en que se agendó o cerró.
  assert.match(page, /const personContacts = useMemo\(\(\) => \{/)
  assert.match(page, /if \(personId === 'all'\) return contacts/)
  assert.match(page, /for \(const a of appointments\)/)
  assert.match(page, /for \(const s of sales\)/)
  assert.match(page, /return contacts\.filter\(\(c\) => ids\.has\(c\.id\)\)/)

  // Periodo actual y periodo anterior usan la misma lista de contactos filtrada por persona.
  assert.match(
    page,
    /const monthContacts = useMemo\([\s\S]{0,160}personContacts\.filter\(\(c\) => inPeriod\(leadDate\(c\), range\)\)/
  )
  assert.match(
    page,
    /const prevContacts = useMemo\([\s\S]{0,200}hayPeriodoAnterior \? personContacts\.filter\(\(c\) => inPeriod\(leadDate\(c\), prevRange\)\) : \[\]/
  )
  assert.doesNotMatch(page, /const monthContacts = useMemo\(\(\) => contacts\.filter/)
  assert.doesNotMatch(page, /const prevContacts = useMemo\(\s*\(\) => \(hayPeriodoAnterior \? contacts\.filter/)
})
