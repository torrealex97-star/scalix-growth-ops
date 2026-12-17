import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// Versiones del guion del agente por subcuenta. Análisis estático del SQL (no hay BD en CI): fija el aislamiento
// entre tenants, que la escritura solo pase por la ruta de servidor y que dos guardados a la vez no dupliquen versión
// ni dejen dos activas. Se aplica en producción SOLO con confirmación explícita (dry-run + advisors).

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const FICHERO = 'supabase/migrations/20261216100000_conversaciones_guion_versiones.sql'
const sql = readFileSync(join(root, FICHERO), 'utf8')
const codigo = sql.replace(/--[^\n]*/g, '')
const plano = codigo.replace(/\s+/g, ' ').toLowerCase()

test('la tabla tiene RLS y el aislamiento por tenant es RESTRICTIVO con helpers en InitPlan', () => {
  assert.match(plano, /alter table public\.conversaciones_guion_versiones enable row level security/)
  const m = plano.match(
    /create policy "[^"]+" on public\.conversaciones_guion_versiones as restrictive for all to authenticated using \((.+?)\) with check \((.+?)\);/
  )
  assert.ok(m, 'falta la política restrictiva de aislamiento')
  for (const regla of [m[1], m[2]]) {
    assert.match(regla, /tenant_id in \(select public\.auth_tenant_ids\(\)\)/)
    assert.match(regla, /\(select public\.is_super_admin\(\)\)/)
  }
})

test('la lectura es solo para roles de gestión, con get_my_role() en InitPlan', () => {
  const m = plano.match(
    /create policy "[^"]+" on public\.conversaciones_guion_versiones for select to authenticated using \((.+?)\);/
  )
  assert.ok(m, 'falta la política de select')
  assert.match(m[1], /\(select public\.get_my_role\(\)\) in \('admin', 'director', 'manager', 'marketing', 'setter'\)/)
})

test('authenticated no escribe y anon no toca nada', () => {
  assert.match(plano, /revoke insert, update, delete on public\.conversaciones_guion_versiones from authenticated/)
  assert.match(plano, /revoke all on public\.conversaciones_guion_versiones from anon/)
})

test('esquema: tenant con cascada, límite de 20.000 caracteres, versión única por tenant y una sola activa', () => {
  assert.match(plano, /tenant_id uuid not null references public\.tenants\(id\) on delete cascade/)
  assert.match(plano, /autor_user_id uuid references public\.users\(id\) on delete set null/)
  assert.match(plano, /check \(char_length\(texto\) between 1 and 20000\)/)
  assert.match(plano, /unique \(tenant_id, version\)/)
  assert.match(plano, /create unique index \w+ on public\.conversaciones_guion_versiones \(tenant_id\) where activa/)
})

test('conversaciones_guardar_guion serializa por tenant, cambia la activa, numera y poda a 10', () => {
  assert.match(
    plano,
    /create (or replace )?function public\.conversaciones_guardar_guion\(p_tenant_id uuid, p_texto text, p_autor uuid\) returns integer/
  )
  assert.match(plano, /pg_advisory_xact_lock\(/)
  assert.match(plano, /set activa = false/)
  assert.match(plano, /coalesce\(max\(version\), 0\) \+ 1/)
  assert.match(plano, /delete from public\.conversaciones_guion_versiones/)
  assert.match(plano, /v_version - 10/)
  assert.match(plano, /return v_version/)
  assert.match(plano, /set search_path = public/)
})

test('la función solo la ejecuta service_role (no anon ni authenticated)', () => {
  assert.match(
    plano,
    /revoke execute on function public\.conversaciones_guardar_guion\(uuid, text, uuid\) from public, anon, authenticated/
  )
  assert.match(
    plano,
    /grant execute on function public\.conversaciones_guardar_guion\(uuid, text, uuid\) to service_role/
  )
})

test('privacidad: ningún dato de tenants, personas ni credenciales en el SQL', () => {
  assert.doesNotMatch(sql, /[\w.+-]+@[\w-]+\.[\w.]+/, 'hay un correo')
  assert.doesNotMatch(sql, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i, 'hay un uuid fijo')
})
