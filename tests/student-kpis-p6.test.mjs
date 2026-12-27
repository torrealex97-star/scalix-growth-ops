import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  CONECTORES_ORIGEN,
  COLUMNAS_CSV_KPIS,
  ETIQUETAS_ESTADO_CONECTOR,
  PRIORIDAD_CONECTORES_DEFECTO,
  calcularKpisCohortes,
  conectoresDePanel,
  construirCsvKpis,
  estadoConectorOrigen,
  ordenarConectores,
  validarPrioridadConectores,
} from '../lib/students/kpis.ts'

const leer = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const AHORA = new Date('2026-12-22T12:00:00.000Z')

const formacionBase = (extra = {}) => ({
  id: 'f1',
  created_at: '2026-12-20T10:00:00.000Z',
  start_date: '2026-12-20',
  access_url: 'https://example.test/hub/f1',
  access_active: true,
  hub_first_view_at: null,
  hub_last_view_at: null,
  hub_tracking_since: null,
  ...extra,
})

const alumnoBase = (extra = {}) => ({
  formationId: 'f1',
  programa: 'Programa X',
  cohorte: 'Enero',
  formacion: formacionBase(),
  paso: null,
  progresoMovedAt: null,
  hitos: [],
  impago: false,
  ingreso: null,
  nps: null,
  reactivado: false,
  ...extra,
})

test('P6 KPIs por cohorte: agrupa, calcula con base real y usa null si no hay base', () => {
  const alumnos = [
    alumnoBase({
      formationId: 'f1',
      formacion: formacionBase({
        id: 'f1',
        hub_first_view_at: '2026-12-21T10:00:00.000Z',
        hub_last_view_at: '2026-12-21T10:00:00.000Z',
        hub_tracking_since: '2026-12-20T10:00:00.000Z',
      }),
      hitos: [{ milestone: 'primer_modulo', achieved_at: '2026-12-21T10:00:00.000Z' }],
      impago: false,
      ingreso: 100.5,
      nps: 10,
      // No está en riesgo: su reactivación no cuenta para la tasa de recuperación.
      reactivado: true,
    }),
    alumnoBase({
      formationId: 'f2',
      // Venta antigua sin avances ni hub: dispara la alerta de seguimiento de P2.
      formacion: formacionBase({
        id: 'f2',
        created_at: '2026-11-20T10:00:00.000Z',
        start_date: '2026-11-20',
        access_url: 'https://example.test/hub/f2',
      }),
      hitos: [],
      impago: false,
      ingreso: '200.5',
      nps: 6,
      reactivado: true,
    }),
    // Otra cohorte sin acceso, sin riesgo, sin reseñas ni valoraciones ni NPS ni importe.
    alumnoBase({
      formationId: 'f3',
      programa: 'Programa Y',
      cohorte: null,
      formacion: formacionBase({
        id: 'f3',
        access_url: null,
        access_active: false,
      }),
      ingreso: null,
    }),
  ]

  const filas = calcularKpisCohortes({
    ahora: AHORA,
    alumnos,
    resenas: [
      { formationId: 'f1', status: 'aprobada', rating: 5 },
      { formationId: 'f2', status: 'solicitada', rating: null },
    ],
    valoraciones: [
      { formationId: 'f1', classRating: 5, teacherRating: 4 },
      { formationId: 'f2', classRating: 3, teacherRating: null },
    ],
    referidos: [
      { formationId: 'f1', status: 'pagado' },
      { formationId: 'f2', status: 'registrado' },
    ],
  })

  assert.equal(filas.length, 2)
  const x = filas.find((f) => f.programa === 'Programa X')
  assert.ok(x)
  assert.equal(x.cohorte, 'Enero')
  assert.equal(x.alumnos, 2)
  assert.equal(x.con_acceso, 2)
  assert.equal(x.activados, 1)
  assert.equal(x.activacion, 50)
  assert.equal(x.con_avance, 1)
  assert.equal(x.avance, 50)
  assert.equal(x.exitos, 0)
  assert.equal(x.exito, 0)
  assert.equal(x.en_riesgo, 1)
  assert.equal(x.riesgo, 50)
  assert.equal(x.recuperados, 1)
  assert.equal(x.recuperacion, 100)
  assert.equal(x.resenas_recibidas, 1)
  assert.equal(x.satisfaccion, 5)
  // NPS clásico con 10 (promotor) y 6 (detractor): (1 - 1) / 2 × 100 = 0, no null.
  assert.equal(x.nps, 0)
  assert.equal(x.nps_respuestas, 2)
  assert.equal(x.calidad_clases, 4)
  assert.equal(x.valoraciones_clases, 2)
  assert.equal(x.calidad_profesores, 4)
  assert.equal(x.valoraciones_profesores, 1)
  assert.equal(x.referidos_registrados, 2)
  assert.equal(x.referidos_activos, 1)
  assert.equal(x.referidos_pagados, 1)
  assert.equal(x.ingresos, 301)
  assert.equal(x.con_base_48h, 2)
  assert.equal(x.activados_48h, 1)
  assert.equal(x.activacion_48h, 50)
  assert.equal(x.con_base_7d, 1, 'solo la ficha antigua tiene 7 días cumplidos')
  assert.equal(x.activados_7d, 0)
  assert.equal(x.activacion_7d, 0, 'con base madura y cero activados el cero es real')

  const y = filas.find((f) => f.programa === 'Programa Y')
  assert.ok(y)
  assert.equal(y.cohorte, null)
  assert.equal(y.alumnos, 1)
  assert.equal(y.con_acceso, 0)
  assert.equal(y.activacion, null, 'sin alumnos con acceso no hay porcentaje')
  assert.equal(y.con_base_48h, 0)
  assert.equal(y.activacion_48h, null, 'sin base madura no hay activación a 48 h')
  assert.equal(y.con_base_7d, 0)
  assert.equal(y.activacion_7d, null, 'sin base madura no hay activación a 7 días')
  assert.equal(y.avance, 0)
  assert.equal(y.exito, 0)
  assert.equal(y.riesgo, 0)
  assert.equal(y.en_riesgo, 0)
  assert.equal(y.recuperacion, null, 'sin alumnos en riesgo no hay porcentaje de recuperación')
  assert.equal(y.satisfaccion, null, 'sin reseñas valoradas no hay media')
  assert.equal(y.resenas_recibidas, 0)
  assert.equal(y.nps, null)
  assert.equal(y.nps_respuestas, 0)
  assert.equal(y.calidad_clases, null)
  assert.equal(y.valoraciones_clases, 0)
  assert.equal(y.calidad_profesores, null)
  assert.equal(y.valoraciones_profesores, 0)
  assert.equal(y.referidos_registrados, 0)
  assert.equal(y.ingresos, null, 'sin importe fiable no hay ingresos')
})

