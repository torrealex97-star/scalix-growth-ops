import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  CLAVES_HITO_PUNTOS,
  PUNTOS_HITO_DEFECTO,
  calcularRacha,
  configPorDefecto,
  grupoRanking,
  insigniasGanadas,
  normalizarConfig,
  rankingDeCohorte,
  sumarPuntos,
  validarCompletada,
  validarMision,
  validarOptin,
} from '../lib/students/gamificacion.ts'

const leer = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const FORMACION = '11111111-1111-4111-8111-111111111111'
const FORMACION_2 = '22222222-2222-4222-8222-222222222222'
const MISION = '33333333-3333-4333-8333-333333333333'

test('P4 configuración: valores por defecto honestos y rangos validados', () => {
  const base = configPorDefecto()
  assert.equal(base.activa, true)
  assert.equal(base.ranking_activo, false)
  assert.deepEqual(base.puntos_hito, PUNTOS_HITO_DEFECTO)
  assert.equal(CLAVES_HITO_PUNTOS.length, 5)

  const ok = normalizarConfig({
    activa: false,
    rankingActivo: true,
    puntosHito: { acceso_entregado: 0, primer_resultado: 1000 },
    puntosRacha: 10,
    rachaMinima: 7,
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.data.activa, false)
  assert.equal(ok.data.ranking_activo, true)
  assert.equal(ok.data.puntos_hito.acceso_entregado, 0)
  assert.equal(ok.data.puntos_hito.primer_resultado, 1000)
  assert.equal(ok.data.puntos_hito.primera_conexion, PUNTOS_HITO_DEFECTO.primera_conexion)
  assert.equal(ok.data.puntos_racha, 10)
  assert.equal(ok.data.racha_minima, 7)

  assert.equal(normalizarConfig(null).ok, false)
  assert.equal(normalizarConfig({ activa: 'si' }).ok, false)
  assert.equal(normalizarConfig({ puntos_hito: { acceso_entregado: -1 } }).ok, false)
  assert.equal(normalizarConfig({ puntos_hito: { acceso_entregado: 1001 } }).ok, false)
  assert.equal(normalizarConfig({ puntos_hito: { acceso_entregado: 1.5 } }).ok, false)
  assert.equal(normalizarConfig({ puntos_hito: [] }).ok, false)
  assert.equal(normalizarConfig({ puntos_racha: 1001 }).ok, false)
  assert.equal(normalizarConfig({ racha_minima: 0 }).ok, false)
  assert.equal(normalizarConfig({ racha_minima: 366 }).ok, false)
})

test('P4 misiones: título y descripción con tope, puntos 1-1000 y estado booleano', () => {
  const ok = validarMision({ title: '  Comparte   tu avance  ', description: '  Publica una captura  ', points: 25 })
  assert.equal(ok.ok, true)
  assert.equal(ok.data.title, 'Comparte tu avance')
  assert.equal(ok.data.description, 'Publica una captura')
  assert.equal(ok.data.points, 25)
  assert.equal(ok.data.active, true)

  const sinDesc = validarMision({ title: 'X', description: '   ', points: 1, active: false })
  assert.equal(sinDesc.ok, true)
  assert.equal(sinDesc.data.description, null)
  assert.equal(sinDesc.data.active, false)

  assert.equal(validarMision(null).ok, false)
  assert.equal(validarMision({ title: '   ', points: 10 }).ok, false)
  assert.equal(validarMision({ title: 'x'.repeat(161), points: 10 }).ok, false)
  assert.equal(validarMision({ title: 'X', description: 'x'.repeat(501), points: 10 }).ok, false)
  assert.equal(validarMision({ title: 'X', points: 0 }).ok, false)
  assert.equal(validarMision({ title: 'X', points: 1001 }).ok, false)
  assert.equal(validarMision({ title: 'X', points: 10, active: 'si' }).ok, false)
})

test('P4 opt-in: salir no exige alias; entrar exige alias de 1 a 40 caracteres', () => {
  const fuera = validarOptin({ optIn: false })
  assert.equal(fuera.ok, true)
  assert.deepEqual(fuera.data, { optIn: false, alias: null })

  const dentro = validarOptin({ optIn: true, alias: '  Fénix   Azul  ' })
  assert.equal(dentro.ok, true)
  assert.deepEqual(dentro.data, { optIn: true, alias: 'Fénix Azul' })

  assert.equal(validarOptin(null).ok, false)
  assert.equal(validarOptin({}).ok, false)
  assert.equal(validarOptin({ optIn: true }).ok, false)
  assert.equal(validarOptin({ optIn: true, alias: '   ' }).ok, false)
  assert.equal(validarOptin({ optIn: true, alias: 'x'.repeat(41) }).ok, false)
})

test('P4 racha: solo cuenta días reales consecutivos y no se rompe hasta pasar el día', () => {
  assert.deepEqual(calcularRacha([], '2026-12-22'), { actual: 0, maxima: 0 })
  assert.deepEqual(calcularRacha(['2026-12-20', '2026-12-21', '2026-12-22'], '2026-12-22'), {
    actual: 3,
    maxima: 3,
  })
  // Ayer fue el último día activo: la racha sigue viva.
  assert.deepEqual(calcularRacha(['2026-12-20', '2026-12-21'], '2026-12-22'), { actual: 2, maxima: 2 })
  // Antier: la racha actual se rompió, pero la máxima se conserva.
  assert.deepEqual(calcularRacha(['2026-12-19', '2026-12-20'], '2026-12-22'), { actual: 0, maxima: 2 })
  // Huecos y duplicados: no se inventan días ni se cuentan dos veces.
  assert.deepEqual(
    calcularRacha(['2026-12-18', '2026-12-19', '2026-12-19', '2026-12-21', '2026-12-22'], '2026-12-22'),
    { actual: 2, maxima: 2 }
  )
  // Cambio de mes.
  assert.deepEqual(calcularRacha(['2026-11-29', '2026-11-30', '2026-12-01'], '2026-12-01'), {
    actual: 3,
    maxima: 3,
  })
  assert.deepEqual(calcularRacha(['no-es-fecha', '2026-02-31'], '2026-12-22'), { actual: 0, maxima: 0 })
  assert.deepEqual(calcularRacha(['2026-12-22'], 'mala'), { actual: 0, maxima: 0 })
})

test('P4 insignias derivadas: sin hitos no hay insignias; se ganan por reglas', () => {
  const vacias = insigniasGanadas({ hitos: [], rachaMaxima: 0, misionesCompletadas: 0 })
  assert.equal(vacias.length, 5)
  assert.equal(
    vacias.some((i) => i.ganada),
    false
  )

  const activo = insigniasGanadas({
    hitos: ['acceso_entregado', 'primera_conexion', 'clase_asistida', 'primer_resultado'],
    rachaMaxima: 3,
    rachaMinima: 3,
    misionesCompletadas: 1,
  })
  const porId = Object.fromEntries(activo.map((i) => [i.id, i.ganada]))
  assert.equal(porId.arranque, true)
  assert.equal(porId.en_marcha, true)
  assert.equal(porId.constante, true)
  assert.equal(porId.primer_resultado, true)
  assert.equal(porId.mision_cumplida, true)

  const soloAcceso = insigniasGanadas({ hitos: ['acceso_entregado'], rachaMaxima: 2, rachaMinima: 3 })
  const porId2 = Object.fromEntries(soloAcceso.map((i) => [i.id, i.ganada]))
  assert.equal(porId2.arranque, false)
  assert.equal(porId2.constante, false)
  assert.equal(porId2.mision_cumplida, false)
})

test('P4 puntos, validación de completadas y ranking por cohorte solo con opt-in', () => {
  assert.equal(sumarPuntos([{ points: 10 }, { points: 20 }, { points: 5 }]), 35)
  assert.equal(sumarPuntos([]), 0)

  assert.equal(validarCompletada({ missionId: MISION, formationId: FORMACION }).ok, true)
  assert.equal(validarCompletada({ missionId: 'x', formationId: FORMACION }).ok, false)
  assert.equal(validarCompletada({ missionId: MISION, formationId: 'x' }).ok, false)
  assert.equal(validarCompletada(null).ok, false)

  assert.equal(grupoRanking({ cohort: ' Enero ', program_name: 'Mentoría' }), 'Enero')
  assert.equal(grupoRanking({ cohort: null, program_name: 'Mentoría' }), 'Mentoría')
  assert.equal(grupoRanking({ cohort: '  ', program_name: '' }), 'Sin cohorte')

  const filas = [
    { formation_id: FORMACION, alias: 'Fénix', cohort: 'Enero', program_name: 'Mentoría', points: 80 },
    { formation_id: FORMACION_2, alias: 'Búho', cohort: 'Enero', program_name: 'Mentoría', points: 120 },
    {
      formation_id: '44444444-4444-4444-8444-444444444444',
      alias: 'Lobo',
      cohort: 'Febrero',
      program_name: 'Mentoría',
      points: 500,
    },
  ]
  const ranking = rankingDeCohorte(filas, 'Enero', FORMACION)
  assert.equal(ranking.grupo, 'Enero')
  assert.equal(ranking.total, 2)
  assert.equal(ranking.posicion, 2)
  assert.deepEqual(ranking.filas, [
    { alias: 'Búho', puntos: 120, yo: false },
    { alias: 'Fénix', puntos: 80, yo: true },
  ])

  // Empate: desempata por alias.
  const empate = rankingDeCohorte(
    [
      { formation_id: FORMACION, alias: 'Zorro', cohort: 'Enero', program_name: 'Mentoría', points: 50 },
      { formation_id: FORMACION_2, alias: 'Águila', cohort: 'Enero', program_name: 'Mentoría', points: 50 },
    ],
    'Enero',
    FORMACION
  )
  assert.equal(empate.posicion, 2)
  assert.equal(empate.filas[0].alias, 'Águila')

  // Alumno fuera del grupo: no aparece ni tiene posición.
  const ajeno = rankingDeCohorte(filas, 'Marzo', FORMACION)
  assert.equal(ajeno.total, 0)
  assert.equal(ajeno.posicion, null)
  assert.deepEqual(ajeno.filas, [])
})

test('P4 migración: 6 tablas con RLS RESTRICTIVE, sin grants y claves de idempotencia', async () => {
  const sql = await leer('supabase/migrations/20261222220000_student_gamification_p4.sql')
  for (const tabla of [
    'student_gamification_config',
    'student_missions',
    'student_gamification_days',
    'student_gamification_points',
    'student_gamification_optin',
    'student_mission_completions',
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tabla}`))
  }
  assert.match(sql, /tenant_id\s+UUID PRIMARY KEY REFERENCES public\.tenants\(id\)/)
  assert.match(sql, /UNIQUE \(tenant_id, formation_id, source_key\)/)
  assert.match(sql, /PRIMARY KEY \(tenant_id, formation_id, day\)/)
  assert.match(sql, /PRIMARY KEY \(tenant_id, formation_id\)/)
  assert.match(sql, /PRIMARY KEY \(tenant_id, mission_id, formation_id\)/)
  assert.match(sql, /CHECK \(racha_minima BETWEEN 1 AND 365\)/)
  assert.match(sql, /CHECK \(char_length\(alias\) BETWEEN 1 AND 40\)/)
  assert.match(sql, /ON CONFLICT \(tenant_id, formation_id, source_key\) DO NOTHING/)
  assert.match(sql, /SECURITY DEFINER/)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.student_gamification_registrar_puntos/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.%I FROM anon, authenticated/)
  assert.match(sql, /AS RESTRICTIVE FOR ALL/)
  assert.match(sql, /AFTER INSERT ON public\.student_formation_milestones/)
  assert.match(sql, /AFTER UPDATE OF hub_last_view_at ON public\.student_formations/)
  assert.match(sql, /AFTER INSERT OR DELETE ON public\.student_mission_completions/)
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/)
  assert.match(sql, /handle_updated_at/)
})

test('P4 API admin y pública: permisos, aislamiento por tenant, 500 honesto y opt-in por token', async () => {
  const config = await leer('app/api/[tenant]/evergreen/students/gamification/route.ts')
  assert.match(config, /requireTenant/)
  assert.match(config, /autorizaAlumnos\(sb, t\.role, t\.userId\)/)
  assert.match(config, /normalizarConfig\(body\)/)
  assert.match(config, /onConflict: 'tenant_id'/)
  assert.match(config, /status: 500/)

  const misiones = await leer('app/api/[tenant]/evergreen/students/gamification/missions/route.ts')
  assert.match(misiones, /validarMision\(body\)/)
  assert.match(misiones, /tenant_id: t\.tenantId/)
  assert.match(misiones, /created_by: t\.userId/)

  const mision = await leer('app/api/[tenant]/evergreen/students/gamification/missions/[id]/route.ts')
  assert.match(mision, /\.eq\('id', id\)[\s\S]{0,80}\.eq\('tenant_id', t\.tenantId\)/)

  const completadas = await leer('app/api/[tenant]/evergreen/students/gamification/completions/route.ts')
  assert.match(completadas, /validarCompletada\(body\)/)
  assert.match(completadas, /23505/)
  assert.match(completadas, /\.eq\('tenant_id', t\.tenantId\)/)

  const servidor = await leer('lib/students/gamificacion-servidor.ts')
  assert.ok((servidor.match(/\.eq\('tenant_id', tenantId\)/g) ?? []).length >= 6)
  assert.match(servidor, /\.eq\('sales\.tenant_id', tenantId\)/)
  assert.match(servidor, /\.eq\('sales\.contacts\.tenant_id', tenantId\)/)
  assert.match(servidor, /No se pudo cargar la gamificación/)
  assert.match(servidor, /ranking_activo/)
  assert.match(servidor, /truncated/)

  const pub = await leer('app/api/public-hub/[token]/gamification/route.ts')
  assert.match(pub, /limitar\(/)
  assert.match(pub, /hubVisible\(/)
  assert.match(pub, /validarOptin\(body\)/)
  assert.match(pub, /onConflict: 'tenant_id,formation_id'/)
  assert.match(pub, /\.eq\('tenant_id', f\.tenant_id\)/)
  assert.match(pub, /Cache-Control/)
  assert.doesNotMatch(pub, /console\.log/)

  const hub = await leer('app/api/public-hub/[token]/route.ts')
  assert.match(hub, /cargarGamificacionHub\(/)
  assert.match(hub, /gamificacion: gam\.gamificacion/)

  const fixture = JSON.parse(await leer('tests/fixtures/tablas-con-subcuenta.json')).tablas
  for (const tabla of [
    'student_gamification_config',
    'student_gamification_days',
    'student_gamification_optin',
    'student_gamification_points',
    'student_mission_completions',
    'student_missions',
  ]) {
    assert.ok(fixture.includes(tabla), tabla)
  }
  assert.deepEqual(fixture, [...fixture].sort(), 'la lista del fixture debe estar en orden alfabético')
})

test('P4 pantalla, hub y navegación: puntos, racha, misiones, alias sin PII y Skeleton', async () => {
  const pagina = (
    await Promise.all(
      [
        'app/[tenant]/students/gamificacion/page.tsx',
        'components/students/gamificacion/ConfiguracionPuntos.tsx',
        'components/students/gamificacion/FichaProgreso.tsx',
        'components/students/gamificacion/MisionDialog.tsx',
      ].map(leer)
    )
  ).join('\n')
  assert.match(pagina, /Volver a Clientes/)
  assert.match(pagina, /Gamificación/)
  assert.match(pagina, /Nueva misión/)
  assert.match(pagina, /Guardar configuración/)
  assert.match(pagina, /Ranking por cohorte \(opt-in con alias\)/)
  assert.match(pagina, /Sin datos: aún no hay clientes/)
  assert.match(pagina, /min-h-11/)
  assert.match(pagina, /from '@\/components\/ui\/skeleton'/)
  assert.doesNotMatch(pagina, /dangerouslySetInnerHTML/)
  assert.doesNotMatch(pagina, /text-\[11px\]/)
  assert.doesNotMatch(pagina, /animate-pulse/)

  const hub = await leer('components/students/HubAlumnoPublico.tsx')
  assert.match(hub, /Tus puntos/)
  assert.match(hub, /Ranking de tu cohorte \(opcional\)/)
  assert.match(hub, /nunca tu nombre ni tu correo/)
  assert.match(hub, /\/gamification`/)
  assert.match(hub, /Salir del ranking/)
  assert.match(hub, /min-h-11/)
  assert.doesNotMatch(hub, /text-\[11px\]/)

  const nav = await leer('lib/nav.ts')
  assert.match(nav, /href: '\/students\/gamificacion'/)
  const permisos = await leer('lib/auth/permissions.ts')
  assert.match(permisos, /\/students\/gamificacion/)
})
