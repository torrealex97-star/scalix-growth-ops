import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import { onboardingWebhookConfigured } from '../lib/ghl.ts'
import { ETIQUETAS_PLATAFORMA, PLATAFORMAS, validarFormacion } from '../lib/students/formaciones.ts'
import {
  EVENTOS_PROGRESO,
  esEventoProgreso,
  HITO_POR_EVENTO,
  hitosGuardadosDeFilas,
  siguientePasoHub,
} from '../lib/students/progreso.ts'

const leer = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const SALE = '11111111-1111-4111-8111-111111111111'

test('P7 plataformas de formación: GHL, Hotmart, HubSpot, Skool, Whop, propia u otra', () => {
  assert.ok(PLATAFORMAS.includes('hotmart'))
  assert.ok(PLATAFORMAS.includes('hubspot'))
  assert.equal(ETIQUETAS_PLATAFORMA.hotmart, 'Hotmart')
  assert.equal(ETIQUETAS_PLATAFORMA.hubspot, 'HubSpot')

  const base = { saleId: SALE, programName: 'Mentoría', accessActive: true }
  for (const sourcePlatform of ['hotmart', 'hubspot', 'ghl', 'skool', 'whop', 'propia', 'otra']) {
    const v = validarFormacion({ ...base, sourcePlatform })
    assert.equal(v.ok, true, `debe aceptar ${sourcePlatform}`)
    assert.equal(v.data.sourcePlatform, sourcePlatform)
  }
  assert.equal(validarFormacion({ ...base, sourcePlatform: 'GoHighLevel' }).data?.sourcePlatform, 'ghl')
  assert.equal(validarFormacion({ ...base, sourcePlatform: 'HubSpot' }).data?.sourcePlatform, 'hubspot')
  assert.equal(validarFormacion({ ...base, sourcePlatform: 'school' }).data?.sourcePlatform, 'skool')
  assert.equal(validarFormacion({ ...base, sourcePlatform: 'inventada' }).ok, false)
})

test('P7 la migración amplía los CHECK de plataforma y prioridad sin tocar RLS', async () => {
  const sql = await leer('supabase/migrations/20261227120000_student_plataformas_origen.sql')
  for (const p of ['ghl', 'hotmart', 'hubspot', 'skool', 'whop', 'propia', 'otra']) {
    assert.match(sql, new RegExp(`'${p}'`))
  }
  assert.match(sql, /student_formations_source_platform_check/)
  assert.match(sql, /student_source_connectors_platform_check/)
  assert.match(sql, /priority BETWEEN 1 AND 7/)
})

test('P7 el webhook de accesos acepta el nombre genérico y el heredado de GHL', () => {
  assert.equal(onboardingWebhookConfigured({}), false)
  assert.equal(onboardingWebhookConfigured({ ONBOARDING_WEBHOOK_URL: 'https://p.example/hook' }), true)
  assert.equal(onboardingWebhookConfigured({ GHL_ONBOARDING_WEBHOOK_URL: 'https://p.example/hook' }), true)
})

test('P7 eventos de avance: abrir recurso marca primer módulo y abrir clase marca clase asistida', () => {
  assert.deepEqual([...EVENTOS_PROGRESO], ['recurso_abierto', 'clase_abierta'])
  assert.equal(HITO_POR_EVENTO.recurso_abierto, 'primer_modulo')
  assert.equal(HITO_POR_EVENTO.clase_abierta, 'clase_asistida')
  assert.equal(esEventoProgreso('recurso_abierto'), true)
  assert.equal(esEventoProgreso('otro'), false)
  assert.equal(esEventoProgreso(null), false)
})