test('P6 KPIs: activación a 48 h y 7 días usa los hitos del hub y deja «Sin datos» sin base madura', () => {
  const ahora = new Date('2026-12-22T12:00:00.000Z')
  const vieja = (id, extra = {}) =>
    formacionBase({ id, start_date: '2026-12-10', created_at: '2026-12-10T09:00:00.000Z', ...extra })
  const filas = calcularKpisCohortes({
    ahora,
    alumnos: [
      alumnoBase({
        formationId: 'a',
        cohorte: 'Vieja',
        formacion: vieja('a'),
        hitos: [{ milestone: 'primer_modulo', achieved_at: '2026-12-11T08:00:00.000Z' }],
      }),
      alumnoBase({
        formationId: 'b',
        cohorte: 'Vieja',
        formacion: vieja('b', { hub_first_view_at: '2026-12-18T08:00:00.000Z' }),
      }),
      alumnoBase({ formationId: 'c', cohorte: 'Vieja', formacion: vieja('c') }),
      // Activa en el día 5: fuera de 48 h, dentro de los 7 días.
      alumnoBase({
        formationId: 'f',
        cohorte: 'Vieja',
        formacion: vieja('f', { hub_first_view_at: '2026-12-15T08:00:00.000Z' }),
      }),
      // Con hito pero sin enlace de acceso: cuenta como acceso y como activación.
      alumnoBase({
        formationId: 'g',
        cohorte: 'Solo hito',
        formacion: formacionBase({
          id: 'g',
          start_date: '2026-12-10',
          created_at: '2026-12-10T09:00:00.000Z',
          access_url: null,
          access_active: false,
        }),
        hitos: [{ milestone: 'primer_modulo', achieved_at: '2026-12-11T08:00:00.000Z' }],
      }),
      alumnoBase({
        formationId: 'd',
        cohorte: 'Reciente',
        formacion: formacionBase({
          id: 'd',
          start_date: '2026-12-21',
          created_at: '2026-12-21T00:00:00.000Z',
        }),
      }),
      alumnoBase({
        formationId: 'e',
        cohorte: 'Media',
        formacion: formacionBase({
          id: 'e',
          start_date: '2026-12-20',
          created_at: '2026-12-20T00:00:00.000Z',
        }),
        hitos: [{ milestone: 'primera_conexion', achieved_at: '2026-12-20T10:00:00.000Z' }],
      }),
    ],
    resenas: [],
    valoraciones: [],
    referidos: [],
  })

  const v = filas.find((f) => f.cohorte === 'Vieja')
  assert.equal(v.con_base_48h, 4)
  assert.equal(v.activados_48h, 1, 'solo la activación dentro de 48 h')
  assert.equal(v.activacion_48h, 25)
  assert.equal(v.con_base_7d, 4)
  assert.equal(v.activados_7d, 2, 'incluye la activación del día 5 y excluye la del día 8')
  assert.equal(v.activacion_7d, 50)

  const h = filas.find((f) => f.cohorte === 'Solo hito')
  assert.equal(h.con_acceso, 1)
  assert.equal(h.con_base_48h, 1)
  assert.equal(h.activados_48h, 1)
  assert.equal(h.activacion_48h, 100)

  const m = filas.find((f) => f.cohorte === 'Media')
  assert.equal(m.con_base_48h, 1)
  assert.equal(m.activados_48h, 1)
  assert.equal(m.activacion_48h, 100)
  assert.equal(m.con_base_7d, 0)
  assert.equal(m.activados_7d, 0)
  assert.equal(m.activacion_7d, null, 'cohorte de 60 h: aún no hay base de 7 días')

  const r = filas.find((f) => f.cohorte === 'Reciente')
  assert.equal(r.con_base_48h, 0)
  assert.equal(r.activados_48h, 0)
  assert.equal(r.activacion_48h, null, 'cohorte de 36 h: aún no hay base de 48 h')
  assert.equal(r.con_base_7d, 0)
  assert.equal(r.activacion_7d, null)

  const csv = construirCsvKpis(filas)
  const lineas = csv.slice(1).split('\n')
  assert.equal(lineas[0], COLUMNAS_CSV_KPIS.join(';'))
  const idx = (col) => COLUMNAS_CSV_KPIS.indexOf(col)
  assert.ok(idx('activacion_48h_pct') >= 0)
  assert.ok(idx('activacion_7d_pct') >= 0)
  const celdasMedia = lineas.find((l) => l.includes(';Media;')).split(';')
  assert.equal(celdasMedia[idx('con_base_48h')], '1')
  assert.equal(celdasMedia[idx('activados_48h')], '1')
  assert.equal(celdasMedia[idx('activacion_48h_pct')], '100')
  assert.equal(celdasMedia[idx('con_base_7d')], '0')
  assert.equal(celdasMedia[idx('activacion_7d_pct')], '', 'sin base => celda vacía, no 0')
  const celdasReciente = lineas.find((l) => l.includes(';Reciente;')).split(';')
  assert.equal(celdasReciente[idx('activacion_48h_pct')], '')
  assert.equal(celdasReciente[idx('activacion_7d_pct')], '')
})

