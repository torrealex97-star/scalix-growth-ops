import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  asuntoReactivacion,
  construirMensajeReactivacion,
  DIAS_MINIMOS_TRACKING_HUB,
  evaluarSeguimientoAlumno,
  formacionIdDeFuenteAtencion,
  fuenteTareaAtencion,
  hitosDeAlumno,
  HITOS_EXITO,
  HITOS_MANUALES,
  PLANTILLAS_REACTIVACION,
  reglaPrincipal,
  secuenciaReactivacion,
  validarContactoReactivacion,
  validarHitoManual,
} from '../lib/students/seguimiento.ts'

const leer = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const AHORA = new Date('2026-12-22T12:00:00.000Z')
const FORMACION = {
  id: '11111111-1111-4111-8111-111111111111',
  created_at: '2026-12-20T12:00:00.000Z',
  start_date: '2026-12-20',
  access_url: 'https://skool.com/comunidad',
  access_active: true,
  hub_first_view_at: '2026-12-21T12:00:00.000Z',
  hub_last_view_at: '2026-12-21T12:00:00.000Z',
  hub_tracking_since: '2026-12-01T12:00:00.000Z',
}

function evaluar(over = {}) {
  return evaluarSeguimientoAlumno({
    formacion: FORMACION,
    paso: { id: 'paso-1', name: 'Onboarding', category: 'Inicio', is_terminal: false },
    progresoMovedAt: '2026-12-20T12:00:00.000Z',
    impago: false,
    asistencia: null,
    hitos: [],
    ahora: AHORA,
    ...over,
  })
}

test('P2 señales: alumno al día, sin inventar ceros en asistencia ni avance de curso', () => {
  const r = evaluar()
  assert.equal(r.estado, 'al_dia')
  assert.equal(r.prioridad, 'baja')
  assert.equal(r.motivos.length, 0)
  const asistir = r.senales.find((s) => s.clave === 'sin_asistir')
  const resultado = r.senales.find((s) => s.clave === 'sin_resultado')
  assert.equal(asistir.estado, 'sin_datos')
  assert.match(asistir.detalle, /Sin datos de asistencia/)
  assert.equal(resultado.estado, 'sin_datos')
})

test('P2 señales: 7 días sin avanzar alerta media; 14 días alerta alta', () => {
  const siete = evaluar({ progresoMovedAt: '2026-12-15T12:00:00.000Z' })
  const s7 = siete.senales.find((s) => s.clave === 'sin_avanzar')
  assert.equal(s7.estado, 'alerta')
  assert.equal(s7.gravedad, 'media')
  assert.equal(siete.estado, 'en_riesgo')
  assert.equal(siete.prioridad, 'media')

  const catorce = evaluar({ progresoMovedAt: '2026-12-08T12:00:00.000Z' })
  const s14 = catorce.senales.find((s) => s.clave === 'sin_avanzar')
  assert.equal(s14.estado, 'alerta')
  assert.equal(s14.gravedad, 'alta')
  assert.equal(catorce.prioridad, 'alta')
})

test('P2 señales: hub sin visita solo alerta tras ventana suficiente; antes es sin datos', () => {
  const poco = evaluar({
    formacion: {
      ...FORMACION,
      hub_first_view_at: null,
      hub_last_view_at: null,
      hub_tracking_since: '2026-12-19T12:00:00.000Z',
    },
  })
  const sPoco = poco.senales.find((s) => s.clave === 'sin_entrar_hub')
  assert.equal(sPoco.estado, 'sin_datos')
  assert.match(sPoco.detalle, /histórico suficiente/)
  assert.equal(poco.estado, 'al_dia')

  const suficiente = evaluar({
    formacion: {
      ...FORMACION,
      hub_first_view_at: null,
      hub_last_view_at: null,
      hub_tracking_since: '2026-12-15T12:00:00.000Z',
    },
  })
  const sSuf = suficiente.senales.find((s) => s.clave === 'sin_entrar_hub')
  assert.equal(sSuf.estado, 'alerta')
  assert.equal(DIAS_MINIMOS_TRACKING_HUB, 7)
  assert.equal(suficiente.estado, 'en_riesgo')

  const vieja = evaluar({
    formacion: { ...FORMACION, hub_last_view_at: '2026-12-10T12:00:00.000Z' },
  })
  assert.equal(vieja.senales.find((s) => s.clave === 'sin_entrar_hub').estado, 'alerta')

  const sinTracking = evaluar({
    formacion: {
      ...FORMACION,
      hub_first_view_at: null,
      hub_last_view_at: null,
      hub_tracking_since: null,
    },
  })
  assert.equal(sinTracking.senales.find((s) => s.clave === 'sin_entrar_hub').estado, 'sin_datos')
})

