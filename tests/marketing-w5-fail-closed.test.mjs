// W5 · Marketing y captación: regresiones de lecturas que no pueden convertirse en 404, vacío o
// default. Son estáticas sobre el fuente, mismo patrón que las suites de W1–W4.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..')
const leer = (p) => readFileSync(join(raiz, p), 'utf8')
const limpiar = (s) => s.replace(/\s+/g, ' ')

test('formulario público: un fallo de tenants/form/versión/recuento es 500, no 404 ni tope saltado', () => {
  const src = limpiar(leer('lib/forms/server.ts'))
  assert.match(src, /const \{ data: tenant, error: tenantErr \}/)
  assert.match(src, /if \(tenantErr\) return \{ ok: false, status: 500/)
  assert.match(src, /const \{ data: form, error: formErr \}/)
  assert.match(src, /if \(formErr\) return \{ ok: false, status: 500/)
  assert.match(src, /const \{ data: version, error: versionErr \}/)
  assert.match(src, /if \(versionErr\) return \{ ok: false, status: 500/)
  assert.match(src, /const \{ count, error: countErr \}/)
  assert.match(src, /if \(countErr\) return \{ ok: false, status: 500/)
})

test('formulario público: no se reprocesa sin saber si la submission ya existía', () => {
  const submit = limpiar(leer('app/api/[tenant]/evergreen/forms/public/[slug]/submit/route.ts'))
  assert.match(submit, /const \{ data: existing, error: existingErr \}/)
  assert.match(submit, /if \(existingErr\)/)
  const sesion = limpiar(leer('app/api/[tenant]/evergreen/forms/public/[slug]/session/route.ts'))
  assert.match(sesion, /const \{ data: existing, error: existingErr \}/)
  assert.match(
    sesion,
    /if \(existingErr\) return NextResponse\.json\(\{ error: 'No se pudo registrar' \}, \{ status: 500 \}\)/
  )
})

test('admin de formularios: counts, clon, slug, versión y publicación no se inventan', () => {
  const list = limpiar(leer('app/api/[tenant]/evergreen/forms/route.ts'))
  assert.match(list, /let countError = false/)
  assert.match(list, /if \(done\.error \|\| views\.error\)/)
  assert.match(list, /if \(countError\) return NextResponse\.json/)
  assert.match(list, /const \{ data: src, error: srcErr \}/)
  assert.match(list, /if \(srcErr\) return NextResponse\.json/)
  assert.match(list, /const \{ data: taken, error: takenErr \}/)
  assert.match(list, /if \(takenErr\) return NextResponse\.json/)

  const detalle = limpiar(leer('app/api/[tenant]/evergreen/forms/[id]/route.ts'))
  assert.match(detalle, /const \{ data: v, error: vErr \}/)
  assert.match(detalle, /if \(vErr\) return NextResponse\.json/)
  const respuestas = limpiar(leer('app/api/[tenant]/evergreen/forms/[id]/responses/route.ts'))
  assert.match(respuestas, /const \{ data: form, error: formErr \}/)
  assert.match(respuestas, /if \(formErr\) return NextResponse\.json/)
  assert.match(respuestas, /const \{ data: v, error: vErr \}/)
  assert.match(respuestas, /if \(vErr\) return NextResponse\.json/)
  const analitica = limpiar(leer('app/api/[tenant]/evergreen/forms/[id]/analytics/route.ts'))
  assert.match(analitica, /const \{ data: form, error: formErr \}/)
  assert.match(analitica, /const \{ data: v, error: vErr \}/)
  const publicar = limpiar(leer('app/api/[tenant]/evergreen/forms/[id]/publish/route.ts'))
  assert.match(publicar, /const \{ data: last, error: lastErr \}/)
  assert.match(publicar, /if \(lastErr\) return NextResponse\.json/)
})

test('webhooks de formularios: no se saltan topes ni se pierden entregas por una lectura fallida', () => {
  const admin = limpiar(leer('app/api/[tenant]/evergreen/forms/[id]/webhooks/route.ts'))
  assert.match(admin, /const \{ data: hooks, error: hooksErr \}/)
  assert.match(admin, /if \(hooksErr\) return NextResponse\.json/)
  assert.match(admin, /let countsErr = false/)
  assert.match(admin, /if \(countsErr\) return NextResponse\.json/)
  assert.match(admin, /const \{ count, error: countErr \}/)
  assert.match(admin, /if \(countErr\) return NextResponse\.json/)

  const test = limpiar(leer('app/api/[tenant]/evergreen/forms/[id]/webhooks/[wid]/test/route.ts'))
  assert.match(test, /const \[\{ data: w, error: wErr \}, \{ data: f, error: fErr \}\]/)
  assert.match(test, /if \(wErr \|\| fErr\) return NextResponse\.json/)
  const retry = limpiar(leer('app/api/[tenant]/evergreen/forms/[id]/webhooks/[wid]/retry/route.ts'))
  assert.match(retry, /const \{ data: w, error: wErr \}/)
  assert.match(retry, /if \(wErr\) return NextResponse\.json/)

  const lib = limpiar(leer('lib/forms/webhooks.ts'))
  assert.match(lib, /const \{ data: r, error: responseErr \}/)
  assert.match(lib, /const \[\{ data: form, error: formErr \}, \{ data: v, error: versionErr \}\]/)
  assert.match(lib, /if \(hooksErr\) throw new Error/)
  assert.match(lib, /if \(dueErr\) throw new Error/)
  assert.match(lib, /if \(webhookErr\) throw new Error/)
})

test('feedback de alumnos: formularios y versiones ilegibles no son una lista vacía', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/forms/feedback/route.ts'))
  assert.match(src, /const \{ data: forms, error: formsErr \}/)
  assert.match(src, /if \(formsErr\) return NextResponse\.json/)
  assert.match(src, /data: versions, error: versionsErr/)
  assert.match(src, /if \(error \|\| versionsErr\) return NextResponse\.json/)
})

test('afiliados: abrir o guardar una asignación sin la lista actual no borra miembros', () => {
  const src = limpiar(leer('app/[tenant]/marketing/afiliados/campanas/page.tsx'))
  assert.match(src, /const \{ data, error \} = await sb/)
  assert.match(src, /No se pudieron cargar los afiliados asignados/)
  assert.match(src, /const \{ data: currentRows, error: currentErr \}/)
  assert.match(src, /if \(currentErr\) \{/)
  assert.match(src, /No se pudo comprobar la asignación actual/)
})

test('orgánico: una lectura fallida no se pinta como cuenta sin métricas', () => {
  const src = limpiar(leer('app/api/[tenant]/evergreen/organic/route.ts'))
  assert.match(src, /if \(perfilRes\.error \|\| mediasRes\.error \|\| snapsRes\.error\)/)
  assert.match(src, /No se pudieron leer las métricas oficiales/)
})

test('testimonios: slug y orden no se reinician si falla la lectura', () => {
  const src = limpiar(leer('lib/testimonios.ts'))
  assert.match(src, /const \{ data, error \} = await sb/)
  assert.match(src, /if \(error\) throw new Error\(error\.message\)/)
  assert.match(src, /const \{ data: last, error: lastErr \}/)
  assert.match(src, /if \(lastErr\) throw new Error\(lastErr\.message\)/)
})

test('lanzamientos: checklist, pieza y confirmación distinguen error de no encontrado', () => {
  const checklist = limpiar(leer('lib/launch/checklist.ts'))
  assert.match(checklist, /const \{ data: lanz, error: lanzErr \}/)
  assert.match(checklist, /if \(lanzErr\) throw new Error/)
  const contenido = limpiar(leer('lib/launch/contenido.ts'))
  assert.match(contenido, /const \{ data, error \} = await sb/)
  assert.match(contenido, /if \(error\) throw new Error/)
  const webhook = limpiar(leer('lib/launch/webhook.ts'))
  assert.match(webhook, /const \{ data: previa, error: previaErr \}/)
  assert.match(webhook, /if \(previaErr\) throw new Error/)
})

test('lanzamiento: un fallo al resolver la persona es 500 (reintento), no «no se identificó»', async () => {
  const { resolverContacto } = await import('../lib/launch/webhook.ts')

  const conFallo = {
    from: () => ({
      select: () => ({
        eq: () => ({ eq: () => ({ limit: async () => ({ data: null, error: { message: 'timeout' } }) }) }),
      }),
    }),
  }
  assert.equal(await resolverContacto(conFallo, 't1', { ghlContactId: 'ghl-1' }), 'error')

  const sinFilas = {
    from: () => ({
      select: () => ({ eq: () => ({ eq: () => ({ limit: async () => ({ data: [], error: null }) }) }) }),
    }),
  }
  assert.equal(
    await resolverContacto(sinFilas, 't1', { ghlContactId: 'ghl-1' }),
    null,
    'sin error y sin fila sí es «no hay»'
  )
})

test('lanzamiento: el webhook responde 500 si no puede comprobar el sobre previo o leer la persona', () => {
  const webhook = limpiar(leer('lib/launch/webhook.ts'))
  assert.match(webhook, /const \{ data: sobrePrevio, error: errorPrevio \}/)
  assert.match(webhook, /if \(errorPrevio\)/)
  assert.match(webhook, /motivo: 'no se pudo leer la persona; reintentar' \}, 500\)/)
  // Las CUATRO lecturas de `resolverContacto` consumen el error con el centinela de Typeform.
  assert.equal((webhook.match(/if \(error\) return 'error'/g) || []).length, 4)
  // Y el tipo lo declara: el consumidor no puede olvidarse del centinela.
  assert.match(webhook, /Promise<ConfirmMatch \| null \| 'error'>/)
})