test('P6 KPIs: quien abrió el hub cuenta como acceso aunque luego se quite el enlace (activación nunca supera 100 %)', () => {
  const filas = calcularKpisCohortes({
    ahora: AHORA,
    alumnos: [
      alumnoBase({
        formationId: 'h1',
        formacion: formacionBase({
          id: 'h1',
          access_url: null,
          access_active: false,
          hub_first_view_at: '2026-12-21T10:00:00.000Z',
          hub_last_view_at: '2026-12-21T10:00:00.000Z',
        }),
      }),
    ],
    resenas: [],
    valoraciones: [],
    referidos: [],
  })
  assert.equal(filas[0].con_acceso, 1)
  assert.equal(filas[0].activados, 1)
  assert.equal(filas[0].activacion, 100)
})

test('P6 KPIs: el éxito y el riesgo respetan las reglas de P2 (etapa terminal e impago)', () => {
  const filas = calcularKpisCohortes({
    ahora: AHORA,
    alumnos: [
      alumnoBase({
        formationId: 'e1',
        paso: { id: 'p1', name: 'Graduado', category: null, is_terminal: true },
        impago: true,
      }),
      alumnoBase({
        formationId: 'e2',
        hitos: [{ milestone: 'primer_resultado', achieved_at: '2026-12-21T10:00:00.000Z' }],
        impago: false,
      }),
    ],
    resenas: [],
    valoraciones: [],
    referidos: [],
  })
  const f = filas[0]
  assert.equal(f.alumnos, 2)
  // e1 tiene éxito por etapa terminal pero también está en riesgo por impago: las dos cosas son ciertas.
  assert.equal(f.exitos, 2)
  assert.equal(f.exito, 100)
  assert.equal(f.en_riesgo, 1)
  assert.equal(f.riesgo, 50)
  assert.equal(f.con_avance, 1)
  assert.equal(f.avance, 50)
})

