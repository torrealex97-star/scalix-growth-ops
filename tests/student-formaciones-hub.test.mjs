import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { fetchAllRows } from '../lib/supabase/paginate.ts'
import {
  agruparRecursosPorEtapa,
  esUuid,
  ETIQUETAS_PLATAFORMA,
  ETIQUETAS_RECURSO,
  fechaDiaValida,
  formatearFechaDia,
  hubVisible,
  parsearCsvFormaciones,
  PLANTILLA_CSV_FORMACIONES,
  urlHttpsValida,
  validarFormacion,
  validarRecurso,
} from '../lib/students/formaciones.ts'

const leer = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const SALE = '11111111-1111-4111-8111-111111111111'
const STEP = '22222222-2222-4222-8222-222222222222'

test('P1 ficha: valida formación, fechas civiles y URLs https', () => {
  const base = {
    saleId: SALE,
    programName: 'Mentoría 2026',
    edition: '2026',
    cohort: 'Enero',
    startDate: '2024-02-29',
    sourcePlatform: 'skool',
    accessUrl: 'https://skool.com/comunidad',
    accessActive: false,
  }
  const valida = validarFormacion(base)
  assert.equal(valida.ok, true)
  assert.equal(valida.data.accessActive, false)
  assert.equal(valida.data.sourcePlatform, 'skool')

  assert.equal(validarFormacion({ ...base, startDate: '2025-02-29' }).ok, false)
  assert.equal(validarFormacion({ ...base, startDate: '2026-13-01' }).ok, false)
  assert.equal(validarFormacion({ ...base, accessUrl: 'http://inseguro.example' }).ok, false)
  assert.equal(validarFormacion({ ...base, accessUrl: 'https://user:pass@example.com' }).ok, false)
  assert.equal(validarFormacion({ ...base, saleId: 'venta-1' }).ok, false)
  assert.equal(validarFormacion({ ...base, programName: '   ' }).ok, false)
  assert.equal(validarFormacion({ ...base, sourcePlatform: 'tiktok' }).ok, false)
  assert.equal(validarFormacion({ ...base, sourcePlatform: undefined }).data.sourcePlatform, 'otra')

  assert.equal(fechaDiaValida('2024-02-29'), '2024-02-29')
  assert.equal(fechaDiaValida('2025-02-29'), null)
  assert.match(formatearFechaDia('2026-12-01'), /2026/)
  assert.equal(formatearFechaDia(null), '—')
  assert.equal(urlHttpsValida('https://example.com/x').ok, true)
  assert.equal(urlHttpsValida('javascript:alert(1)').ok, false)
  assert.equal(esUuid(SALE), true)
  assert.equal(esUuid('no-es-uuid'), false)
  assert.equal(ETIQUETAS_PLATAFORMA.ghl, 'GHL')
  assert.equal(ETIQUETAS_RECURSO.grabacion, 'Grabación')
})

