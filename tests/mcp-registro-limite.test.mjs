import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// El registro dinámico de clientes MCP (RFC 7591) es público por diseño: el cliente nace sin
// dueño y no recibe códigos hasta que un usuario con sesión aprueba el consentimiento. Pero
// escribe una fila por POST, así que necesita un techo por IP; sin él, la tabla se llena desde
// fuera con peticiones anónimas.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const src = readFileSync(join(root, 'app/api/mcp/oauth/register/route.ts'), 'utf8')

test('el registro de clientes MCP está limitado por IP', () => {
  assert.match(src, /mcp-register:\$\{ipDe\(request\.headers\)\}/, 'la clave del límite debe ser la IP')
  assert.match(src, /status: 429/, 'al pasarse debe responder 429')
  assert.match(src, /'Retry-After'/, 'debe decir cuándo reintentar')
})

test('sigue sin autenticación y sin dueño, como exige RFC 7591', () => {
  assert.match(src, /owner_user_id: null/, 'un cliente sin dueño no puede canjear códigos')
  assert.match(src, /hashToken\(clientSecret\)/, 'el secret solo se guarda hasheado')
})
