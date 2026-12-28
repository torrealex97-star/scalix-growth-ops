import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// `.single()` devuelve error cuando no hay fila: una subcuenta inexistente respondía 500 («fallo de BD»), el proveedor
// reintentaba sin sentido y la diferencia con el 401 delataba qué subcuentas existen.
const WEBHOOKS = [
  'lib/typeform/entrada.ts',
  'lib/webhooks/entradaCompras.ts',
  ...['calendly', 'contract', 'fathom', 'ghl', 'ghl-mensajes', 'onboarding', 'stripe'].map(
    (w) => `app/api/[tenant]/evergreen/webhooks/${w}/route.ts`
  ),
]

for (const ruta of WEBHOOKS)
  test(`${ruta}: una subcuenta inexistente no es un fallo de base de datos`, async () => {
    const codigo = await readFile(new URL(`../${ruta}`, import.meta.url), 'utf8')
    const i = codigo.search(/error: tenantErr \}/)
    assert.ok(i > 0)
    const consulta = codigo.slice(i, codigo.indexOf('if (tenantErr)', i))
    assert.match(consulta, /\.maybeSingle\(\)/)
    assert.doesNotMatch(consulta, /\.single\(\)/)
  })
