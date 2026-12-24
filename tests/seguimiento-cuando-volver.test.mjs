import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { atajosDeFecha, cuboDe, textoCuando, tiraDeDias } from '../lib/agenda/cuando-volver.ts'
import { anexarNota } from '../lib/agenda/notas.ts'
import { businessInstant } from '../lib/dates/business.ts'

const AHORA = new Date('2026-12-24T12:00:00Z') // jueves, 13:00 en España
const leer = (p) => readFileSync(p, 'utf8')

test('la fecha escrita es hora del negocio, en invierno, en verano y en el cambio de hora', () => {
  assert.equal(businessInstant('2026-12-25', '10:00').toISOString(), '2026-12-25T09:00:00.000Z')
  assert.equal(businessInstant('2026-07-01', '10:00').toISOString(), '2026-07-01T08:00:00.000Z')
  assert.equal(businessInstant('2026-10-25', '10:00').toISOString(), '2026-10-25T09:00:00.000Z')
  assert.equal(businessInstant('2026-02-30', '10:00'), null)
  assert.equal(businessInstant('2026-02-20', '25:00'), null)
  assert.equal(businessInstant('2026-02-20', ''), null)
})

test('cada fecha cae en un solo día, contado en España', () => {
  assert.equal(cuboDe(null, AHORA), 'sin_fecha')
  assert.equal(cuboDe('2026-12-23T22:30:00Z', AHORA), 'atrasado')
  assert.equal(cuboDe('2026-12-23T23:30:00Z', AHORA), 'hoy') // ya es día 24 en España
  assert.equal(cuboDe('2026-12-24T08:00:00Z', AHORA), 'hoy') // de esta mañana: sigue siendo hoy
  assert.equal(cuboDe('2026-12-30T10:00:00Z', AHORA), '2026-12-30')
  assert.equal(cuboDe('2026-12-31T10:00:00Z', AHORA), 'despues')
})

test('la tira reparte a todos sin perder ni repetir a nadie', () => {
  const fechas = [null, '2026-12-20T10:00:00Z', '2026-12-24T16:00:00Z', '2026-12-28T09:00:00Z', '2027-02-01T09:00:00Z']
  const tira = tiraDeDias(fechas, AHORA)
  assert.equal(tira.length, 10)
  assert.equal(
    tira.reduce((s, d) => s + d.n, 0),
    fechas.length
  )
  assert.deepEqual(
    tira.map((d) => d.nombre),
    ['Atrasados', 'Hoy', 'vie 25', 'sáb 26', 'dom 27', 'lun 28', 'mar 29', 'mié 30', 'Después', 'Sin fecha']
  )
})

test('el texto dice cuándo sin tener que calcularlo', () => {
  assert.equal(textoCuando(null, AHORA), 'Poner fecha')
  assert.equal(textoCuando('2026-12-23T10:00:00Z', AHORA), 'Atrasado 1 día')
  assert.equal(textoCuando('2026-12-22T10:00:00Z', AHORA), 'Atrasado 2 días')
  assert.equal(textoCuando('2026-12-24T16:00:00Z', AHORA), 'Hoy 17:00')
  assert.equal(textoCuando('2026-12-25T09:00:00Z', AHORA), 'vie 25 · 10:00')
})

test('siempre hay cuatro atajos, futuros y en días distintos', () => {
  assert.deepEqual(
    atajosDeFecha(AHORA).map((a) => a.texto),
    ['Hoy 18:00', 'Mañana 10:00', 'En 3 días', 'Lunes 10:00']
  )
  for (let d = 0; d < 14; d++)
    for (const h of [0, 9, 17, 22]) {
      const now = new Date(Date.UTC(2026, 11, 20 + d, h, 30))
      const a = atajosDeFecha(now)
      assert.equal(a.length, 4)
      assert.ok(a.every((x) => new Date(x.cuando) > now))
      assert.equal(new Set(a.map((x) => x.cuando.slice(0, 10))).size, 4)
    }
})

test('lo que dijo se añade a las notas sin borrar lo anterior ni repetirlo', () => {
  assert.equal(anexarNota('Quiere 3 cuotas', 'Cobra el 28'), 'Quiere 3 cuotas\n\nCobra el 28')
  assert.equal(anexarNota('Cobra el 28', 'Cobra el 28'), 'Cobra el 28')
  assert.equal(anexarNota(null, ' x '), 'x')
  assert.equal(anexarNota('No asistió', 'No'), 'No asistió\n\nNo')
  assert.equal(anexarNota('uno\n\ndos\n\ntres', 'dos'), 'uno\n\ndos\n\ntres')
  assert.equal(anexarNota('a', ''), 'a')
})

test('la ruta exige rol, cita propia y la subcuenta, y deja rastro', () => {
  const r = leer('app/api/[tenant]/evergreen/appointments/followup-at/route.ts')
  assert.match(r, /requireTenant\(tenant\)/)
  assert.match(r, /EQUIPO\.includes\(role\)/)
  assert.match(r, /scope !== 'team' && appt\.setter_id !== t\.userId && appt\.closer_id !== t\.userId/)
  assert.equal(r.split(".eq('tenant_id', t.tenantId)").length - 1, 2)
  assert.match(r, /from\('audit_logs'\)/)
})

test('al cerrar o descualificar se quita la fecha, y la campana solo lee lo suyo', () => {
  assert.match(
    leer('app/api/[tenant]/evergreen/appointments/followup-stage/route.ts'),
    /ETAPAS_TERMINADAS\.includes\([\w]+\)\) update\.followup_at = null/
  )
  const campana = leer('components/os/Header.tsx')
  assert.match(campana, /\.lte\('followup_at'/)
  assert.match(campana, /if \(!isLeadership\(role\)\) q = q\.or\(`setter_id\.eq/)
  assert.match(campana, /limit\(TOPE_SEGUIMIENTOS\)/)
})
