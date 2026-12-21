import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const page = readFileSync(join(root, 'app/[tenant]/crm/contactos/[id]/page.tsx'), 'utf8')

// Petición: en la pestaña Atribución del contacto solo se podía asignar «Colaboradora», no setter.

test('la pestaña Atribución del contacto permite asignar el setter de cada agenda', () => {
  assert.match(page, /<h3[^>]*>Setter<\/h3>/)
  assert.match(page, /handleCambiarSetter\(appt\.id, v\)/)
  assert.match(page, /appointments\/reassign-setter/)
})

test('reutiliza la ruta de la agenda (validación de subcuenta) y el mismo criterio de permisos', () => {
  assert.match(page, /puedeAsignarSetter = puedeGestionarAtribucion \|\| sesion\?\.rol === 'manager'/)
  assert.match(page, /JSON\.stringify\(\{ appointmentId, setterId \}\)/)
})

test('la lista de setters sale de los miembros de la subcuenta, no de users a pelo', () => {
  assert.match(page, /tenantUsersQuery\(\s*supabase,\s*tenantId,\s*'id, full_name, roles\(key\)'\s*\)/)
  assert.match(page, /roles\?\.key === 'setter'/)
})

test('sin agendas explica por qué no hay selector en vez de dejar la pestaña vacía', () => {
  assert.match(page, /aún no tiene agendas/)
})
