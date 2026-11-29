import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

// ── W4 · CRM, TAREAS, ACCESOS Y CONVERSACIONES: UN HUECO NO ES UN CERO ─────────────────────
//
// Lecturas que se degradaban a «no hay nada» y podían borrar campos del contacto, duplicar
// tareas, marcar un acceso al curso que GHL no concedió o dejar que el agente respondiera sin
// historial/tope. Estilo de la casa: invariante estático sobre el fuente (los handlers dependen
// de Next/requireTenant).

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const leer = (p) => readFileSync(join(root, p), 'utf8')
const limpiar = (src) => src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '')

test('contacts/[id]: un fallo al leer campos o el contacto no borra los campos existentes', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/contacts/[id]/route.ts'))
  const defsErr = src.indexOf('if (defsErr)')
  const merged = src.indexOf('const merged')
  assert.ok(defsErr > -1 && merged > defsErr)
  assert.equal((src.match(/if \(currentErr\)/g) || []).length, 2)
  const fullName = src.indexOf('patch.full_name =')
  assert.ok(src.indexOf('if (currentErr)', fullName - 500) > -1)
})

test('contacts/[id]/activities: un fallo al leer el contacto es 500, no 404; valida dirección y duración', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/contacts/[id]/activities/route.ts'))
  const contactErr = src.indexOf('if (contactErr)')
  const contact404 = src.indexOf("if (!contact) return NextResponse.json({ error: 'Contacto no encontrado' }")
  const insert = src.indexOf('.insert({', contactErr)
  assert.ok(contactErr > -1 && contactErr < contact404 && contact404 < insert)
  assert.match(src, /Dirección inválida/)
  assert.match(src, /Duración inválida/)
})

test('contacts/[id]/form-responses: sin versiones legibles no se devuelven respuestas con qa vacío', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/contacts/[id]/form-responses/route.ts'))
  assert.match(src, /if \(vsErr\) return NextResponse\.json/)
  assert.ok(src.indexOf('if (vsErr)') < src.indexOf('for (const v of vs'))
})

test('contacts/custom-fields: el orden de un campo nuevo no se inventa si falla su lectura', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/contacts/custom-fields/route.ts'))
  const err = src.indexOf('if (maxErr)')
  const insert = src.indexOf(".from('custom_field_defs')\n    .insert(")
  assert.ok(err > -1 && insert > err)
})

test('tasks: los responsables se leen antes de insertar y un fallo de email no duplica la tarea', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/tasks/route.ts'))
  const usersErr = src.indexOf('if (usersErr)')
  const insert = src.indexOf('.insert(clean)')
  assert.ok(usersErr > -1 && insert > usersErr)
  assert.match(src, /bodySchema\.safeParse/)
  assert.match(src, /emailWarning/)
  const page = limpiar(leer('app/[tenant]/tasks/page.tsx'))
  assert.match(page, /if \(tRes\.error \|\| uRes\.error\)/)
  assert.match(page, /No se pudieron cargar las tareas/)
  assert.match(page, /d\.emailWarning/)
  assert.match(page, /onClick=\{\(\) => void load\(\)\}/)
  const students = limpiar(leer('app/[tenant]/students/page.tsx'))
  assert.match(students, /if \(salesRes\.error \|\| contractsRes\.error\)/)
  assert.match(students, /No se muestran KPIs a cero/)
  assert.match(students, /setReloadKey\(\(k\) => k \+ 1\)/)
  assert.match(students, /course_access_granted_at: prevRow\?\.course_access_granted_at \?\? null/)
  assert.match(students, /onboarding_date: prevRow\?\.onboarding_date \?\? null/)
  assert.match(students, /engagement_score: prevContact\?\.engagement_score \?\? null/)
  assert.match(src, /catch \(e\) \{\n      emailWarning/)
  assert.match(src, /created: created\?\.length \?\? 0, emailed, emailWarning/)
  const transcript = limpiar(leer('app/api/[tenant]/evergreen/tasks/from-transcript/route.ts'))
  assert.match(transcript, /La IA no devolvió un JSON válido/)
  assert.match(transcript, /Array\.isArray\(parsed\.tasks\)/)
  assert.match(transcript, /typeof t\.title === 'string'/)
})

