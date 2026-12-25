// Datos privados de una persona (sueldo, DNI, dirección, email personal) en `user_private`, no en `users`.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { anexarPrivados, faltaTablaPrivada, guardarPrivados } from '../lib/user-private.ts'

// Cliente de mentira: encadena select/in y devuelve lo que se le diga.
const lector = (respuesta) => ({
  from: (tabla) => {
    assert.equal(tabla, 'user_private')
    return { select: () => ({ in: async () => respuesta }) }
  },
})

test('anexarPrivados: los datos de user_private mandan sobre lo que traiga users', async () => {
  const sb = lector({ data: [{ user_id: 'u1', base_salary: 1800, personal_email: 'a@example.test' }], error: null })
  const [u1, u2] = await anexarPrivados(sb, [
    { id: 'u1', full_name: 'Una', base_salary: 1 },
    { id: 'u2', full_name: 'Otra', base_salary: 7 },
  ])
  assert.equal(u1.base_salary, 1800)
  assert.equal(u1.personal_email, 'a@example.test')
  assert.equal(u1.full_name, 'Una')
  assert.equal(u2.base_salary, 7, 'sin fila privada se queda lo que había')
})

test('anexarPrivados: un null privado es un dato (no se rellena con el valor viejo de users)', async () => {
  const sb = lector({ data: [{ user_id: 'u1', base_salary: null }], error: null })
  const [u1] = await anexarPrivados(sb, [{ id: 'u1', base_salary: 999 }])
  assert.equal(u1.base_salary, null)
})

test('anexarPrivados: si user_private aún no existe, devuelve las filas tal cual (despliegue antes que la migración)', async () => {
  const sb = lector({ data: null, error: { code: '42P01', message: 'relation "public.user_private" does not exist' } })
  const filas = [{ id: 'u1', base_salary: 5 }]
  assert.deepEqual(await anexarPrivados(sb, filas), filas)
})

test('faltaTablaPrivada reconoce los dos errores de «no existe» y no confunde otros', () => {
  assert.equal(faltaTablaPrivada({ code: '42P01', message: 'x' }), true)
  assert.equal(faltaTablaPrivada({ code: 'PGRST205', message: 'x' }), true)
  assert.equal(faltaTablaPrivada({ code: '42501', message: 'permission denied for table user_private' }), false)
  assert.equal(faltaTablaPrivada(null), false)
})

test('guardarPrivados: upsert por user_id solo con los campos privados que vienen', async () => {
  let recibido
  const sb = {
    from: (t) => ({
      upsert: async (fila, opts) => ((recibido = { t, fila, opts }), { error: null }),
    }),
  }
  const r = await guardarPrivados(sb, 'u1', { base_salary: 2000, nombre_inventado: 'x' })
  assert.equal(r.error, null)
  assert.equal(recibido.t, 'user_private')
  assert.equal(recibido.fila.user_id, 'u1')
  assert.equal(recibido.fila.base_salary, 2000)
  assert.equal('nombre_inventado' in recibido.fila, false)
  assert.deepEqual(recibido.opts, { onConflict: 'user_id' })
})

test('guardarPrivados: sin campos privados no escribe nada', async () => {
  const sb = {
    from: () => {
      throw new Error('no debía tocar la base')
    },
  }
  assert.deepEqual(await guardarPrivados(sb, 'u1', {}), { error: null })
})

test('guardarPrivados: si la tabla no existe todavía, escribe en users como hasta ahora', async () => {
  const llamadas = []
  const sb = {
    from: (t) => {
      llamadas.push(t)
      return t === 'user_private'
        ? { upsert: async () => ({ error: { code: '42P01', message: 'relation does not exist' } }) }
        : { update: () => ({ eq: async () => ({ error: null }) }) }
    },
  }
  assert.deepEqual(await guardarPrivados(sb, 'u1', { dni: '00000000A' }), { error: null })
  assert.deepEqual(llamadas, ['user_private', 'users'])
})

test('guardarPrivados: un error de permisos NO cae a users (no se escribe en la tabla que ve todo el equipo)', async () => {
  const llamadas = []
  const sb = {
    from: (t) => {
      llamadas.push(t)
      return { upsert: async () => ({ error: { code: '42501', message: 'permission denied' } }) }
    },
  }
  const r = await guardarPrivados(sb, 'u1', { dni: 'x' })
  assert.match(r.error.message, /permission denied/)
  assert.deepEqual(llamadas, ['user_private'])
})

const FUENTES = [
  'app/[tenant]/settings/users/page.tsx',
  'app/[tenant]/dashboard/page.tsx',
  'app/[tenant]/finanzas/analitica/resumen/page.tsx',
  'app/[tenant]/contratos/equipo/page.tsx',
  'app/api/[tenant]/evergreen/cron/monthly/route.ts',
  'app/api/[tenant]/evergreen/users/route.ts',
  'app/api/[tenant]/evergreen/invite/route.ts',
  'app/api/public-contracts/sign/[token]/route.ts',
  'lib/contracts/team-contract.ts',
]

test('todos los sitios que usaban sueldo/DNI/dirección/email personal pasan por user_private', () => {
  for (const f of FUENTES) assert.match(readFileSync(f, 'utf8'), /lib\/user-private/, f)
})

test('ninguna escritura vuelve a poner datos privados en `users`', () => {
  const settings = readFileSync('app/[tenant]/settings/users/page.tsx', 'utf8')
  const ini = settings.indexOf('role_id: editRole')
  const update = settings.slice(ini, settings.indexOf(".eq('id', editingUser.id)", ini))
  assert.ok(ini > 0 && update.length > 50, 'no se encontró el update de users')
  for (const c of ['base_salary', 'fijo_unlock_type', 'fijo_min_sales', 'fijo_min_revenue', 'monthly_goal'])
    assert.doesNotMatch(update, new RegExp(c), `${c} no debe escribirse en users`)
  const invite = readFileSync('app/api/[tenant]/evergreen/invite/route.ts', 'utf8')
  assert.doesNotMatch(invite, /\.\.\.\(personalEmail \? \{ personal_email/)
})

test('Usuarios solo guarda los datos privados que han cambiado', () => {
  // Si no se pudieron leer, la ficha sale con el sueldo y la meta vacíos: guardar todo los borraba.
  const s = readFileSync('app/[tenant]/settings/users/page.tsx', 'utf8')
  const ini = s.indexOf('await guardarPrivados(')
  const llamada = s.slice(ini, s.indexOf('\n        })', ini))
  assert.match(llamada, /cambiaSueldo \? \{ base_salary/)
  assert.match(llamada, /cambiaFijo\s*\?\s*\{\s*fijo_unlock_type/)
  assert.match(llamada, /antes\.monthly_goal[\s\S]*\? \{ monthly_goal/)
  assert.doesNotMatch(llamada, /\n {10}(base_salary|monthly_goal|fijo_\w+):/)
})

test('la migración: RLS, sin acceso anónimo y solo la propia persona o quien la administra', () => {
  const sql = readFileSync('supabase/migrations/20261220140000_user_private.sql', 'utf8')
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.user_private FROM anon, authenticated/)
  assert.doesNotMatch(sql, /GRANT[^;]*\bTO anon\b/)
  assert.match(sql, /user_id = \(SELECT auth\.uid\(\)\) OR \(SELECT public\.auth_can_manage_user\(user_id\)\)/)
  assert.doesNotMatch(sql, /FOR DELETE/)
})