test('P2 señales: impago manda como urgente; lectura nula es sin datos', () => {
  const impago = evaluar({ impago: true, progresoMovedAt: '2026-12-01T12:00:00.000Z' })
  assert.equal(impago.estado, 'en_riesgo')
  assert.equal(impago.prioridad, 'urgente')
  assert.equal(reglaPrincipal(impago), 'impago')
  assert.ok(impago.motivos.length >= 2)

  const sinLectura = evaluar({ impago: null })
  const s = sinLectura.senales.find((x) => x.clave === 'impago')
  assert.equal(s.estado, 'sin_datos')
  assert.equal(sinLectura.estado, 'al_dia')
})

test('P2 señales: asistencia real baja alerta; éxito exige no tener alertas pendientes', () => {
  const baja = evaluar({ asistencia: { asistidas: 2, total: 10 } })
  assert.equal(baja.senales.find((s) => s.clave === 'sin_asistir').estado, 'alerta')
  assert.equal(baja.estado, 'en_riesgo')
  const correcta = evaluar({ asistencia: { asistidas: 8, total: 10 } })
  assert.equal(correcta.senales.find((s) => s.clave === 'sin_asistir').estado, 'ok')

  const terminal = evaluar({
    paso: { id: 'fin', name: 'Formación finalizada', category: 'Cierre', is_terminal: true },
  })
  assert.equal(terminal.estado, 'exito')
  assert.equal(terminal.prioridad, 'baja')

  const terminalImpago = evaluar({
    paso: { id: 'fin', name: 'Formación finalizada', category: 'Cierre', is_terminal: true },
    impago: true,
  })
  assert.equal(terminalImpago.estado, 'en_riesgo')
  assert.equal(terminalImpago.prioridad, 'urgente')

  const conResultado = evaluar({
    hitos: [{ milestone: 'primer_resultado', achieved_at: '2026-12-21T12:00:00.000Z' }],
  })
  assert.equal(conResultado.estado, 'exito')
  assert.equal(conResultado.senales.find((s) => s.clave === 'sin_resultado').estado, 'ok')
})

test('P2 hitos: catálogo, automáticos derivados de la ficha y solo manuales validados', () => {
  assert.equal(HITOS_EXITO.length, 5)
  assert.deepEqual(HITOS_MANUALES, ['primer_modulo', 'clase_asistida', 'primer_resultado'])
  const hitos = hitosDeAlumno(FORMACION, [])
  assert.equal(hitos.find((h) => h.clave === 'acceso_entregado').completado, true)
  assert.equal(hitos.find((h) => h.clave === 'primera_conexion').completado, true)
  assert.equal(hitos.find((h) => h.clave === 'primer_modulo').completado, false)
  assert.equal(hitos.filter((h) => h.completado).length, 2)
  assert.equal(validarHitoManual('primer_modulo').ok, true)
  assert.equal(validarHitoManual('acceso_entregado').ok, false)
  assert.equal(validarHitoManual('primera_conexion').ok, false)
  assert.equal(validarHitoManual('otro').ok, false)
})

