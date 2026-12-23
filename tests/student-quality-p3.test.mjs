import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  BAJA_CALIDAD,
  CAIDA_MINIMA,
  CHECKS_CALIDAD,
  fallosChecklist,
  MUESTRA_MINIMA_CAIDA,
  porcentajeChecklist,
  resumenCalidad,
  validarChecklist,
  validarSesion,
  validarValoracion,
} from '../lib/students/calidad.ts'

const leer = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const AHORA = new Date('2026-12-22T12:00:00.000Z').getTime()
const FORMACION = '11111111-1111-4111-8111-111111111111'
const SESION_1 = '22222222-2222-4222-8222-222222222222'
const SESION_2 = '33333333-3333-4333-8333-333333333333'

const sesion = (over = {}) => ({
  id: SESION_1,
  formation_id: FORMACION,
  program_name: 'Mentoría 2026',
  title: 'Clase 1',
  kind: 'directa',
  module: 'Módulo 1',
  teacher: 'Ana',
  held_at: '2026-12-20',
  url: 'https://meet.example.com/clase-1',
  ...over,
})

test('P3 validación de sesión: título, tipo, fecha real, enlace https y formación', () => {
  const ok = validarSesion({
    formationId: FORMACION,
    title: '  Clase 1: Introducción  ',
    kind: 'grabada',
    module: ' Módulo 1 ',
    teacher: ' Ana ',
    heldAt: '2026-12-20',
    url: 'https://example.com/clase',
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.data.title, 'Clase 1: Introducción')
  assert.equal(ok.data.kind, 'grabada')
  assert.equal(ok.data.url, 'https://example.com/clase')

  assert.equal(validarSesion({ formationId: 'no-uuid', title: 'X', heldAt: '2026-12-20' }).ok, false)
  assert.equal(validarSesion({ formationId: FORMACION, title: '', heldAt: '2026-12-20' }).ok, false)
  assert.equal(validarSesion({ formationId: FORMACION, title: 'X', heldAt: '2026-02-31' }).ok, false)
  assert.equal(validarSesion({ formationId: FORMACION, title: 'X', kind: 'otra', heldAt: '2026-12-20' }).ok, false)
  assert.equal(
    validarSesion({ formationId: FORMACION, title: 'X', heldAt: '2026-12-20', url: 'http://example.com' }).ok,
    false
  )
  assert.equal(validarSesion({ formationId: FORMACION, title: 'x'.repeat(161), heldAt: '2026-12-20' }).ok, false)
})

test('P3 validación de valoración: nota de clase obligatoria, profesor solo si existe y comentario con tope', () => {
  const ok = validarValoracion(
    { sessionId: SESION_1, classRating: 5, teacherRating: 4, comment: '  Muy buena  ' },
    true
  )
  assert.equal(ok.ok, true)
  assert.equal(ok.data.classRating, 5)
  assert.equal(ok.data.teacherRating, 4)
  assert.equal(ok.data.comment, 'Muy buena')

  const sinProfesor = validarValoracion({ sessionId: SESION_1, classRating: 4 }, true)
  assert.equal(sinProfesor.ok, true)
  assert.equal(sinProfesor.data.teacherRating, null)
  assert.equal(sinProfesor.data.comment, null)

  assert.equal(validarValoracion({ sessionId: SESION_1, classRating: 4, teacherRating: 3 }, false).ok, false)
  assert.equal(validarValoracion({ sessionId: SESION_1, classRating: 0 }, true).ok, false)
  assert.equal(validarValoracion({ sessionId: SESION_1, classRating: 6 }, true).ok, false)
  assert.equal(validarValoracion({ sessionId: SESION_1, classRating: 4.5 }, true).ok, false)
  assert.equal(validarValoracion({ sessionId: SESION_1, classRating: 4, comment: 'x'.repeat(1001) }, true).ok, false)
  assert.equal(validarValoracion({ sessionId: 'no-uuid', classRating: 4 }, true).ok, false)
})

test('P3 checklist: los cinco puntos son obligatorios y el porcentaje cuenta fallos', () => {
  assert.equal(CHECKS_CALIDAD.length, 5)
  const ok = validarChecklist({
    audio: true,
    imagen: true,
    orden: true,
    claridad: false,
    materiales: true,
    notes: '  Mejorar claridad  ',
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.data.notes, 'Mejorar claridad')
  assert.equal(porcentajeChecklist(ok.data), 80)
  assert.deepEqual(
    fallosChecklist(ok.data).map((f) => f.clave),
    ['claridad']
  )
  assert.equal(validarChecklist({ audio: true, imagen: true, orden: true, claridad: true }).ok, false)
  assert.equal(
    validarChecklist({
      audio: true,
      imagen: true,
      orden: true,
      claridad: true,
      materiales: true,
      notes: 'x'.repeat(1001),
    }).ok,
    false
  )
})

test('P3 resumen honesto: sin valoraciones las medias son null y no cero', () => {
  const r = resumenCalidad([sesion()], [], [], AHORA)
  assert.equal(r.valoraciones, 0)
  assert.equal(r.media_clases, null)
  assert.equal(r.media_profesores, null)
  assert.equal(r.clases[0].media_clase, null)
  assert.equal(r.clases[0].media_profesor, null)
  assert.equal(r.clases[0].checklist, null)
  assert.equal(r.profesores.length, 0)
  assert.equal(r.formaciones.length, 0)
  assert.equal(r.alertas.length, 0)
})

test('P3 resumen: clase y profesor se miden por separado, con muestra y agrupados por profesor/formación', () => {
  const r = resumenCalidad(
    [sesion()],
    [
      {
        session_id: SESION_1,
        formation_id: FORMACION,
        class_rating: 5,
        teacher_rating: 3,
        comment: null,
        created_at: '2026-12-21T10:00:00.000Z',
      },
      {
        session_id: SESION_1,
        formation_id: FORMACION,
        class_rating: 3,
        teacher_rating: 5,
        comment: 'Bien',
        created_at: '2026-12-20T10:00:00.000Z',
      },
    ],
    [],
    AHORA
  )
  assert.equal(r.media_clases, 4)
  assert.equal(r.media_profesores, 4)
  assert.equal(r.clases[0].respuestas, 2)
  assert.equal(r.clases[0].media_clase, 4)
  assert.equal(r.clases[0].media_profesor, 4)
  assert.equal(r.clases[0].muestras_profesor, 2)
  assert.equal(r.profesores.length, 1)
  assert.equal(r.profesores[0].nombre, 'Ana')
  assert.equal(r.profesores[0].respuestas, 2)
  assert.equal(r.profesores[0].media, 4)
  assert.equal(r.formaciones[0].nombre, 'Mentoría 2026')
  assert.equal(r.formaciones[0].media, 4)
})

test('P3 avisos: media baja (<4) y caída de al menos 0,5 puntos con muestra mínima en las dos ventanas', () => {
  assert.equal(BAJA_CALIDAD, 4)
  assert.ok(CAIDA_MINIMA > 0)
  assert.ok(MUESTRA_MINIMA_CAIDA >= 2)

  const baja = resumenCalidad(
    [sesion()],
    [
      {
        session_id: SESION_1,
        formation_id: FORMACION,
        class_rating: 2,
        teacher_rating: 3,
        comment: null,
        created_at: '2026-12-21T10:00:00.000Z',
      },
    ],
    [],
    AHORA
  )
  assert.equal(
    baja.alertas.some((a) => a.tipo === 'clase_baja'),
    true
  )
  assert.equal(
    baja.alertas.some((a) => a.tipo === 'profesor_bajo'),
    true
  )

  // Caída: antes 5 y 5 (hace 5-7 semanas), ahora 3 y 4 (esta semana) => -1,5 y muestra 2/2.
  const caida = resumenCalidad(
    [sesion()],
    [
      {
        session_id: SESION_1,
        formation_id: FORMACION,
        class_rating: 3,
        teacher_rating: 3,
        comment: null,
        created_at: '2026-12-21T10:00:00.000Z',
      },
      {
        session_id: SESION_1,
        formation_id: FORMACION,
        class_rating: 4,
        teacher_rating: 4,
        comment: null,
        created_at: '2026-12-19T10:00:00.000Z',
      },
      {
        session_id: SESION_1,
        formation_id: FORMACION,
        class_rating: 5,
        teacher_rating: 5,
        comment: null,
        created_at: '2026-11-20T10:00:00.000Z',
      },
      {
        session_id: SESION_1,
        formation_id: FORMACION,
        class_rating: 5,
        teacher_rating: 5,
        comment: null,
        created_at: '2026-11-18T10:00:00.000Z',
      },
    ],
    [],
    AHORA
  )
  // Media global 4,25 (no baja), pero la tendencia de la clase y del profesor cae y avisa.
  assert.equal(
    caida.alertas.some((a) => a.tipo === 'clase_caida'),
    true
  )
  assert.equal(
    caida.alertas.some((a) => a.tipo === 'profesor_caida'),
    true
  )

  // Con una sola valoración en la ventana anterior no se avisa de caída.
  const pocaMuestra = resumenCalidad(
    [sesion()],
    [
      {
        session_id: SESION_1,
        formation_id: FORMACION,
        class_rating: 3,
        teacher_rating: 3,
        comment: null,
        created_at: '2026-12-21T10:00:00.000Z',
      },
      {
        session_id: SESION_1,
        formation_id: FORMACION,
        class_rating: 4,
        teacher_rating: 4,
        comment: null,
        created_at: '2026-12-19T10:00:00.000Z',
      },
      {
        session_id: SESION_1,
        formation_id: FORMACION,
        class_rating: 5,
        teacher_rating: 5,
        comment: null,
        created_at: '2026-11-20T10:00:00.000Z',
      },
    ],
    [],
    AHORA
  )
  assert.equal(
    pocaMuestra.alertas.some((a) => a.tipo === 'clase_caida'),
    false
  )
})

test('P3 checklist: avisa de los puntos sin cumplir y cuenta checklist guardadas', () => {
  const r = resumenCalidad(
    [sesion(), sesion({ id: SESION_2, title: 'Clase 2' })],
    [],
    [
      {
        session_id: SESION_1,
        audio: true,
        imagen: false,
        orden: true,
        claridad: true,
        materiales: true,
        notes: 'Audio flojo',
        reviewed_at: '2026-12-21T10:00:00.000Z',
      },
    ],
    AHORA
  )
  assert.equal(r.con_checklist, 1)
  const clase1 = r.clases.find((c) => c.id === SESION_1)
  assert.equal(clase1.checklist.porcentaje, 80)
  assert.deepEqual(
    clase1.checklist.fallos.map((f) => f.clave),
    ['imagen']
  )
  assert.equal(
    r.alertas.some((a) => a.tipo === 'checklist' && /Imagen/.test(a.detalle)),
    true
  )
  const clase2 = r.clases.find((c) => c.id === SESION_2)
  assert.equal(clase2.checklist, null)
})

test('P3 migración: tablas, FKs compuestas, checks, RLS restrictiva y sin grants', async () => {
  const sql = await leer('supabase/migrations/20261222210000_student_quality_p3.sql')
  for (const tabla of ['student_sessions', 'student_session_ratings', 'student_session_quality']) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tabla}`))
  }
  assert.match(sql, /kind\s+TEXT NOT NULL DEFAULT 'directa' CHECK \(kind IN \('directa', 'grabada'\)\)/)
  assert.match(sql, /class_rating\s+SMALLINT NOT NULL CHECK \(class_rating BETWEEN 1 AND 5\)/)
  assert.match(sql, /teacher_rating SMALLINT CHECK \(teacher_rating IS NULL OR teacher_rating BETWEEN 1 AND 5\)/)
  assert.match(sql, /UNIQUE \(tenant_id, session_id, formation_id\)/)
  assert.match(sql, /PRIMARY KEY \(tenant_id, session_id\)/)
  assert.match(sql, /FOREIGN KEY \(tenant_id, session_id\)[\s\S]{0,120}ON DELETE CASCADE/)
  assert.match(sql, /FOREIGN KEY \(tenant_id, formation_id\)[\s\S]{0,120}ON DELETE CASCADE/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.%I FROM anon, authenticated/)
  assert.match(sql, /AS RESTRICTIVE FOR ALL/)
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/)
  assert.match(sql, /BEFORE UPDATE ON public\.student_sessions[\s\S]{0,80}handle_updated_at/)
})

test('P3 API: permisos, aislamiento por tenant, error 500 honesto y valoración pública por token', async () => {
  const listado = await leer('app/api/[tenant]/evergreen/students/sessions/route.ts')
  assert.match(listado, /requireTenant/)
  assert.match(listado, /autorizaAlumnos\(sb, t\.role, t\.userId\)/)
  assert.match(listado, /validarSesion\(body\)/)
  assert.match(listado, /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(listado, /created_by: t\.userId/)
  assert.match(listado, /status: 500/)
  assert.doesNotMatch(listado, /resumen: resumenVacio|clases: \[\]/)

  const sesionApi = await leer('app/api/[tenant]/evergreen/students/sessions/[id]/route.ts')
  assert.match(sesionApi, /\.eq\('id', id\)[\s\S]{0,80}\.eq\('tenant_id', tenantId\)/)
  assert.match(sesionApi, /\.eq\('id', id\)[\s\S]{0,80}\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(sesionApi, /La clase no se puede mover a otra formación/)

  const calidad = await leer('app/api/[tenant]/evergreen/students/sessions/[id]/quality/route.ts')
  assert.match(calidad, /validarChecklist\(body\)/)
  assert.match(calidad, /onConflict: 'tenant_id,session_id'/)
  assert.match(calidad, /reviewed_by: t\.userId/)
  assert.match(calidad, /\.eq\('tenant_id', t\.tenantId\)/)

  const servidor = await leer('lib/students/calidad-servidor.ts')
  assert.ok((servidor.match(/\.eq\('tenant_id', tenantId\)/g) ?? []).length >= 4)
  assert.match(servidor, /No se pudo cargar la calidad de clases/)
  assert.match(servidor, /truncated/)

  const hub = await leer('app/api/public-hub/[token]/route.ts')
  assert.match(hub, /from\('student_sessions'\)/)
  assert.match(hub, /from\('student_session_ratings'\)/)
  assert.match(hub, /\.eq\('tenant_id', f\.tenant_id\)[\s\S]{0,120}\.eq\('formation_id', f\.id\)/)
  assert.match(hub, /clases,/)

  const rating = await leer('app/api/public-hub/[token]/ratings/route.ts')
  assert.match(rating, /limitar\(/)
  assert.match(rating, /hubVisible\(/)
  assert.match(rating, /validarValoracion\(body, tieneProfesor\)/)
  assert.match(rating, /onConflict: 'tenant_id,session_id,formation_id'/)
  assert.match(rating, /\.eq\('tenant_id', f\.tenant_id\)[\s\S]{0,120}\.eq\('formation_id', f\.id\)/)
  assert.match(rating, /Cache-Control/)
  assert.doesNotMatch(rating, /console\.log/)

  const fixture = JSON.parse(await leer('tests/fixtures/tablas-con-subcuenta.json')).tablas
  for (const tabla of ['student_sessions', 'student_session_ratings', 'student_session_quality']) {
    assert.ok(fixture.includes(tabla), tabla)
  }
})

test('P3 pantalla, hub y navegación: medias con muestra, «Sin datos», Skeleton y móvil', async () => {
  const pagina = await leer('app/[tenant]/students/calidad/page.tsx')
  assert.match(pagina, /Volver a Alumnos/)
  assert.match(pagina, /Calidad de clases/)
  assert.match(pagina, /significa que ningún alumno ha valorado esa clase/)
  assert.match(pagina, /Nueva clase/)
  assert.match(pagina, /Checklist/)
  assert.match(pagina, /Sin revisar/)
  assert.match(pagina, /Necesitan revisión/)
  assert.match(pagina, /min-h-11/)
  assert.match(pagina, /from '@\/components\/ui\/skeleton'/)
  assert.doesNotMatch(pagina, /dangerouslySetInnerHTML/)
  assert.doesNotMatch(pagina, /text-\[11px\]/)

  const hub = await leer('components/students/HubAlumnoPublico.tsx')
  assert.match(hub, /Tus clases/)
  assert.match(hub, /Valorar clase/)
  assert.match(hub, /Guardar valoración/)
  assert.match(hub, /\/ratings`/)
  assert.match(hub, /min-h-11/)

  const nav = await leer('lib/nav.ts')
  assert.match(nav, /href: '\/students\/calidad'/)
  const permisos = await leer('lib/auth/permissions.ts')
  assert.match(permisos, /\/students\/calidad/)
  const alumnos = await leer('app/[tenant]/students/page.tsx')
  assert.match(alumnos, /`\/\$\{tenant\}\/students\/calidad`/)
})
