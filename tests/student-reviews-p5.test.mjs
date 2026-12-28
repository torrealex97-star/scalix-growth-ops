import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ESTADOS_REFERIDO,
  codigoReferidoValido,
  configReferidosPorDefecto,
  enlaceReferido,
  normalizarConfigReferidos,
  resumenResenas,
  validarModeracion,
  validarModeracionVideo,
  validarRecompensaReferido,
  validarResena,
  validarSolicitudResena,
  validarVideoTestimonio,
} from '../lib/students/resenas.ts'

const leer = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')
const FORMACION = '11111111-1111-4111-8111-111111111111'

test('P5 configuración de referidos: defaults y rangos validados', () => {
  const base = configReferidosPorDefecto()
  assert.equal(base.activa, true)
  assert.equal(base.enlace_base, null)
  assert.equal(base.recompensa_momento, 'activo')
  assert.equal(base.recompensa_descripcion, null)

  const ok = normalizarConfigReferidos({
    activa: false,
    enlace_base: 'https://example.com/form?utm_source=x',
    recompensa_momento: 'pagado',
    recompensa_descripcion: '  Un mes gratis  ',
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.data.activa, false)
  assert.equal(ok.data.enlace_base, 'https://example.com/form?utm_source=x')
  assert.equal(ok.data.recompensa_momento, 'pagado')
  assert.equal(ok.data.recompensa_descripcion, 'Un mes gratis')

  assert.equal(normalizarConfigReferidos(null).ok, false)
  assert.equal(normalizarConfigReferidos({ activa: 'si' }).ok, false)
  assert.equal(normalizarConfigReferidos({ enlace_base: 'http://example.com' }).ok, false)
  assert.equal(normalizarConfigReferidos({ enlace_base: 'javascript:alert(1)' }).ok, false)
  assert.equal(normalizarConfigReferidos({ recompensa_momento: 'siempre' }).ok, false)
  assert.equal(normalizarConfigReferidos({ recompensa_descripcion: 'x'.repeat(301) }).ok, false)
})

test('P5 reseña escrita: nota 1-5, texto 10-1500, título opcional y permiso antes de publicar', () => {
  const ok = validarResena({
    rating: 5,
    title: '  Gran mentoría  ',
    body: '  Aprendí muchísimo durante todo el proceso.  ',
    usePermission: true,
    publishLanding: true,
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.data.rating, 5)
  assert.equal(ok.data.title, 'Gran mentoría')
  assert.equal(ok.data.body, 'Aprendí muchísimo durante todo el proceso.')
  assert.equal(ok.data.usePermission, true)
  assert.equal(ok.data.publishLanding, true)

  const sinPermiso = validarResena({ rating: 4, body: 'Texto suficientemente largo.' })
  assert.equal(sinPermiso.ok, true)
  assert.equal(sinPermiso.data.usePermission, false)
  assert.equal(sinPermiso.data.publishLanding, false)
  assert.equal(sinPermiso.data.title, null)

  assert.equal(validarResena(null).ok, false)
  assert.equal(validarResena({ rating: 0, body: 'x'.repeat(20) }).ok, false)
  assert.equal(validarResena({ rating: 6, body: 'x'.repeat(20) }).ok, false)
  assert.equal(validarResena({ rating: 4.5, body: 'x'.repeat(20) }).ok, false)
  assert.equal(validarResena({ rating: 4, body: 'corta' }).ok, false)
  assert.equal(validarResena({ rating: 4, body: 'x'.repeat(1501) }).ok, false)
  assert.equal(validarResena({ rating: 4, title: 'x'.repeat(121), body: 'x'.repeat(20) }).ok, false)
  // Publicar en landing sin permiso de uso: rechazado.
  assert.equal(validarResena({ rating: 5, body: 'Texto suficientemente largo.', publishLanding: true }).ok, false)
  assert.equal(
    validarResena({
      rating: 5,
      body: 'Texto suficientemente largo.',
      usePermission: true,
      publishLanding: 'si',
    }).ok,
    false
  )
})

test('P5 vídeo testimonio: enlace https, permiso de uso y publicación', () => {
  const ok = validarVideoTestimonio({
    videoUrl: 'https://example.com/video.mp4',
    usePermission: true,
    publishLanding: true,
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.data.videoUrl, 'https://example.com/video.mp4')
  assert.equal(ok.data.usePermission, true)
  assert.equal(ok.data.publishLanding, true)

  assert.equal(validarVideoTestimonio(null).ok, false)
  // El vídeo siempre exige permiso de uso, como en el formulario del hub.
  assert.equal(validarVideoTestimonio({ videoUrl: 'https://example.com/v.mp4' }).ok, false)
  assert.equal(validarVideoTestimonio({ videoUrl: 'https://example.com/v.mp4', usePermission: false }).ok, false)
  assert.equal(validarVideoTestimonio({ videoUrl: 'http://example.com/v.mp4', usePermission: true }).ok, false)
  assert.equal(validarVideoTestimonio({ videoUrl: 'javascript:alert(1)', usePermission: true }).ok, false)
  assert.equal(
    validarVideoTestimonio({ videoUrl: 'https://example.com/v.mp4', usePermission: true, publishLanding: 'si' }).ok,
    false
  )
  assert.equal(validarVideoTestimonio({ videoUrl: 'https://example.com/v.mp4', usePermission: true }).ok, true)
})

test('P5 código y enlace de referido: AL + 6 hexadecimales, ref y utm_content sin pisar otros', () => {
  assert.equal(codigoReferidoValido('al12ab34'), 'AL12AB34')
  assert.equal(codigoReferidoValido(' ALABCDEF '), 'ALABCDEF')
  assert.equal(codigoReferidoValido('AB123456'), null)
  assert.equal(codigoReferidoValido('AL12'), null)
  assert.equal(codigoReferidoValido('AL12AB3G'), null)
  assert.equal(codigoReferidoValido(null), null)

  const enlace = enlaceReferido('https://example.com/form?utm_source=ig', 'AL12AB34')
  assert.ok(enlace)
  const u = new URL(enlace)
  assert.equal(u.searchParams.get('ref'), 'AL12AB34')
  assert.equal(u.searchParams.get('utm_content'), 'AL12AB34')
  assert.equal(u.searchParams.get('utm_source'), 'ig')
  assert.equal(enlaceReferido(null, 'AL12AB34'), null)
  assert.equal(enlaceReferido('https://example.com/form', 'NO-VALE'), null)
})

test('P5 solicitud, moderación, recompensa y resumen honesto', () => {
  assert.equal(validarSolicitudResena({ formationId: FORMACION }).ok, true)
  assert.equal(validarSolicitudResena({ formationId: 'x' }).ok, false)
  assert.equal(validarSolicitudResena(null).ok, false)

  assert.equal(validarModeracion({ status: 'aprobada', publishLanding: true }).ok, true)
  assert.equal(validarModeracion({ status: 'rechazada' }).ok, true)
  assert.equal(validarModeracion({ status: 'rechazada', publishLanding: true }).ok, false)
  assert.equal(validarModeracion({ status: 'recibida' }).ok, false)
  assert.equal(validarModeracion({ status: 'aprobada', publishLanding: 'si' }).ok, false)
  assert.equal(validarModeracion(null).ok, false)

  // El vídeo usa los estados de su CHECK (`aprobado` / `rechazado`), no los de la reseña.
  assert.equal(validarModeracionVideo({ status: 'aprobado', publishLanding: true }).ok, true)
  assert.equal(validarModeracionVideo({ status: 'rechazado' }).ok, true)
  assert.equal(validarModeracionVideo({ status: 'rechazado', publishLanding: true }).ok, false)
  assert.equal(validarModeracionVideo({ status: 'aprobada' }).ok, false)
  assert.equal(validarModeracionVideo({ status: 'rechazada' }).ok, false)
  assert.equal(validarModeracionVideo(null).ok, false)

  assert.deepEqual(validarRecompensaReferido({ pagado: true }), { ok: true, data: { pagado: true } })
  assert.deepEqual(validarRecompensaReferido({ pagado: false }), { ok: true, data: { pagado: false } })
  assert.equal(validarRecompensaReferido({ pagado: 'si' }).ok, false)
  assert.equal(validarRecompensaReferido(null).ok, false)

  assert.deepEqual(ESTADOS_REFERIDO, ['registrado', 'activo', 'pagado'])

  const vacio = resumenResenas([])
  assert.equal(vacio.media, null)
  assert.equal(vacio.recibidas, 0)
  const conDatos = resumenResenas([
    { status: 'solicitada', rating: null },
    { status: 'recibida', rating: 5 },
    { status: 'aprobada', rating: 4 },
    { status: 'rechazada', rating: 1 },
  ])
  assert.equal(conDatos.pendientes, 1)
  assert.equal(conDatos.recibidas, 3)
  assert.equal(conDatos.aprobadas, 1)
  assert.equal(conDatos.rechazadas, 1)
  assert.equal(conDatos.media, 3.33)
})

test('P5 migración: 4 tablas con RLS RESTRICTIVE, sin grants, código de referido y triggers', async () => {
  const sql = await leer('supabase/migrations/20261222230000_student_reviews_p5.sql')
  for (const tabla of [
    'student_referral_config',
    'student_referrals',
    'student_reviews',
    'student_video_testimonials',
  ]) {
    assert.match(sql, new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${tabla}`))
  }
  assert.match(sql, /ADD COLUMN IF NOT EXISTS referral_code TEXT/)
  assert.match(sql, /student_formations_tenant_referral_code_uidx/)
  assert.match(sql, /BEFORE INSERT ON public\.student_formations/)
  assert.match(sql, /AFTER INSERT ON public\.sales/)
  assert.match(sql, /AFTER INSERT ON public\.student_formation_milestones/)
  assert.match(sql, /UNIQUE \(tenant_id, contact_id\)/)
  assert.match(sql, /UNIQUE \(tenant_id, formation_id, milestone\)/)
  assert.match(sql, /UNIQUE \(tenant_id, formation_id\)/)
  assert.match(sql, /CHECK \(NOT publish_landing OR use_permission\)/)
  assert.match(sql, /status IN \('solicitada', 'recibida', 'aprobada', 'rechazada'\)/)
  assert.match(sql, /status IN \('recibido', 'aprobado', 'rechazado'\)/)
  assert.match(sql, /status IN \('registrado', 'activo', 'pagado'\)/)
  assert.match(sql, /SECURITY DEFINER/)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.student_generar_codigo_referido/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.%I FROM anon, authenticated/)
  assert.match(sql, /AS RESTRICTIVE FOR ALL/)
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/)
  assert.match(sql, /handle_updated_at/)
})

test('P5 corrección: el trigger automático no duplica una reseña ya pedida a mano', async () => {
  const sql = await leer('supabase/migrations/20261222233000_student_reviews_p5_una_solicitud.sql')
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.student_reviews_solicitud_hito\(\)/)
  assert.match(sql, /WHERE NOT EXISTS \(/)
  assert.match(sql, /WHERE tenant_id = NEW\.tenant_id/)
  assert.match(sql, /AND formation_id = NEW\.formation_id/)
  assert.match(sql, /ON CONFLICT \(tenant_id, formation_id, milestone\) DO NOTHING/)
  assert.match(
    sql,
    /REVOKE ALL ON FUNCTION public\.student_reviews_solicitud_hito\(\) FROM PUBLIC, anon, authenticated/
  )

  const servidor = await leer('lib/students/resenas-servidor.ts')
  assert.match(servidor, /\.from\('sales'\)/)
  assert.match(servidor, /status: saleId \? 'activo' : 'registrado'/)
})

test('P5 APIs admin y pública: permisos, aislamiento, moderación y webhook de referidos', async () => {
  const reviews = await leer('app/api/[tenant]/evergreen/students/reviews/route.ts')
  assert.match(reviews, /requireTenant/)
  assert.match(reviews, /autorizaAlumnos\(sb, t\.role, t\.userId\)/)
  assert.match(reviews, /validarSolicitudResena\(body\)/)
  assert.match(reviews, /milestone: 'manual'/)
  assert.match(reviews, /23505/)
  assert.match(reviews, /status: 500/)

  const moderar = await leer('app/api/[tenant]/evergreen/students/reviews/[id]/route.ts')
  assert.match(moderar, /validarModeracion\(body\)/)
  assert.match(moderar, /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(moderar, /Todavía no hay respuesta del alumno/)
  assert.match(moderar, /La reseña no tiene permiso de uso/)

  const videos = await leer('app/api/[tenant]/evergreen/students/reviews/videos/[id]/route.ts')
  assert.match(videos, /validarModeracionVideo\(body\)/)
  assert.doesNotMatch(videos, /validarModeracion\(body\)/)
  assert.match(videos, /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(videos, /El vídeo no tiene permiso de uso/)

  const refs = await leer('app/api/[tenant]/evergreen/students/referrals/route.ts')
  assert.match(refs, /normalizarConfigReferidos\(body\)/)
  assert.match(refs, /onConflict: 'tenant_id'/)

  const ref = await leer('app/api/[tenant]/evergreen/students/referrals/[id]/route.ts')
  assert.match(ref, /validarRecompensaReferido\(body\)/)
  assert.doesNotMatch(ref, /reward_note/)
  assert.match(ref, /El referido aún no tiene venta/)
  assert.match(ref, /\.eq\('tenant_id', t\.tenantId\)/)

  const servidor = await leer('lib/students/resenas-servidor.ts')
  assert.match(servidor, /\.eq\('sales\.tenant_id', tenantId\)/)
  assert.match(servidor, /\.eq\('sales\.contacts\.tenant_id', tenantId\)/)
  assert.match(servidor, /\.eq\('contacts\.tenant_id', tenantId\)/)
  assert.match(servidor, /No se pudo cargar reseñas y referidos/)
  assert.match(servidor, /registrarReferidoAlumno/)
  assert.match(servidor, /No se pudo cargar tu opinión y referidos/)

  const webhook = await leer('app/api/[tenant]/evergreen/webhooks/ghl/route.ts')
  assert.match(webhook, /registrarReferidoAlumno\(sb, tenantId, contact\.id, payload\)/)
  assert.match(webhook, /if \(!ref\)/)

  const pubReview = await leer('app/api/public-hub/[token]/reviews/route.ts')
  assert.match(pubReview, /limitar\(/)
  assert.match(pubReview, /resolverFormacionHubPublica\(sb, token\)/)
  assert.match(pubReview, /validarResena\(body\)/)
  assert.match(pubReview, /x\.status === 'solicitada'/)
  assert.match(pubReview, /Cache-Control/)
  assert.doesNotMatch(pubReview, /console\.log/)

  const pubTestimonial = await leer('app/api/public-hub/[token]/testimonial/route.ts')
  assert.match(pubTestimonial, /validarVideoTestimonio\(body\)/)
  assert.match(pubTestimonial, /onConflict: 'tenant_id,formation_id'/)
  assert.match(pubTestimonial, /export async function DELETE/)

  const upload = await leer('app/api/public-hub/[token]/testimonial/upload-url/route.ts')
  assert.match(upload, /createSignedUploadUrl/)
  assert.match(upload, /validar|MIME_VIDEO/)
  assert.match(upload, /students\/\$\{f\.tenant_id\}\/\$\{f\.id\}/)

  const hub = await leer('app/api/public-hub/[token]/route.ts')
  assert.match(hub, /cargarResenasHub\(/)
  assert.match(hub, /resenas: \{ resena: resenasHub\.resena, video: resenasHub\.video \}/)
  assert.match(hub, /referido: resenasHub\.referido/)

  const fixture = JSON.parse(await leer('tests/fixtures/tablas-con-subcuenta.json')).tablas
  for (const tabla of [
    'student_referral_config',
    'student_referrals',
    'student_reviews',
    'student_video_testimonials',
  ]) {
    assert.ok(fixture.includes(tabla), tabla)
  }
  assert.deepEqual(fixture, [...fixture].sort(), 'la lista del fixture debe estar en orden alfabético')
})

test('P5 pantalla, hub y navegación: reseñas separadas del vídeo, permiso y sin text-[11px]', async () => {
  const pagina = (
    await Promise.all(
      [
        'app/[tenant]/students/resenas/page.tsx',
        'components/students/resenas/FichaResena.tsx',
        'components/students/resenas/Referidos.tsx',
      ].map(leer)
    )
  ).join('\n')
  assert.match(pagina, /Volver a Clientes/)
  assert.match(pagina, /Reseñas y referidos/)
  assert.match(pagina, /Reseñas escritas/)
  assert.match(pagina, /Vídeos testimoniales/)
  assert.match(pagina, /Personas que han traído tus clientes/)
  assert.match(pagina, /Sin datos: aún no hay referidos registrados/)
  assert.match(pagina, /Sin datos: aún ningún cliente ha enviado su reseña/)
  assert.match(pagina, /Publicar en tu página/)
  assert.match(pagina, /moderarVideo\(v, 'aprobado'\)/)
  assert.match(pagina, /moderarVideo\(v, 'rechazado'\)/)
  assert.doesNotMatch(pagina, /moderarVideo\(v, 'aprobada'\)/)
  assert.doesNotMatch(pagina, /\?ref=`/)
  assert.match(pagina, /min-h-11/)
  assert.match(pagina, /from '@\/components\/ui\/skeleton'/)
  assert.doesNotMatch(pagina, /dangerouslySetInnerHTML/)
  assert.doesNotMatch(pagina, /text-\[11px\]/)
  assert.doesNotMatch(pagina, /animate-pulse/)

  const hub = await leer('components/students/HubAlumnoPublico.tsx')
  assert.match(hub, /Tu opinión/)
  assert.match(hub, /Vídeo testimonio/)
  assert.match(hub, /Recomienda y gana/)
  assert.match(hub, /Doy permiso para usar mi reseña/)
  assert.match(hub, /se guardan por separado/)
  assert.match(hub, /\/reviews`/)
  assert.match(hub, /\/testimonial`/)
  assert.match(hub, /\/testimonial\/upload-url`/)
  assert.match(hub, /min-h-11/)
  assert.doesNotMatch(hub, /text-\[11px\]/)

  const nav = await leer('lib/nav.ts')
  assert.match(nav, /href: '\/students\/resenas'/)
  const permisos = await leer('lib/auth/permissions.ts')
  assert.match(permisos, /\/students\/resenas/)
})
