import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ESPERAS_REINTENTO_MINUTOS,
  etiquetaEventoAcceso,
  esEventoAccesoOutbox,
  MAX_INTENTOS_ACCESO,
  textoAvisoAccesos,
  trasFalloAcceso,
} from '../lib/students/accesos-outbox.ts'

const leer = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const AHORA = new Date('2026-12-27T12:00:00.000Z')

test('P8 outbox: eventos, etiquetas y espera creciente hasta agotar reintentos', () => {
  assert.equal(esEventoAccesoOutbox('contract.signed'), true)
  assert.equal(esEventoAccesoOutbox('course_access.grant'), true)
  assert.equal(esEventoAccesoOutbox('course_access.revoke'), true)
  assert.equal(esEventoAccesoOutbox('otra.cosa'), false)
  assert.match(etiquetaEventoAcceso('contract.signed'), /Contrato firmado/)
  assert.match(etiquetaEventoAcceso('course_access.grant'), /Conceder acceso/)
  assert.match(etiquetaEventoAcceso('course_access.revoke'), /Revocar acceso/)

  const primero = trasFalloAcceso(1, AHORA)
  assert.equal(primero.status, 'pending')
  assert.equal(primero.nextRetryAt.getTime(), AHORA.getTime() + ESPERAS_REINTENTO_MINUTOS[0] * 60_000)
  const ultimo = trasFalloAcceso(ESPERAS_REINTENTO_MINUTOS.length, AHORA)
  assert.equal(ultimo.status, 'pending')
  const agotado = trasFalloAcceso(MAX_INTENTOS_ACCESO, AHORA)
  assert.equal(agotado.status, 'failed')
  assert.equal(agotado.nextRetryAt, null)
})

test('P8 aviso: nombra fallidos y pendientes sin esconder ninguno', () => {
  assert.match(textoAvisoAccesos(1, 1), /1 acceso fallido/)
  assert.match(textoAvisoAccesos(3, 1), /1 acceso fallido y 2 accesos en reintento/)
  assert.match(textoAvisoAccesos(2, 0), /2 accesos en reintento/)
})

test('P8 migración: tabla aislada, RLS RESTRICTIVE, sin grants y un único pendiente por contrato o venta', async () => {
  const sql = await leer('supabase/migrations/20261227130000_student_access_outbox.sql')
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.student_access_outbox/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.%I FROM anon, authenticated/)
  assert.match(sql, /AS RESTRICTIVE FOR ALL/)
  assert.match(sql, /student_access_outbox_contrato_pendiente_idx/)
  assert.match(sql, /student_access_outbox_venta_pendiente_idx/)
})

test('P8 los fallos reales se registran y el cron reintenta con el envío correcto', async () => {
  const sign = await leer('app/api/public-contracts/sign-student/[token]/route.ts')
  assert.match(sign, /registrarFalloAcceso\(sb,/)
  assert.match(sign, /event: 'contract\.signed'/)
  assert.match(sign, /!webhook\.ok && !webhook\.skipped/)

  const access = await leer('app/api/[tenant]/evergreen/students/course-access/route.ts')
  assert.match(access, /registrarFalloAcceso\(sb,/)
  assert.match(access, /action === 'grant' \? 'course_access\.grant' : 'course_access\.revoke'/)

  assert.match(access, /resolverFalloAcceso\(sb,/)
  assert.match(access, /event: action === 'grant' \? 'course_access\.grant' : 'course_access\.revoke'/)

  const recovery = await leer('lib/recovery/acceso.ts')
  assert.match(recovery, /event: 'course_access\.revoke'/)
  assert.match(recovery, /event: 'course_access\.grant'/)
  assert.match(recovery, /resolverFalloAcceso\(sb, \{ tenantId, event: 'course_access\.revoke'/)
  assert.match(recovery, /resolverFalloAcceso\(sb, \{ tenantId, event: 'course_access\.grant'/)

  const cron = await leer('app/api/[tenant]/evergreen/cron/reminders/route.ts')
  assert.match(cron, /reintentarOutboxAccesos\(sb,/)
  assert.match(cron, /accessOutbox/)

  const servidor = await leer('lib/students/accesos-outbox-servidor.ts')
  assert.match(servidor, /fireOnboardingWebhook\(env,/)
  assert.match(servidor, /fireCourseAccessWebhook\(env, action,/)
  assert.match(servidor, /sendStudentOnboardingEmail/)
  assert.match(servidor, /accesos_enviados_at: ahora/)
  assert.doesNotMatch(servidor, /\bany\b/)

  // Reintentos idempotentes: se reclama la fila con UPDATE condicional antes de enviar y el
  // correo de accesos solo sale si el contrato aún no tenía accesos_enviados_at.
  assert.match(servidor, /async function reclamarFila/)
  assert.match(servidor, /\.eq\('attempts', fila\.attempts\)/)
  assert.match(servidor, /\.lte\('next_retry_at', ahoraIso\)/)
  assert.match(servidor, /const reclamada = await reclamarFila\(sb, fila/)
  assert.match(servidor, /\.is\('accesos_enviados_at', null\)/)
  assert.match(servidor, /if \(!marcados\?\.length\) return/)
  assert.match(servidor, /res\.skipped/)
  assert.match(servidor, /export async function resolverFalloAcceso/)
  assert.match(servidor, /status: 'sent', sent_at: new Date\(\)\.toISOString\(\), last_error: null/)
  assert.doesNotMatch(servidor, /42P01|PGRST205/, 'la tabla ya existe: un error de lectura no puede ser un cero')
  assert.match(servidor, /reintentarAvisosTenant\([\s\S]*?deadline = Date\.now\(\) \+ 15_000/)

  // El cron comparte un solo presupuesto global para no superar maxDuration=60.
  assert.match(cron, /const finGlobal = Date\.now\(\) \+ 8_000/)
  assert.match(cron, /deadline: Math\.min\(finGlobal, Date\.now\(\) \+ 2_000\)/)
  assert.match(cron, /sweepPendingDeliveries\(sb, finGlobal\)/)
})

test('P8 aviso imposible de ignorar para responsables y manual retry', async () => {
  const ruta = await leer('app/api/[tenant]/evergreen/students/access-alerts/route.ts')
  assert.match(ruta, /autorizaAlumnos\(sb, t\.role, t\.userId\)/)
  assert.match(ruta, /export async function GET/)
  assert.match(ruta, /export async function POST/)
  assert.match(ruta, /reintentarAvisosTenant\(a\.sb, a\.t\.tenantId\)/)

  const aviso = await leer('components/os/AvisosAccesos.tsx')
  assert.match(aviso, /role="alert"/)
  assert.match(aviso, /aria-live="assertive"/)
  assert.match(aviso, /bg-red-600/)
  assert.match(aviso, /Reintentar ahora/)
  assert.match(ruta, /textoAvisoAccesos/)
  assert.match(ruta, /export const maxDuration = 30/)

  const layout = await leer('app/[tenant]/layout.tsx')
  assert.match(layout, /puedeGestionarAlumnos\(rolUsuario\)/)
  assert.match(layout, /<AvisosAccesos tenant=\{tenant\} puedeVer=\{verAvisosAccesos\} \/>/)
})
