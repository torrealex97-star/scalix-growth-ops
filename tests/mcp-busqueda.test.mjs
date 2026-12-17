import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { documentoDeContacto, literalContiene, resultadosDeBusqueda, sqlBuscar, sqlFetch } from '../lib/mcp/busqueda.ts'
import { esConsultaSoloLectura } from '../lib/mcp/sql-executor.ts'

const ruta = readFileSync('app/api/mcp/route.ts', 'utf8')

test('el texto del modelo entra como literal: comillas duplicadas y comodines escapados', () => {
  assert.equal(literalContiene("o'brien"), "'%o''brien%'")
  assert.equal(literalContiene('100%_'), "'%100\\%\\_%'")
  assert.equal(literalContiene('a\\b'), "'%a\\\\b%'")
  assert.equal(literalContiene('   \n\t '), null)
  assert.ok(literalContiene('x'.repeat(500)).length <= 110)
})

test('un intento de inyección queda dentro del literal y la consulta sigue siendo de solo lectura', () => {
  const sql = sqlBuscar("x'; drop table contacts; --")
  assert.ok(sql)
  assert.equal(esConsultaSoloLectura(sql), true)
  assert.match(sql, /ilike '%x''; drop table contacts; --%'/)
  assert.equal(sqlBuscar(''), null)
})

test('fetch solo acepta contact:<uuid>; cualquier otra cosa se rechaza antes de tocar el SQL', () => {
  assert.ok(sqlFetch('contact:84a82220-c26b-40d4-a81f-3ff82387c644'))
  for (const malo of ["contact:x' or '1'='1", 'contact:', '84a82220-c26b-40d4-a81f-3ff82387c644', 'sale:1', '']) {
    assert.equal(sqlFetch(malo), null, malo)
  }
  assert.equal(esConsultaSoloLectura(sqlFetch('contact:84a82220-c26b-40d4-a81f-3ff82387c644').sql), true)
})

test('formato que ChatGPT espera: results con id/title/url y documento con id/title/text/url/metadata', () => {
  const r = resultadosDeBusqueda(
    [{ id: 'u1', full_name: 'Ana', email: 'a@x.test', instagram: null, tenant_slug: 'demo' }],
    'https://app.test'
  )
  assert.deepEqual(r, {
    results: [{ id: 'contact:u1', title: 'Ana · a@x.test', url: 'https://app.test/demo/crm/contactos/u1' }],
  })
  const d = documentoDeContacto(
    {
      id: 'u1',
      full_name: 'Ana',
      email: null,
      phone: null,
      instagram: '@ana',
      lifecycle: 'lead',
      notes: null,
      created_at: '2026-10-22T10:00:00Z',
      tenant_slug: 'demo',
      appointments: [{ id: 'a1', status: 'scheduled', result: null, created_at: '2026-10-22T11:00:00Z' }],
    },
    'https://app.test'
  )
  assert.deepEqual(Object.keys(d).sort(), ['id', 'metadata', 'text', 'title', 'url'])
  assert.match(d.text, /Citas \(1\)/)
})

test('el servidor negocia versión, anuncia lectura y escritura anotada y devuelve errores de herramienta visibles', () => {
  assert.match(ruta, /PROTOCOL_VERSIONS = \['2025-06-18', '2025-03-26', '2024-11-05'\]/)
  assert.match(ruta, /readOnlyHint: true, destructiveHint: false/)
  for (const t of [
    'search',
    'fetch',
    'list_tenants',
    'query_db',
    'describe_table',
    'read_contact_conversations',
    'write_db',
  ]) {
    assert.match(ruta, new RegExp(`name: '${t}'`), t)
  }
  assert.equal((ruta.match(/annotations: \{/g) ?? []).length, 10, 'cada herramienta lleva anotaciones')
  assert.match(ruta, /name: 'write_db'[\s\S]*?destructiveHint: true/)
  assert.match(ruta, /includes\('write'\)/, 'write_db exige el scope write')
  assert.match(ruta, /args\.confirm !== true/, 'write_db exige confirmación')
  assert.match(ruta, /isError: true/)
  assert.doesNotMatch(ruta, /jsonRpcError\(id, -32000/, 'los fallos de herramienta ya no son errores de protocolo')
})

test('read_contact_conversations: solo UUID válido y límite acotado; el SQL resultante es de solo lectura', async () => {
  const { sqlMensajesDeContacto } = await import('../lib/mcp/consultas.ts')
  const ok = sqlMensajesDeContacto({ contact_id: '84a82220-c26b-40d4-a81f-3ff82387c644' })
  assert.equal(ok.ok, true)
  assert.equal(esConsultaSoloLectura(ok.sql), true)
  for (const malo of ["x' or '1'='1", '', undefined, 'contact:84a82220-c26b-40d4-a81f-3ff82387c644'])
    assert.equal(sqlMensajesDeContacto({ contact_id: malo }).ok, false)
  assert.equal(sqlMensajesDeContacto({ contact_id: '84a82220-c26b-40d4-a81f-3ff82387c644', limite: 9999 }).ok, false)
})

test('write_db: solo INSERT/UPDATE/DELETE de una sentencia; UPDATE/DELETE exigen WHERE; sin DDL ni tablas OAuth', async () => {
  const { esEscrituraPermitida } = await import('../lib/mcp/sql-executor.ts')
  for (const bueno of [
    "update contacts set notes = 'x; y' where id = '84a82220-c26b-40d4-a81f-3ff82387c644'",
    "insert into contacts (full_name) values ('a') returning id",
    "delete from appointments where id = '84a82220-c26b-40d4-a81f-3ff82387c644';",
  ])
    assert.equal(esEscrituraPermitida(bueno).ok, true, bueno)
  for (const malo of [
    'update contacts set notes = 1',
    'delete from contacts',
    'drop table contacts',
    'select 1',
    "update sales set gross_amount = 0 where id = '84a82220-c26b-40d4-a81f-3ff82387c644'",
    'delete from commissions where true',
    'delete from contacts returning (select 1 where true)',
    'update "mcp_oauth_tokens" set revoked_at = null where true',
    'update contacts set a=1 where true; delete from sales where true',
    'update mcp_oauth_tokens set revoked_at = null where true',
    'update contacts set a = 1 where id in (select id from auth.users)',
    "update contacts set a = 1 where true /* ' */; reset role; -- '",
    'with x as (delete from contacts where true returning 1) select * from x',
  ])
    assert.equal(esEscrituraPermitida(malo).ok, false, malo)
})