test('P1 ficha: valida recursos del hub y su etapa', () => {
  const ok = validarRecurso({
    kind: 'documento',
    title: 'Guía de inicio',
    description: 'Cómo entrar a la plataforma',
    url: 'https://example.com/guia',
    stepId: STEP,
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.data.stepId, STEP)
  assert.equal(validarRecurso({ kind: 'otro', title: 'X', url: 'https://example.com' }).ok, false)
  assert.equal(validarRecurso({ kind: 'enlace', title: '', url: 'https://example.com' }).ok, false)
  assert.equal(validarRecurso({ kind: 'enlace', title: 'X', url: 'http://example.com' }).ok, false)
  assert.equal(validarRecurso({ kind: 'enlace', title: 'X', url: 'https://example.com', stepId: 'paso' }).ok, false)
  assert.equal(validarRecurso({ kind: 'enlace', title: 'X', url: 'https://example.com', stepId: '' }).data.stepId, null)
})

test('P1 CSV: parsea separador ; y , con comillas, alias, booleanos y errores por fila', () => {
  assert.match(PLANTILLA_CSV_FORMACIONES, /^email;sale_id;formacion;edicion/)
  const csv = [
    'correo;formacion;edicion;cohorte;fecha_inicio;plataforma;enlace_acceso;acceso_activo',
    `ana@example.com;"Curso; avanzado";2026;Enero;;Skool;https://skool.com/ana;no`,
    'luis@example.com;Mentoría;2026;Febrero;2026-02-01;;https://example.com/luis;',
    'mal@example.com;Curso;2026;;2026-02-30;whop;;si',
    ';Curso;2026;;;;;',
  ].join('\n')
  const r = parsearCsvFormaciones(csv)
  assert.equal(r.ok, true)
  assert.equal(r.filas.length, 2)
  assert.equal(r.filas[0].programName, 'Curso; avanzado')
  assert.equal(r.filas[0].sourcePlatform, 'skool')
  assert.equal(r.filas[0].accessActive, false)
  assert.equal(r.filas[0].startDate, null)
  assert.equal(r.filas[1].sourcePlatform, null)
  assert.equal(r.filas[1].accessActive, undefined)
  assert.equal(r.filas[1].startDate, '2026-02-01')
  assert.equal(r.errores.length, 2)
  assert.match(r.errores[0].error, /Fecha de inicio/)
  assert.match(r.errores[1].error, /Falta email o sale_id/)

  const conComa = parsearCsvFormaciones('email,formacion,edicion,sale_id\nana@example.com,"Curso, avanzado",2026,\n')
  assert.equal(conComa.ok, true)
  assert.equal(conComa.filas[0].programName, 'Curso, avanzado')
  assert.equal(conComa.filas[0].saleId, null)

  const sinCabecera = parsearCsvFormaciones('email,edicion\nana@example.com,2026\n')
  assert.equal(sinCabecera.ok, false)
  const vacio = parsearCsvFormaciones('   ')
  assert.equal(vacio.ok, false)
})

test('P1 CSV: rechaza más de 200 filas', () => {
  const filas = ['email;formacion']
  for (let i = 0; i < 201; i++) filas.push(`a${i}@example.com;Curso`)
  const r = parsearCsvFormaciones(filas.join('\n'))
  assert.equal(r.ok, false)
  assert.match(r.error, /200/)
})

test('P1 hub: recursos ordenados por etapa del journey y generales al final', () => {
  const pasos = [
    { id: 'b', name: 'Roleplay', category: 'Práctica', position: 2 },
    { id: 'a', name: 'Onboarding', category: 'Inicio', position: 0 },
    { id: 'c', name: 'Captación', category: 'Práctica', position: 1 },
  ]
  const recursos = [
    {
      id: 'r4',
      kind: 'enlace',
      title: 'General B',
      description: null,
      url: 'https://e.com/4',
      stepId: null,
      position: 0,
    },
    { id: 'r2', kind: 'documento', title: 'Doc', description: null, url: 'https://e.com/2', stepId: 'b', position: 1 },
    {
      id: 'r1',
      kind: 'plataforma',
      title: 'Entrar',
      description: null,
      url: 'https://e.com/1',
      stepId: 'a',
      position: 0,
    },
    {
      id: 'r3',
      kind: 'grabacion',
      title: 'Clase',
      description: null,
      url: 'https://e.com/3',
      stepId: 'b',
      position: 0,
    },
    {
      id: 'r5',
      kind: 'enlace',
      title: 'General A',
      description: null,
      url: 'https://e.com/5',
      stepId: 'inexistente',
      position: 0,
    },
  ]
  const grupos = agruparRecursosPorEtapa(recursos, pasos)
  assert.deepEqual(
    grupos.map((g) => g.nombre),
    ['Onboarding', 'Roleplay', 'Recursos generales']
  )
  assert.deepEqual(
    grupos[1].recursos.map((r) => r.id),
    ['r3', 'r2']
  )
  assert.deepEqual(
    grupos[2].recursos.map((r) => r.id),
    ['r5', 'r4']
  )
})

test('P1 hub: solo visible con acceso activo y venta no cancelada ni revocada', () => {
  const ventaOk = { status: 'active', courseAccessGrantedAt: null, courseAccessRevokedAt: null }
  assert.equal(hubVisible({ accessActive: true }, ventaOk), true)
  assert.equal(hubVisible({ accessActive: false }, ventaOk), false)
  assert.equal(hubVisible({ accessActive: true }, { ...ventaOk, status: 'cancelled' }), false)
  assert.equal(hubVisible({ accessActive: true }, { ...ventaOk, courseAccessRevokedAt: '2026-12-10T10:00:00Z' }), false)
  assert.equal(
    hubVisible(
      { accessActive: true },
      {
        status: 'active',
        courseAccessGrantedAt: '2026-12-11T10:00:00Z',
        courseAccessRevokedAt: '2026-12-10T10:00:00Z',
      }
    ),
    true
  )
})

test('P1 listado: pagina más allá de 500 filas y declara el corte si se agota el máximo', async () => {
  const filas = Array.from({ length: 1200 }, (_, i) => ({ id: i }))
  const paginar = (maxPaginas) =>
    fetchAllRows(
      () => ({
        range: (from, to) => Promise.resolve({ data: filas.slice(from, to + 1), error: null }),
      }),
      { pageSize: 500, maxPages: maxPaginas }
    )

  const completa = await paginar(10)
  assert.equal(completa.error, null)
  assert.equal(completa.truncated, false)
  assert.equal(completa.rows.length, 1200)

  const cortada = await paginar(1)
  assert.equal(cortada.error, null)
  assert.equal(cortada.truncated, true)
  assert.equal(cortada.rows.length, 500)
})

test('P1 migración: tablas, RLS restrictiva, FK compuesta y sin grants públicos', async () => {
  const sql = await leer('supabase/migrations/20261222180000_student_formations_hub.sql')
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.student_formations/)
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.student_hub_resources/)
  assert.match(sql, /hub_token\s+UUID NOT NULL DEFAULT gen_random_uuid\(\) UNIQUE/)
  assert.match(sql, /UNIQUE \(tenant_id, sale_id\)/)
  assert.match(sql, /FOREIGN KEY \(tenant_id, formation_id\)[\s\S]{0,100}ON DELETE CASCADE/)
  assert.match(sql, /FOREIGN KEY \(tenant_id, step_id\)[\s\S]{0,120}ON DELETE SET NULL \(step_id\)/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.%I FROM anon, authenticated/)
  assert.match(sql, /AS RESTRICTIVE FOR ALL/)
  assert.match(sql, /student_formations_sale_idx/)
  assert.match(sql, /student_hub_resources_formation_pos_idx/)
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/)
})

