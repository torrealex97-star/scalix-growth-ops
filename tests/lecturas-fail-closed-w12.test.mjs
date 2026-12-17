import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// SEGUNDO BARRIDO (28-nov) — «UN HUECO NO ES UN CERO» EN LAS LECTURAS QUE FALTABAN.
//
// Estas rutas leían sin `{ error }` y el fallo se servía como otra cosa: 404 «contrato no
// encontrado» en la página pública de firma, «GA4 no conectado», «formulario sin campos», agenda
// duplicada en los webhooks de Calendly/GHL, «alumno no encontrado» en onboarding, orden 0 en
// formación o acceso permitido en `contracts/my-status` (una lista vacía por un fallo de lectura
// dejaba sin bloqueo a quien no había firmado).

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const leer = (p) => readFileSync(join(raiz, p), 'utf8')
const limpiar = (s) => s.replace(/\s+/g, ' ')

const API = 'app/api'

test('firma pública: un fallo de lectura del contrato o de la subcuenta es 500, no «no encontrado»', () => {
  for (const ruta of ['public-contracts/sign/[token]', 'public-contracts/sign-student/[token]']) {
    const src = limpiar(leer(`${API}/${ruta}/route.ts`))
    assert.match(src, /Promise<boolean \| 'error'>/, `${ruta}: la subcuenta distingue error de inactiva`)
    assert.match(src, /if \(error\) return 'error'/, `${ruta}: la lectura de tenants devuelve el centinela`)
    assert.match(src, /error: contratoErr/, `${ruta}: la lectura del contrato consume el error`)
    assert.match(src, /if \(contratoErr\)[\s\S]{0,260}status: 500/, `${ruta}: 500 explícito en GET`)
    assert.match(src, /tenantActivo === 'error'/, `${ruta}: el centinela se comprueba`)
    assert.ok(
      src.indexOf('if (contratoErr)') < src.indexOf("'Contrato no encontrado'"),
      `${ruta}: el 500 va antes del 404`
    )
  }
})

test('contracts/my-status: una lectura fallida no deja el acceso sin bloquear', () => {
  const src = limpiar(leer(`${API}/[tenant]/evergreen/contracts/my-status/route.ts`))
  assert.match(src, /const \{ data, error: contratosErr \} = await sb/)
  assert.match(
    src,
    /if \(contratosErr\) throw new Error\(`No se pudo comprobar tu contrato: \$\{contratosErr\.message\}`\)/
  )
  assert.match(src, /catch \(err\) \{[\s\S]{0,200}status: 500/)
})

test('GA4: un fallo al leer la conexión es 500, no «conectada: false»', () => {
  const src = limpiar(leer(`${API}/[tenant]/evergreen/ga4/route.ts`))
  assert.match(src, /const \{ data, error \} = await sb[\s\S]{0,260}google_oauth_connections/)
  assert.match(src, /if \(error\) throw new Error\(`No se pudo leer la conexión de GA4: \$\{error\.message\}`\)/)
})

test('afiliados/form-config: tenants y ajustes se leen con error (formulario público)', () => {
  const src = limpiar(leer(`${API}/[tenant]/evergreen/afiliados/form-config/route.ts`))
  assert.match(src, /const \{ data: tenantRow, error: tenantErr \}/)
  assert.match(src, /if \(tenantErr\)[\s\S]{0,160}status: 500/)
  assert.match(src, /const \{ data, error: configErr \}/)
  assert.match(src, /if \(configErr\)[\s\S]{0,160}status: 500/)
  assert.ok(src.indexOf('if (tenantErr)') < src.indexOf("'Subcuenta no encontrada'"), 'el 500 va antes del 404')
})

test('formación: posición, curso y count de SOPs no se leen como cero', () => {
  const src = limpiar(leer(`${API}/[tenant]/evergreen/formacion/route.ts`))
  assert.match(src, /Promise<number \| null>/, 'la posición distingue fallo de «0»')
  assert.match(src, /if \(posErr\)[\s\S]{0,200}return null/)
  assert.equal((src.match(/=== null\) return error\('No se pudo guardar el cambio', 500\)/g) || []).length, 3)
  assert.match(src, /const posicionLeccion = await siguientePosicion\('training_lessons', body\.courseId\)/)
  assert.match(src, /const posicionSeed = await siguientePosicion\('training_courses'\)/)
  assert.match(src, /const \{ count, error: countErr \}/)
  assert.match(src, /if \(countErr\) return fallaBD\('crear_sop_count', countErr\)/)
  assert.match(src, /const \{ data: leccion, error: leccionErr \}/)
})