test('P6 KPIs: un alumno con venta cancelada no se incluye (lo filtra el servidor)', async () => {
  const servidor = await leer('lib/students/kpis-servidor.ts')
  assert.match(servidor, /if \(!venta \|\| venta\.status === 'cancelled'\) continue/)
  assert.match(servidor, /getTenantConfigWithFallback\(tenantId\)/)
  // Nunca se devuelve el objeto de configuración con secretos.
  assert.doesNotMatch(servidor, /cfg:\s*config\.cfg|return\s*\{[^}]*cfg:/)
  assert.match(servidor, /'student_source_connectors'/)
  assert.match(servidor, /\.eq\('tenant_id', tenantId\)/)
})

test('P6 CSV: BOM, separador ;, cabecera, celdas vacías sin base y escape de fórmulas', () => {
  const filas = calcularKpisCohortes({
    ahora: AHORA,
    alumnos: [
      alumnoBase({
        formationId: 'f1',
        programa: '=Programa X',
        cohorte: null,
        formacion: formacionBase({ id: 'f1', access_url: null, access_active: false }),
        ingreso: 100,
      }),
      alumnoBase({
        formationId: 'f2',
        programa: 'Programa; "Especial"',
        cohorte: 'Enero',
        ingreso: 0,
      }),
    ],
    resenas: [],
    valoraciones: [],
    referidos: [],
  })
  const csv = construirCsvKpis(filas)
  assert.equal(csv.charCodeAt(0), 0xfeff, 'debe empezar con BOM para Excel')
  const lineas = csv.slice(1).split('\n')
  assert.equal(lineas.length, 3)
  assert.equal(lineas[0], COLUMNAS_CSV_KPIS.join(';'))
  const filaFormula = lineas.find((l) => l.startsWith(`'=Programa X;Sin cohorte;1;0;0;`))
  assert.ok(filaFormula, 'neutraliza fórmulas')
  const filaEspecial = lineas.find((l) => l.startsWith('"Programa; ""Especial"""'))
  assert.ok(filaEspecial, 'escapa punto y coma y comillas')
  const celdas = filaFormula.split(';')
  const idx = (col) => COLUMNAS_CSV_KPIS.indexOf(col)
  assert.equal(celdas[idx('activacion_pct')], '', 'sin base => celda vacía, no 0')
  assert.equal(celdas[idx('recuperacion_pct')], '', 'sin riesgo => celda vacía, no 0')
  assert.equal(celdas[idx('satisfaccion')], '', 'sin reseñas => celda vacía')
  assert.equal(celdas[idx('calidad_clases')], '', 'sin valoraciones => celda vacía')
  assert.equal(celdas[idx('nps')], '', 'sin NPS => celda vacía')
  assert.equal(celdas[idx('ingresos')], '100')
  assert.ok(csv.includes('programa;cohorte;alumnos;'))
  // Un cero real de ingresos sí se exporta como 0; solo el hueco queda vacío.
  assert.equal(filaEspecial.endsWith(';0'), true)
})

