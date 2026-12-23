import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import { asegurarCodigoTracking } from '@/lib/tracking/provision'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')
const sinComentarios = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')

// Cliente Supabase falso: `escrito` es lo que devuelve el UPDATE condicional (filas afectadas) y
// `ganador` lo que lee después si otra petición se adelantó.
function fakeSb({ escrito = null, ganador = null, updateError = null } = {}) {
  const log = { updates: [], filtros: [], lecturas: 0 }
  const sb = {
    from(tabla) {
      assert.equal(tabla, 'users')
      return {
        update(valores) {
          const q = {
            eq(col, val) {
              log.filtros.push(['eq', col, val])
              return q
            },
            or(expr) {
              log.filtros.push(['or', expr])
              return q
            },
            select: async () => {
              log.updates.push(valores)
              return { data: escrito ? [{ tracking_code: escrito }] : [], error: updateError }
            },
          }
          return q
        },
        select() {
          return {
            eq: () => ({
              maybeSingle: async () => {
                log.lecturas++
                return { data: ganador ? { tracking_code: ganador } : null, error: null }
              },
            }),
          }
        },
      }
    },
  }
  return { sb, log }
}

test('un setter sin código recibe uno y la escritura es condicional (nunca pisa uno existente)', async () => {
  const { sb, log } = fakeSb({ escrito: 'abc23xyz' })
  const r = await asegurarCodigoTracking(sb, { userId: 'u1', roleKey: 'setter' }, async () => 'abc23xyz')
  assert.deepEqual(r, { ok: true, codigo: 'abc23xyz', creado: true })
  assert.deepEqual(log.updates, [{ tracking_code: 'abc23xyz' }])
  assert.deepEqual(log.filtros, [
    ['eq', 'id', 'u1'],
    ['or', 'tracking_code.is.null,tracking_code.eq.'],
  ])
})

test('una persona que ya tiene código lo conserva: ni se genera ni se escribe nada', async () => {
  const { sb, log } = fakeSb()
  let generado = false
  const r = await asegurarCodigoTracking(sb, { userId: 'u1', roleKey: 'closer', codigoActual: ' KEEP1 ' }, async () => {
    generado = true
    return 'otro'
  })
  assert.deepEqual(r, { ok: true, codigo: 'KEEP1', creado: false })
  assert.equal(generado, false)
  assert.equal(log.updates.length, 0)
})

test('roles sin atribución (admin, director) no reciben código', async () => {
  for (const roleKey of ['admin', 'director', '', null, undefined]) {
    const { sb, log } = fakeSb()
    const r = await asegurarCodigoTracking(sb, { userId: 'u1', roleKey }, async () => 'no')
    assert.deepEqual(r, { ok: true, codigo: null, creado: false })
    assert.equal(log.updates.length, 0)
  }
})

test('los cuatro roles de atribución reciben código', async () => {
  for (const roleKey of ['setter', 'closer', 'cold_caller', 'affiliate']) {
    const { sb } = fakeSb({ escrito: 'nuevo123' })
    const r = await asegurarCodigoTracking(sb, { userId: 'u1', roleKey }, async () => 'nuevo123')
    assert.equal(r.ok && r.creado, true, roleKey)
  }
})

test('carrera: si otra petición asignó el código antes, se devuelve el ganador sin pisarlo', async () => {
  const { sb, log } = fakeSb({ escrito: null, ganador: 'GANADOR1' })
  const r = await asegurarCodigoTracking(sb, { userId: 'u1', roleKey: 'setter' }, async () => 'perdedor')
  assert.deepEqual(r, { ok: true, codigo: 'GANADOR1', creado: false })
  assert.equal(log.lecturas, 1)
})

test('un error de la BD se propaga, no se traga', async () => {
  const { sb } = fakeSb({ updateError: { message: 'boom' } })
  const r = await asegurarCodigoTracking(sb, { userId: 'u1', roleKey: 'setter' }, async () => 'x')
  assert.deepEqual(r, { ok: false, error: 'boom' })
})

test('la invitación asegura el código SIN regenerarlo antes del upsert (reinvitar no rompe enlaces)', () => {
  const invite = sinComentarios(leer('app/api/[tenant]/evergreen/invite/route.ts'))
  assert.match(invite, /asegurarCodigoTracking\(/)
  assert.doesNotMatch(invite, /generateUniqueTrackingCode/, 'ya no se genera a ciegas: se asegura de forma condicional')
  assert.doesNotMatch(invite, /tracking_code:\s*trackingCode/, 'el upsert del perfil no puede pisar el código')
  // El código tiene que existir antes de crear la ficha de colaborador (la usa como código público).
  assert.ok(invite.indexOf('asegurarCodigoTracking(') < invite.indexOf('asegurarFichaColaborador('))
})

test('la invitación no deja la ficha a medias si falla el código de tracking', () => {
  const invite = sinComentarios(leer('app/api/[tenant]/evergreen/invite/route.ts'))
  assert.match(invite, /if \(!codigo\.ok\) \{[\s\S]{0,400}status: 500/)
})

test('el directorio comisionable asigna código a quien entró sin él, antes de responder', () => {
  const route = sinComentarios(leer('app/api/[tenant]/evergreen/colaboradores/route.ts'))
  const get = route.slice(route.indexOf('export async function GET'), route.indexOf('export async function POST'))
  assert.match(get, /asegurarCodigoTracking\(/)
  assert.ok(get.indexOf('asegurarCodigoTracking(') < get.indexOf('personasComisionables }'))
  // Cada persona se resuelve dentro del tenant ANTES de tocar nada (tenant_members → users).
  assert.ok(get.indexOf(".from('tenant_members')") < get.indexOf('asegurarCodigoTracking('))
})

test('el panel enseña el código personal de cada persona del equipo', () => {
  const page = leer('app/[tenant]/marketing/afiliados/afiliados/page.tsx')
  assert.match(page, /Código personal:/)
})