test('onboarding: un fallo al resolver al alumno es 500, no 404 «alumno no encontrado»', () => {
  const src = limpiar(leer(`${API}/[tenant]/evergreen/webhooks/onboarding/route.ts`))
  assert.match(src, /Promise<\{ id: string \} \| null \| 'error'>/)
  assert.equal((src.match(/if \(error\) return 'error'/g) || []).length, 3)
  assert.match(src, /if \(contact === 'error'\)[\s\S]{0,160}status: 500/)
  assert.ok(src.indexOf("contact === 'error'") < src.indexOf('Alumno no encontrado'), 'el 500 va antes del 404')
})

test('webhook de contrato: cada resolución de contrato consume su error', () => {
  const src = limpiar(leer(`${API}/[tenant]/evergreen/webhooks/contract/route.ts`))
  assert.equal((src.match(/if \(error\) throw new Error\(`No se pudo leer el contrato/g) || []).length, 3)
  assert.match(src, /if \(contactErr\) throw new Error\(`No se pudo leer el contacto/)
})

test('atribución: tracking, pertenencia, closer y código de colaborador no se leen como «no existe»', () => {
  const tracking = limpiar(leer('lib/tracking.ts'))
  assert.match(tracking, /if \(error\) throw new Error\(`No se pudo resolver el código de tracking/)
  assert.match(tracking, /if \(error\) throw new Error\(`No se pudo comprobar la pertenencia a la subcuenta/)

  const closer = limpiar(leer('lib/appointments/closer.ts'))
  assert.match(closer, /if \(error\) throw new Error\(`No se pudo comprobar el closer/)
  assert.match(closer, /if \(miembroErr\) throw new Error\(`No se pudo comprobar la pertenencia del closer/)

  const scope = limpiar(leer('lib/collaborators/scope.ts'))
  assert.match(scope, /if \(error\) throw new Error\(`No se pudo resolver el código de colaborador/)
})

test('asistente AI: una lectura fallida es un error de la tool, no «0 resultados»', () => {
  const src = limpiar(leer('lib/ai/agent/tools.ts'))
  for (const msg of [
    'No se pudieron leer las campañas',
    'No se pudieron buscar contactos',
    'No se pudieron buscar transcripciones',
    'No se pudieron leer las objeciones',
    'No se pudo leer la memoria del negocio',
    'No se pudieron leer los insights',
  ]) {
    assert.match(src, new RegExp('throw new Error\\(`' + msg), `${msg}: la tool lanza en vez de devolver vacío`)
  }
})

test('webhooks de calendario: la cita existente se lee con error (no duplicar agendas)', () => {
  const calendly = limpiar(leer(`${API}/[tenant]/evergreen/webhooks/calendly/route.ts`))
  assert.match(calendly, /const \{ data, error: ownerErr \}/)
  assert.match(calendly, /if \(ownerErr\) throw new Error\(`No se pudo leer el closer del calendario/)
  assert.match(calendly, /if \(apptErr\) throw new Error\(`No se pudo comprobar la cita/)
  assert.match(calendly, /if \(oldErr\) throw new Error\(`No se pudo comprobar la cita anterior/)

  const ghl = limpiar(leer(`${API}/[tenant]/evergreen/webhooks/ghl/route.ts`))
  assert.match(ghl, /if \(apptErr\) throw new Error\(`No se pudo comprobar la agenda/)
  assert.match(ghl, /if \(ultimaErr\) throw new Error\(`No se pudo comprobar la última agenda/)
})