test('P6 conectores: prioridad válida, orden por defecto y estados honestos', () => {
  assert.deepEqual([...PRIORIDAD_CONECTORES_DEFECTO], ['ghl', 'hotmart', 'hubspot', 'skool', 'whop', 'propia', 'otra'])
  const ok = validarPrioridadConectores({
    prioridad: ['WHOP', ' ghl ', 'hotmart', 'hubspot', 'skool', 'propia', 'otra'],
  })
  assert.equal(ok.ok, true)
  assert.deepEqual(ok.data, ['whop', 'ghl', 'hotmart', 'hubspot', 'skool', 'propia', 'otra'])
  assert.equal(validarPrioridadConectores(['ghl', 'skool']).ok, false)
  assert.equal(
    validarPrioridadConectores({ prioridad: ['ghl', 'ghl', 'hotmart', 'hubspot', 'skool', 'propia', 'otra'] }).ok,
    false
  )
  assert.equal(
    validarPrioridadConectores({ prioridad: ['ghl', 'inventada', 'hotmart', 'hubspot', 'skool', 'propia', 'otra'] }).ok,
    false
  )
  assert.equal(validarPrioridadConectores(null).ok, false)
  assert.equal(
    validarPrioridadConectores(['whop', 'ghl', 'skool', 'propia', 'otra']).ok,
    false,
    'solo acepta { prioridad }'
  )

  assert.deepEqual(ordenarConectores([{ platform: 'whop', priority: 1 }]), [
    'whop',
    'ghl',
    'hotmart',
    'hubspot',
    'skool',
    'propia',
    'otra',
  ])
  assert.deepEqual(
    ordenarConectores([
      { platform: 'otra', priority: 2 },
      { platform: 'ghl', priority: 1 },
      { platform: 'inventada', priority: 0 },
      { platform: 'skool', priority: 99 },
    ]),
    ['ghl', 'otra', 'hotmart', 'hubspot', 'skool', 'whop', 'propia']
  )

  assert.equal(estadoConectorOrigen('ghl', new Set(['GHL_API_TOKEN', 'GHL_LOCATION_ID'])), 'conectado')
  assert.equal(estadoConectorOrigen('ghl', new Set(['GHL_API_TOKEN'])), 'incompleto')
  assert.equal(estadoConectorOrigen('ghl', new Set()), 'sin_conexion')
  assert.equal(estadoConectorOrigen('whop', new Set(['WHOP_API_KEY'])), 'credenciales')
  assert.equal(estadoConectorOrigen('skool', new Set(['SKOOL_API_KEY'])), 'credenciales')
  assert.equal(estadoConectorOrigen('propia', new Set(['GHL_API_TOKEN'])), 'manual')
  assert.equal(estadoConectorOrigen('otra', new Set()), 'manual')

  const panel = conectoresDePanel(
    ['whop', 'ghl', 'skool', 'propia', 'otra'],
    new Set(['WHOP_API_KEY', 'WHOP_WEBHOOK_SECRET', 'GHL_API_TOKEN']),
    { ghl: 3, skool: 1, whop: 2, propia: 0, otra: 0 }
  )
  assert.equal(panel.length, 5)
  assert.equal(panel[0].platform, 'whop')
  assert.equal(panel[0].prioridad, 1)
  assert.equal(panel[0].estado, 'credenciales')
  assert.equal(panel[0].estado_etiqueta, ETIQUETAS_ESTADO_CONECTOR.credenciales)
  assert.equal(panel[0].webhook_listo, true)
  assert.equal(panel[0].formaciones, 2)
  assert.equal('claves_minimas' in panel[0], false)
  assert.equal('webhook_path' in panel[0], false)
  assert.equal('modo' in panel[0], false)
  assert.equal(panel[1].platform, 'ghl')
  assert.equal(panel[1].estado, 'incompleto')
  assert.deepEqual(panel[1].claves_faltantes, ['GHL_LOCATION_ID'])
  assert.equal(panel[1].webhook_listo, false)
  assert.equal(panel[2].platform, 'skool')
  assert.equal(panel[2].estado, 'sin_conexion')
  assert.equal(panel[2].estado_etiqueta, 'Sin conexión')
  assert.equal(panel[2].webhook_listo, null)
  assert.equal(panel[3].platform, 'propia')
  assert.equal(panel[3].estado, 'manual')
  assert.equal(panel[3].webhook_listo, null)
  assert.equal(CONECTORES_ORIGEN.ghl.conContrato, true)
  assert.equal(CONECTORES_ORIGEN.skool.conContrato, false)
})

