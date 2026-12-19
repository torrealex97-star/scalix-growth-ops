import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CI_QA_TENANT_SLUG, MANUAL_QA_TENANT_SLUGS, resolverTenantE2E } from '../lib/e2e/tenant.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

test('el CI usa un tenant propio y distinto de los de QA manual', () => {
  const t = resolverTenantE2E({})
  assert.equal(t.slug, CI_QA_TENANT_SLUG)
  assert.equal(t.slug, 'qa-e2e-ci')
  assert.equal(t.emailAdmin, 'admin@qa-e2e-ci.test')
  assert.equal(t.emailColaborador, 'colaborador@qa-e2e-ci.test')
  assert.equal(MANUAL_QA_TENANT_SLUGS.includes(t.slug), false)
})

test('rechaza cualquier intento de apuntar el CI a un tenant de QA manual', () => {
  for (const slug of ['qa-e2e', 'qa-manual', 'QA-E2E', ' qa-manual ']) {
    assert.throws(() => resolverTenantE2E({ E2E_TENANT_SLUG: slug }), /tenant de QA manual/, `debía rechazar ${slug}`)
  }
})

test('acepta un override no reservado y deriva sus usuarios', () => {
  const t = resolverTenantE2E({ E2E_TENANT_SLUG: 'qa-e2e-prueba' })
  assert.equal(t.slug, 'qa-e2e-prueba')
  assert.equal(t.emailAdmin, 'admin@qa-e2e-prueba.test')
  assert.equal(t.emailColaborador, 'colaborador@qa-e2e-prueba.test')
})

test('rechaza slugs inválidos', () => {
  for (const slug of ['', 'a', 'qa_e2e', 'qa e2e', '../qa-manual', 'x'.repeat(60)]) {
    assert.throws(() => resolverTenantE2E({ E2E_TENANT_SLUG: slug }), /E2E_TENANT_SLUG/)
  }
})

test('setup y teardown usan el resolvedor y no llevan el tenant manual fijo', () => {
  const setup = readFileSync(join(root, 'scripts/e2e/setup-tenant.mjs'), 'utf8')
  const teardown = readFileSync(join(root, 'tests/e2e/global-teardown.mjs'), 'utf8')
  for (const [nombre, src] of [
    ['setup-tenant.mjs', setup],
    ['global-teardown.mjs', teardown],
  ]) {
    assert.match(src, /resolverTenantE2E\(process\.env\)/, `${nombre} debe resolver el tenant del CI`)
  }
  assert.doesNotMatch(setup, /const SLUG = 'qa-e2e'/)
  assert.doesNotMatch(setup, /admin@qa-e2e\.test/)
  assert.doesNotMatch(setup, /colaborador@qa-e2e\.test/)
  assert.doesNotMatch(teardown, /\.eq\('slug', 'qa-e2e'\)/)
})