test('P1 API, hub público y pantalla: permisos, aislamiento, token y sin datos internos', async () => {
  const ruta = await leer('app/api/[tenant]/evergreen/students/formations/route.ts')
  assert.match(ruta, /requireTenant/)
  assert.match(ruta, /autorizaAlumnos\(sb, t\.role, t\.userId\)/)
  assert.match(ruta, /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(ruta, /validarFormacion/)
  assert.match(ruta, /import \{ fetchAllRows \} from '@\/lib\/supabase\/paginate'/)
  assert.match(ruta, /fetchAllRows<VentaFila>/)
  assert.match(ruta, /\.order\('sale_date', \{ ascending: false \}\)\s*\.order\('id', \{ ascending: true \}\)/)
  assert.doesNotMatch(ruta, /\.limit\(500\)/)
  assert.match(ruta, /muestra_completa: !truncado/)
  assert.match(ruta, /ventas_truncadas: ventasRes\.truncated/)
  assert.match(
    ruta,
    /contacts!inner\(id, full_name, email\)[\s\S]{0,160}products!inner\(name\)[\s\S]{0,160}payment_plans!inner\(method\)/
  )
  assert.match(ruta, /\.eq\('contacts\.tenant_id', t\.tenantId\)/)
  assert.match(ruta, /\.eq\('products\.tenant_id', t\.tenantId\)/)
  assert.match(ruta, /\.eq\('payment_plans\.tenant_id', t\.tenantId\)/)
  assert.match(ruta, /\.eq\('sales\.tenant_id', t\.tenantId\)/)
  assert.match(ruta, /\.eq\('sales\.contacts\.tenant_id', t\.tenantId\)/)
  assert.match(ruta, /\.eq\('sales\.products\.tenant_id', t\.tenantId\)/)

  const hija = await leer('app/api/[tenant]/evergreen/students/formations/[id]/route.ts')
  assert.match(hija, /regenerar_token/)
  assert.match(hija, /randomUUID\(\)/)
  assert.match(hija, /No se puede cambiar el alumno/)
  assert.match(hija, /\.eq\('sales\.tenant_id', t\.tenantId\)/)

  const recursos = await leer('app/api/[tenant]/evergreen/students/formations/[id]/resources/route.ts')
  assert.match(recursos, /autorizaAlumnos/)
  assert.match(recursos, /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(recursos, /student_journey_steps[\s\S]{0,160}\.eq\('tenant_id', t\.tenantId\)/)

  const importar = await leer('app/api/[tenant]/evergreen/students/formations/import/route.ts')
  assert.match(importar, /parsearCsvFormaciones/)
  assert.match(importar, /Hay varias ventas con \$\{fila\.email\}; usa sale_id/)
  assert.match(importar, /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(importar, /payment_plans!inner\(method\)/)
  assert.match(importar, /\.eq\('contacts\.tenant_id', t\.tenantId\)/)
  assert.match(importar, /\.eq\('payment_plans\.tenant_id', t\.tenantId\)/)
  assert.doesNotMatch(importar, /hub_token/)

  const servidor = await leer('lib/students/formaciones-servidor.ts')
  assert.match(
    servidor,
    /sales!inner\(id, tenant_id, status[\s\S]{0,220}contacts!inner\(id, full_name, email, tenant_id\)[\s\S]{0,120}products!inner\(name, tenant_id\)/
  )
  assert.match(servidor, /ventaRaw\.tenant_id === f\.tenant_id/)
  assert.match(servidor, /contactoRaw\.tenant_id === f\.tenant_id/)
  assert.match(servidor, /productoRaw\.tenant_id === f\.tenant_id/)

  const publica = await leer('app/api/public-hub/[token]/route.ts')
  assert.match(publica, /limitar\(/)
  assert.match(publica, /esUuid\(token\)/)
  assert.match(publica, /hubVisible\(/)
  assert.match(publica, /Cache-Control': 'no-store'/)
  assert.match(publica, /status !== 'active'/)
  assert.match(publica, /venta\.tenant_id !== f\.tenant_id/)
  assert.match(publica, /contacto\.tenant_id !== f\.tenant_id/)
  assert.doesNotMatch(publica, /console\.log/)

  const middleware = await leer('middleware.ts')
  assert.match(middleware, /'\/hub'/)
  assert.match(middleware, /'\/api\/public-hub'/)

  const pagina = await leer('app/[tenant]/students/formaciones/page.tsx')
  assert.match(pagina, /Importar CSV/)
  assert.match(pagina, /Copiar enlace/)
  assert.match(pagina, /Regenerar enlace/)
  assert.match(pagina, /agruparRecursosPorEtapa/)
  assert.match(pagina, /ventas_truncadas\?: boolean/)
  assert.match(pagina, /Muestra parcial: una lectura alcanzó el máximo de páginas/)

  const hub = await leer('components/students/HubAlumnoPublico.tsx')
  assert.match(hub, /Este enlace no está activo/)
  assert.match(hub, /Entrar a la plataforma/)
  assert.match(hub, /min-h-11/)
  assert.doesNotMatch(hub, /dangerouslySetInnerHTML/)

  const fixture = JSON.parse(await leer('tests/fixtures/tablas-con-subcuenta.json')).tablas
  assert.ok(fixture.includes('student_formations'))
  assert.ok(fixture.includes('student_hub_resources'))
  const tipos = await leer('lib/types/database-generated.ts')
  assert.match(tipos, /StudentFormations: \{/)
  assert.match(tipos, /StudentHubResources: \{/)
})