test('P2 reactivación: mensaje limpio, plantillas válidas y contacto validado', () => {
  assert.equal(PLANTILLAS_REACTIVACION.length, 3)
  const msg = construirMensajeReactivacion('primer_contacto', {
    nombre: '  Ana\nPérez  ',
    formacion: 'Mentoría 2026',
  })
  assert.match(msg, /Hola Ana Pérez:/)
  assert.match(msg, /Mentoría 2026/)
  assert.doesNotMatch(msg, /\n/)
  assert.match(asuntoReactivacion('seguimiento', 'Mentoría 2026'), /Seguimos pendientes de ti/)
  assert.throws(() => construirMensajeReactivacion('otra', { nombre: 'Ana', formacion: 'X' }))

  const ok = validarContactoReactivacion({
    channel: 'whatsapp',
    templateKey: 'ultimo_aviso',
    outcome: 'sin_respuesta',
    notes: '  Leído  ',
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.data.notes, 'Leído')
  assert.equal(
    validarContactoReactivacion({ channel: 'sms', templateKey: 'seguimiento', outcome: 'enviado' }).ok,
    false
  )
  assert.equal(validarContactoReactivacion({ channel: 'email', templateKey: 'x', outcome: 'enviado' }).ok, false)
  assert.equal(validarContactoReactivacion({ channel: 'email', templateKey: 'seguimiento', outcome: 'x' }).ok, false)
  assert.equal(
    validarContactoReactivacion({
      channel: 'email',
      templateKey: 'seguimiento',
      outcome: 'enviado',
      notes: 'x'.repeat(1001),
    }).ok,
    false
  )
})

test('P2 secuencia: 3 toques, se detiene al responder o decir que no, y no duplica tareas', () => {
  assert.equal(secuenciaReactivacion([]).plantilla, 'primer_contacto')
  assert.equal(
    secuenciaReactivacion([
      { template_key: 'primer_contacto', outcome: 'sin_respuesta', contacted_at: '2026-12-19T10:00:00Z' },
    ]).plantilla,
    'seguimiento'
  )
  assert.equal(
    secuenciaReactivacion([
      { template_key: 'seguimiento', outcome: 'sin_respuesta', contacted_at: '2026-12-20T10:00:00Z' },
      { template_key: 'primer_contacto', outcome: 'sin_respuesta', contacted_at: '2026-12-19T10:00:00Z' },
    ]).plantilla,
    'ultimo_aviso'
  )
  const completa = secuenciaReactivacion([
    { template_key: 'ultimo_aviso', outcome: 'sin_respuesta', contacted_at: '2026-12-21T10:00:00Z' },
    { template_key: 'seguimiento', outcome: 'sin_respuesta', contacted_at: '2026-12-20T10:00:00Z' },
    { template_key: 'primer_contacto', outcome: 'sin_respuesta', contacted_at: '2026-12-19T10:00:00Z' },
  ])
  assert.equal(completa.estado, 'completada')
  assert.equal(completa.plantilla, null)
  assert.equal(
    secuenciaReactivacion([
      { template_key: 'primer_contacto', outcome: 'respondido', contacted_at: '2026-12-19T10:00:00Z' },
    ]).estado,
    'detenida'
  )
  assert.equal(
    secuenciaReactivacion([
      { template_key: 'primer_contacto', outcome: 'no_interesado', contacted_at: '2026-12-19T10:00:00Z' },
    ]).estado,
    'detenida'
  )

  const fuente = fuenteTareaAtencion(FORMACION.id, 'sin_entrar_hub')
  assert.ok(fuente.length <= 80)
  assert.equal(formacionIdDeFuenteAtencion(fuente), FORMACION.id)
  assert.equal(formacionIdDeFuenteAtencion('manual'), null)
})

test('P2 migración: visitas al hub, hitos, contacto, tareas idempotentes, RLS restrictiva y sin grants', async () => {
  const sql = await leer('supabase/migrations/20261222200000_student_success_p2.sql')
  assert.match(sql, /ADD COLUMN IF NOT EXISTS hub_first_view_at TIMESTAMPTZ/)
  assert.match(sql, /ADD COLUMN IF NOT EXISTS hub_last_view_at TIMESTAMPTZ/)
  assert.match(sql, /ADD COLUMN IF NOT EXISTS hub_tracking_since TIMESTAMPTZ NOT NULL DEFAULT now\(\)/)
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.student_formation_milestones/)
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.student_outreach_log/)
  assert.match(sql, /UNIQUE \(tenant_id, formation_id, milestone\)/)
  assert.match(sql, /FOREIGN KEY \(tenant_id, formation_id\)[\s\S]{0,100}ON DELETE CASCADE/)
  assert.match(sql, /source\s+TEXT NOT NULL DEFAULT 'manual' CHECK \(source IN \('auto', 'manual'\)\)/)
  assert.match(sql, /outcome\s+TEXT NOT NULL/)
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS tasks_alumno_atencion_uidx[\s\S]{0,180}stage <> 'hecho'/)
  assert.match(sql, /student_formations_hitos_automaticos/)
  assert.match(sql, /SECURITY DEFINER[\s\S]{0,80}SET search_path = public/)
  assert.match(sql, /AFTER INSERT OR UPDATE OF access_url, hub_first_view_at ON public\.student_formations/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.%I FROM anon, authenticated/)
  assert.match(sql, /AS RESTRICTIVE FOR ALL/)
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/)
})