test('students/course-access: no se marca concedido si la venta o el webhook fallan', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/students/course-access/route.ts'))
  const saleErr = src.indexOf('if (saleErr)')
  const config = src.indexOf('if (!onboardingWebhookConfigured(ghlEnv))')
  const fire = src.indexOf('const webhookResult = await fireCourseAccessWebhook')
  const result = src.indexOf('if (!webhookResult.ok)')
  const update = src.indexOf("from('sales')\n      .update(patch)")
  assert.ok(saleErr > -1 && config > saleErr && fire > config && result > fire && update > result)
  assert.match(src, /externalApplied: true/)
})

test('conversaciones/agente y respuestas-rapidas: la configuración ilegible no se pinta como default', () => {
  const agente = limpiar(leer('app/api/[tenant]/evergreen/conversaciones/agente/route.ts'))
  const rap = limpiar(leer('app/api/[tenant]/evergreen/conversaciones/respuestas-rapidas/route.ts'))
  assert.match(agente, /if \(error\) return NextResponse\.json\(\{ error: `No se pudo leer la configuración/)
  assert.match(rap, /if \(error\)\n    return NextResponse\.json\(\{ error: `No se pudieron leer las respuestas/)
})

test('conversaciones/[id]/borradores: no se valida un borrador con una configuración por defecto', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/conversaciones/[id]/borradores/route.ts'))
  const err = src.indexOf('if (ajusteErr)')
  const validar = src.indexOf('const v = validarBorrador')
  assert.ok(err > -1 && validar > err)
})

test('envio: un fallo de lectura no es 404 y al devolver un borrador no se reescribe con {}', () => {
  const src = limpiar(leer('lib/conversaciones/envio.ts'))
  assert.match(src, /if \(filaErr\) return \{ ok: false, status: 500/)
  assert.equal((src.match(/if \(evErr\) return \{ ok: false, status: 500/g) || []).length, 2)
  assert.match(src, /if \(evErr \|\| !ev\)/)
})

test('orquestador: configuración, historial, tope, idempotencia y contacto se consumen', () => {
  const src = limpiar(leer('lib/conversaciones/orquestador.ts'))
  for (const guard of ['ajusteErr', 'filasMsgErr', 'enviosErr', 'previoErr', 'contactoErr']) {
    assert.ok(src.includes(`if (${guard}) return { accion: 'error'`), `${guard} sin guarda`)
  }
})

test('persistir: un fallo al leer el contacto no crea la conversación sin atribución', () => {
  const src = limpiar(leer('lib/conversaciones/persistir.ts'))
  const err = src.indexOf('if (contactErr)')
  const upsert = src.indexOf(".from('conversations')\n      .upsert(")
  assert.ok(err > -1 && upsert > err)
})

test('BandejaTab: un fallo del hilo se declara con reintento y no se pinta como vacío', () => {
  const src = limpiar(leer('app/[tenant]/conversaciones/BandejaTab.tsx'))
  assert.match(src, /const \[errorHilo, setErrorHilo\]/)
  assert.match(src, /No se pudo leer el hilo completo/)
  assert.match(src, /onClick=\{\(\) => void recargarHilo\(\)\}/)
  assert.match(src, /setErrorHilo\(true\)/)
  assert.match(src, /No se pudieron cargar las respuestas rápidas/)
})

test('páginas CRM: los refrescos fallidos no vacían notas ni ocultan errores de búsqueda', () => {
  const contacto = limpiar(leer('app/[tenant]/crm/contactos/[id]/page.tsx'))
  assert.match(contacto, /if \(notesErr\) \{/)
  assert.ok(contacto.indexOf('if (notesErr)') < contacto.indexOf('setNotes((notesData as ContactNote[])'))
  assert.match(contacto, /if \(defsRes\.error\)/)
  assert.match(contacto, /if \(colabRes\.error\)/)
  assert.match(contacto, /const \[loadError, setLoadError\]/)
  assert.match(contacto, /No se pudo cargar el contacto/)
  assert.ok(contacto.indexOf('if (contactRes.error)') < contacto.indexOf('setNotFound(true)'))
  const agendas = limpiar(leer('app/[tenant]/crm/agendas/page.tsx'))
  assert.match(agendas, /if \(error\) toast\.error\('No se pudieron buscar contactos'/)
})
