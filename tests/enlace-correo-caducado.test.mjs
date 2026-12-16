import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// Un enlace de invitación/recuperación gastado o caducado debe decirlo, no culpar a Google.
const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')

test('el callback distingue el enlace de correo fallido del fallo de Google', () => {
  const src = leer('app/api/[tenant]/evergreen/auth/callback/route.ts')
  assert.match(src, /tokenHash && !code \? 'enlace_caducado' : 'auth_callback_failed'/)
})

test('el login explica el enlace caducado y manda a pedir uno nuevo', () => {
  const src = leer('app/[tenant]/login/page.tsx')
  assert.match(src, /motivo === 'enlace_caducado'/)
  assert.match(src, /ha caducado o ya se usó/)
})