test('P7 siguiente paso: primero recurso, luego clase con enlace y luego primer resultado', () => {
  const recursos = [{ id: 'r1', titulo: 'Bienvenida', url: 'https://p.example/bienvenida' }]
  const clases = [
    { id: 'c0', titulo: 'Sin enlace', url: null },
    { id: 'c1', titulo: 'Clase 1', url: 'https://p.example/clase-1' },
  ]

  const sinHitos = siguientePasoHub([], recursos, clases)
  assert.deepEqual(sinHitos, {
    tipo: 'recurso',
    clave: 'primer_modulo',
    titulo: 'Bienvenida',
    url: 'https://p.example/bienvenida',
    id: 'r1',
    evento: 'recurso_abierto',
  })

  const moduloHecho = siguientePasoHub([{ clave: 'primer_modulo', completado: true }], recursos, clases)
  assert.equal(moduloHecho.tipo, 'clase')
  assert.equal(moduloHecho.id, 'c1')
  assert.equal(moduloHecho.evento, 'clase_abierta')

  const claseHecha = siguientePasoHub(
    [
      { clave: 'primer_modulo', completado: true },
      { clave: 'clase_asistida', completado: true },
    ],
    recursos,
    clases
  )
  assert.equal(claseHecha.tipo, 'resultado')
  assert.equal(claseHecha.url, null)

  const todoHecho = siguientePasoHub(
    [
      { clave: 'primer_modulo', completado: true },
      { clave: 'clase_asistida', completado: true },
      { clave: 'primer_resultado', completado: true },
    ],
    recursos,
    clases
  )
  assert.equal(todoHecho, null)

  // Sin recursos pero con clase: la clase es el primer paso; sin ninguno de los dos, primer resultado.
  assert.equal(siguientePasoHub([], [], clases).tipo, 'clase')
  assert.equal(siguientePasoHub([], [], []).tipo, 'resultado')
})

test('P7 hitos guardados: filtra filas mal formadas y conserva su fecha', () => {
  assert.deepEqual(
    hitosGuardadosDeFilas([
      { milestone: 'primer_modulo', achieved_at: '2026-12-27T10:00:00.000Z' },
      { milestone: '', achieved_at: '2026-12-27T10:00:00.000Z' },
    ]),
    [{ milestone: 'primer_modulo', achieved_at: '2026-12-27T10:00:00.000Z' }]
  )
})

test('P7 endpoint de progreso: token, visibilidad, pertenencia a la formación y upsert idempotente', async () => {
  const ruta = await leer('app/api/public-hub/[token]/progreso/route.ts')
  assert.match(ruta, /hubVisible\(/)
  assert.match(ruta, /eq\('tenant_id', f\.tenant_id\)/)
  assert.match(ruta, /eq\('formation_id', f\.id\)/)
  assert.match(ruta, /onConflict: 'tenant_id,formation_id,milestone', ignoreDuplicates: true/)
  assert.match(ruta, /source: 'auto'/)
  assert.match(ruta, /esEventoProgreso\(body\.evento\)/)
  assert.match(ruta, /formacionError\)\s*return errorAvance\(\)/)
  assert.match(ruta, /status: 500/)
  assert.doesNotMatch(ruta, /\bany\b/)
})

test('P7 el hub devuelve el siguiente paso y los hitos, y registra el avance al pulsar', async () => {
  const api = await leer('app/api/public-hub/[token]/route.ts')
  assert.match(api, /student_formation_milestones/)
  assert.match(api, /siguientePaso: siguientePasoHub\(/)
  assert.match(api, /hitos: hitosEstado\.map/)
  assert.match(api, /hitosRes\.error/)

  const hub = await leer('components/students/HubAlumnoPublico.tsx')
  assert.match(hub, /Tu siguiente paso/)
  assert.match(hub, /registrarAvance\('recurso_abierto', recurso\.id\)/)
  assert.match(hub, /registrarAvance\('clase_abierta', clase\.id\)/)
  assert.match(hub, /\/progreso/)
})

test('P7 el menú y la pantalla usan «Clientes», no «Alumnos»', async () => {
  const nav = await leer('lib/nav.ts')
  assert.match(nav, /label: 'Clientes', href: '\/students'/)
  const page = await leer('app/[tenant]/students/page.tsx')
  assert.doesNotMatch(page, /> Alumnos</)
  assert.match(page, />\s*Clientes\s*</)
})