test('P6 API y UI: autorización, sin caché, CSV, Skeleton compartido y sin PII', async () => {
  const rutaPanel = await leer('app/api/[tenant]/evergreen/students/kpis/route.ts')
  const rutaCsv = await leer('app/api/[tenant]/evergreen/students/kpis/export/route.ts')
  const rutaConectores = await leer('app/api/[tenant]/evergreen/students/kpis/connectors/route.ts')
  for (const ruta of [rutaPanel, rutaCsv, rutaConectores]) {
    assert.match(ruta, /requireTenant\(tenant\)/)
    assert.match(ruta, /autorizaAlumnos\(sb, t\.role, t\.userId\)/)
    assert.match(ruta, /status: 403/)
  }
  assert.match(rutaPanel, /Cache-Control': 'no-store'/)
  assert.match(rutaCsv, /'Content-Type': 'text\/csv; charset=utf-8'/)
  assert.match(rutaCsv, /'Content-Disposition': `attachment; filename="\$\{nombreArchivo\}"`/)
  assert.match(rutaCsv, /kpis-cohortes-\$\{dia\}\.csv/)
  assert.match(rutaCsv, /construirCsvKpis\(filas\)/)
  assert.match(rutaCsv, /cargarPanelKpis\(sb, t\.tenantId\)/)
  assert.match(rutaConectores, /validarPrioridadConectores\(body\)/)
  assert.match(rutaConectores, /guardarPrioridadConectores\(sb, t\.tenantId, validado\.data\)/)

  const pagina = await leer('app/[tenant]/students/kpis/page.tsx')
  assert.match(pagina, /from '@\/components\/ui\/skeleton'/)
  assert.match(pagina, /<Skeleton/)
  assert.match(pagina, /Sin datos/)
  assert.match(pagina, /brand-/)
  assert.match(pagina, /Exportar todo \(CSV\)/)
  assert.match(pagina, /De dónde llegan las formaciones/)
  assert.match(pagina, /Activos 48 h/)
  assert.match(pagina, /Activos 7 días/)
  assert.match(pagina, /activacion_48h/)
  assert.match(pagina, /activacion_7d/)
  assert.match(pagina, /students\/kpis\/connectors/)
  assert.match(pagina, /X-Exportacion-Truncada/)
  assert.doesNotMatch(pagina, /c\.modo/)
  assert.doesNotMatch(pagina, /text-\[11px\]/)
  assert.doesNotMatch(pagina, /animate-pulse/)
  // La pantalla no recibe ni muestra valores de credenciales.
  assert.doesNotMatch(pagina, /GHL_API_TOKEN|GHL_LOCATION_ID|WHOP_API_KEY|SKOOL_API_KEY/)
})

test('P6 migración y registro: tabla aislada, RLS RESTRICTIVE, sin grants y en fixture/tipos', async () => {
  const sql = await leer('supabase/migrations/20261222234500_student_kpis_p6.sql')
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.student_source_connectors/)
  assert.match(sql, /platform\s+TEXT NOT NULL CHECK \(platform IN \('ghl', 'skool', 'whop', 'propia', 'otra'\)\)/)
  assert.match(sql, /priority\s+SMALLINT NOT NULL CHECK \(priority BETWEEN 1 AND 5\)/)
  assert.match(sql, /PRIMARY KEY \(tenant_id, platform\)/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.%I FROM anon, authenticated/)
  assert.match(sql, /AS RESTRICTIVE FOR ALL/)
  const fixture = JSON.parse(await leer('tests/fixtures/tablas-con-subcuenta.json'))
  assert.ok(fixture.tablas.includes('student_source_connectors'))
  const tipos = await leer('lib/types/database-generated.ts')
  assert.match(tipos, /StudentSourceConnectors: \{/)
})