test('P2 API: permisos, aislamiento por tenant, honestidad sin datos y hub con visita real', async () => {
  const atencion = await leer('app/api/[tenant]/evergreen/students/attention/route.ts')
  assert.match(atencion, /requireTenant/)
  assert.match(atencion, /autorizaAlumnos\(sb, t\.role, t\.userId\)/)
  assert.match(atencion, /cargarAtencion\(sb, t\.tenantId\)/)
  assert.match(atencion, /status: 500/)
  assert.doesNotMatch(atencion, /alumnos: \[\]/)

  const servidor = await leer('lib/students/seguimiento-servidor.ts')
  assert.ok((servidor.match(/\.eq\('tenant_id', tenantId\)/g) ?? []).length >= 7)
  assert.match(servidor, /\.eq\('sales\.contacts\.tenant_id', tenantId\)/)
  assert.match(servidor, /student_formation_milestones[\s\S]{0,160}\.eq\('tenant_id', tenantId\)/)
  assert.match(servidor, /student_outreach_log[\s\S]{0,160}\.eq\('tenant_id', tenantId\)/)
  assert.match(servidor, /asistencia: null/)
  assert.match(servidor, /impago: ventasConImpago\.has\(f\.sale_id\)/)
  assert.match(servidor, /No se pudo cargar la atención/)
  assert.doesNotMatch(servidor, /\.limit\(500\)/)
  assert.match(servidor, /hubVisible\(/)
  assert.match(servidor, /formacionIdDeFuenteAtencion/)

  const outreach = await leer('app/api/[tenant]/evergreen/students/formations/[id]/outreach/route.ts')
  assert.match(outreach, /requireTenant/)
  assert.match(outreach, /autorizaAlumnos/)
  assert.match(outreach, /validarContactoReactivacion/)
  assert.match(outreach, /construirMensajeReactivacion/)
  assert.match(outreach, /leerFormacionParaReactivacion\(sb, t\.tenantId, id\)/)
  assert.match(outreach, /tenant_id: t\.tenantId/)
  assert.match(outreach, /created_by: t\.userId/)
  assert.doesNotMatch(outreach, /sendEmail|resend|fetch\(/)

  const hitos = await leer('app/api/[tenant]/evergreen/students/formations/[id]/milestones/route.ts')
  assert.match(hitos, /validarHitoManual/)
  assert.match(hitos, /source: 'manual'/)
  assert.match(hitos, /source === 'auto'/)
  assert.match(hitos, /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(hitos, /\.eq\('formation_id', id\)/)

  const tareas = await leer('app/api/[tenant]/evergreen/students/attention/tasks/route.ts')
  assert.match(tareas, /autorizaAlumnos/)
  assert.match(tareas, /fuenteTareaAtencion/)
  assert.match(tareas, /reglaPrincipal/)
  assert.match(tareas, /\.from\('tasks'\)/)
  assert.match(tareas, /\.neq\('stage', 'hecho'\)/)
  assert.match(tareas, /assignee_id: t\.userId/)
  assert.match(tareas, /tenant_id: t\.tenantId/)
  assert.match(tareas, /ya_existia/)
  assert.match(tareas, /Señales sin datos:/)
  assert.match(tareas, /error\.code === '23505'/)

  const publica = await leer('app/api/public-hub/[token]/route.ts')
  assert.match(publica, /hub_first_view_at, hub_last_view_at, hub_tracking_since/)
  assert.match(publica, /hub_last_view_at: ahora/)
  assert.match(publica, /\.eq\('id', f\.id\)[\s\S]{0,80}\.eq\('tenant_id', f\.tenant_id\)/)
  assert.match(publica, /console\.error\('\[public-hub\] no se pudo registrar la visita:/)
  assert.doesNotMatch(publica, /console\.log/)

  const fixture = JSON.parse(await leer('tests/fixtures/tablas-con-subcuenta.json')).tablas
  assert.ok(fixture.includes('student_formation_milestones'))
  assert.ok(fixture.includes('student_outreach_log'))
})

test('P2 pantalla y navegación: bandeja completa, móvil y sin HTML inseguro', async () => {
  const pagina = await leer('app/[tenant]/students/atencion/page.tsx')
  assert.match(pagina, /Volver a Alumnos/)
  assert.match(pagina, /Necesitan atención/)
  assert.match(pagina, /Un hueco se muestra como «sin datos», nunca como\s+cero/)
  assert.match(pagina, /Journey 0 → éxito/)
  assert.match(pagina, /Crear tarea/)
  assert.match(pagina, /Registrar contacto/)
  assert.match(pagina, /mailto:/)
  assert.match(pagina, /https:\/\/wa\.me\//)
  assert.match(pagina, /Guardar contacto/)
  assert.match(pagina, /min-h-11/)
  assert.match(pagina, /Sin datos/)
  assert.doesNotMatch(pagina, /dangerouslySetInnerHTML/)

  const nav = await leer('lib/nav.ts')
  assert.match(nav, /href: '\/students\/atencion'/)
  const permisos = await leer('lib/auth/permissions.ts')
  assert.match(permisos, /\/students\/atencion/)
  const alumnos = await leer('app/[tenant]/students/page.tsx')
  assert.match(alumnos, /`\/\$\{tenant\}\/students\/atencion`/)
})
