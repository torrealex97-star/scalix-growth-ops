import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  CANALES_CONTACTO,
  ESTADOS_PROSPECTO,
  PLATAFORMAS_COLAB,
  consultaDeBusqueda,
  enlaceWhatsapp,
  esCanalContacto,
  expandirItemsApify,
  mensajeContactoColaborador,
  normalizarProspecto,
  parseSeguidores,
  validarBusquedaColaborador,
} from '../lib/colaboraciones/tipos.ts'
import { ACTORES_POR_DEFECTO, construirInputApify, getColabApifyConfig } from '../lib/colaboraciones/apify.ts'

const leer = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8')

const BASE = {
  tipo: 'influencer',
  plataforma: 'instagram',
  palabrasClave: 'bienestar femenino',
  nicho: 'salud',
  cargo: 'fundadora',
  pais: 'España',
  ciudad: 'Madrid',
  idioma: 'es',
  seguidoresMin: 5000,
  seguidoresMax: null,
  limite: 25,
}

test('búsqueda de colaboraciones: valida vocabulario, límites y coincide con la BD', async () => {
  const ok = validarBusquedaColaborador(BASE)
  assert.equal(ok.ok, true)
  assert.equal(ok.data.plataforma, 'instagram')

  const limiteClamp = validarBusquedaColaborador({ ...BASE, limite: 9999 })
  assert.equal(limiteClamp.ok, true)
  assert.equal(limiteClamp.data.limite, 100)

  assert.equal(validarBusquedaColaborador({ ...BASE, palabrasClave: ' ' }).ok, false)
  assert.equal(validarBusquedaColaborador({ ...BASE, plataforma: 'myspace' }).ok, false)
  assert.equal(validarBusquedaColaborador({ ...BASE, seguidoresMin: 100, seguidoresMax: 10 }).ok, false)

  const sql = await leer('supabase/migrations/20261222100000_colaboraciones_busqueda.sql')
  for (const p of PLATAFORMAS_COLAB) assert.match(sql, new RegExp(`'${p}'`))
  for (const e of ESTADOS_PROSPECTO) assert.match(sql, new RegExp(`'${e}'`))
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.colab_search_jobs/)
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.colab_prospects/)
  assert.match(sql, /UNIQUE \(tenant_id, plataforma, dedupe_key\)/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.%I FROM anon, authenticated/)
  assert.match(sql, /AS RESTRICTIVE FOR ALL/)
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/)
})

test('búsqueda de colaboraciones: input por plataforma y actores configurables', () => {
  const cfg = getColabApifyConfig({ APIFY_API_TOKEN: ' token ', APIFY_COLAB_LINKEDIN_ACTOR_ID: 'x/y' })
  assert.ok(cfg)
  assert.equal(cfg.actores.linkedin, 'x/y')
  assert.equal(cfg.actores.instagram, ACTORES_POR_DEFECTO.instagram)
  assert.equal(getColabApifyConfig({}), null)

  const ig = construirInputApify(BASE)
  assert.equal(ig.platform, 'instagram')
  assert.equal(ig.maxResults, 25)
  assert.equal(ig.followersMin, 5000)
  assert.deepEqual(ig.audienceLocations, ['España'])
  assert.match(String(ig.keywords), /bienestar femenino/)
  assert.match(consultaDeBusqueda({ ...BASE, tipo: 'trabajador' }), /freelance disponible/)

  const maps = construirInputApify({ ...BASE, plataforma: 'google_maps', tipo: 'empresa_local' })
  assert.deepEqual(maps.searchStringsArray, [
    consultaDeBusqueda({ ...BASE, plataforma: 'google_maps', tipo: 'empresa_local' }),
  ])
  assert.equal(maps.locationQuery, 'Madrid, España')
  assert.equal(maps.maxCrawledPlacesPerSearch, 25)

  const podcast = construirInputApify({ ...BASE, plataforma: 'podcast', tipo: 'podcast' })
  assert.match(String(podcast.queries), /podcasts\.apple\.com/)
  assert.equal(podcast.countryCode, undefined)

  const linkedin = construirInputApify({ ...BASE, plataforma: 'linkedin', tipo: 'b2b' })
  assert.equal(linkedin.action, 'get-profiles')
  assert.deepEqual(linkedin.location, ['Madrid, España'])

  const empleo = construirInputApify({ ...BASE, plataforma: 'empleo', tipo: 'trabajador' })
  assert.equal(empleo.maxItems, 25)
  assert.equal(empleo.datePosted, 'pastMonth')
})

test('búsqueda de colaboraciones: normaliza perfiles, emails, seguidores y descarta basura', () => {
  assert.equal(parseSeguidores('12,5K'), 12500)
  assert.equal(parseSeguidores('1.2M'), 1200000)
  assert.equal(parseSeguidores('sin datos'), null)

  const perfil = normalizarProspecto(
    {
      fullName: 'Ana Pérez',
      username: '@ana_perez',
      profileUrl: 'https://instagram.com/ana_perez',
      biography: 'Mentora de bienestar. Escríbeme a ANA@ejemplo.com',
      followersCount: '12,5K',
      category: 'Salud',
      country: 'España',
      city: 'Madrid',
    },
    { plataforma: 'instagram', tipo: 'influencer' }
  )
  assert.ok(perfil)
  assert.equal(perfil.handle, 'ana_perez')
  assert.equal(perfil.email, 'ana@ejemplo.com')
  assert.equal(perfil.emailOrigen, 'bio')
  assert.equal(perfil.seguidores, 12500)
  assert.equal(perfil.dedupeKey, 'instagram:https://instagram.com/ana_perez')

  const empresa = normalizarProspecto(
    {
      title: 'Clínica Salud',
      url: 'https://maps.google.com/?cid=123',
      phone: '+34 600 000 000',
      categories: ['Clínica'],
    },
    { plataforma: 'google_maps', tipo: 'empresa_local' }
  )
  assert.ok(empresa)
  assert.equal(empresa.telefono, '+34 600 000 000')
  assert.equal(empresa.nicho, 'Clínica')
  assert.equal(empresa.urlPerfil, 'https://maps.google.com/?cid=123')

  assert.equal(normalizarProspecto({ foo: 'bar' }, { plataforma: 'web', tipo: 'b2b' }), null)
  assert.equal(
    normalizarProspecto(
      { title: 'Resultado', username: 'resultado', url: 'javascript:alert(1)' },
      { plataforma: 'web', tipo: 'b2b' }
    )?.urlPerfil,
    null
  )

  const expandidos = expandirItemsApify([
    {
      searchQuery: 'podcast salud',
      searchResults: [
        { title: 'A', url: 'https://a.com' },
        { title: 'B', url: 'https://b.com' },
      ],
    },
    { fullName: 'Suelto' },
  ])
  assert.equal(expandidos.length, 3)
  assert.equal(expandidos[0]._consulta, 'podcast salud')
})

test('búsqueda de colaboraciones: rutas, webhook, pantalla y sin datos inventados', async () => {
  const ruta = await leer('app/api/[tenant]/evergreen/colaboraciones/buscar/route.ts')
  assert.match(ruta, /requireTenant/)
  assert.match(ruta, /ROLES_PERMITIDOS = \['admin', 'director', 'manager', 'marketing'\]/)
  assert.match(ruta, /\.eq\('tenant_id', auth\.tenantId\)/)
  assert.match(ruta, /reconciliarBusquedasColab/)
  assert.match(ruta, /validarBusquedaColaborador/)
  assert.match(ruta, /No se pudo leer el pipeline de colaboradores/)
  assert.doesNotMatch(ruta, /select\('\*'\)/)

  const lib = await leer('lib/colaboraciones/apify.ts')
  assert.match(lib, /onConflict: 'tenant_id,plataforma,dedupe_key'/)
  assert.match(lib, /No se envían estado\/notas\/fecha_contacto/)
  assert.match(lib, /\.eq\('estado', job\.estado\)/)

  const webhook = await leer('app/api/webhooks/apify/route.ts')
  assert.match(webhook, /colab_search_jobs/)
  assert.match(webhook, /procesarResultadoColab/)
  assert.match(webhook, /APIFY_WEBHOOK_SECRET/)

  const pagina = await leer('app/[tenant]/marketing/afiliados/buscar/page.tsx')
  assert.match(pagina, /Buscar colaboraciones/)
  assert.match(pagina, /Pipeline de contacto de colaboradores/)
  assert.match(pagina, /Apify no está configurado/)
  assert.match(pagina, /significa que la fuente no está conectada/)
  assert.match(pagina, /No se muestran cifras parciales/)
  assert.doesNotMatch(pagina, /dangerouslySetInnerHTML/)

  const layout = await leer('app/[tenant]/marketing/afiliados/layout.tsx')
  assert.match(layout, /\/marketing\/afiliados\/buscar/)
  const nav = await leer('lib/nav.ts')
  assert.match(nav, /href: '\/marketing\/afiliados\/buscar'/)
  const permisos = await leer('lib/auth/permissions.ts')
  assert.match(permisos, /\/marketing\/afiliados\/buscar/)

  const fixture = JSON.parse(await leer('tests/fixtures/tablas-con-subcuenta.json')).tablas
  assert.ok(fixture.includes('colab_search_jobs'))
  assert.ok(fixture.includes('colab_prospects'))

  const catalogo = await leer('lib/integrations-catalog.ts')
  assert.match(catalogo, /APIFY_COLAB_LINKEDIN_ACTOR_ID/)
})

test('búsqueda de colaboraciones: canales de contacto, WhatsApp y mensaje base', () => {
  for (const c of CANALES_CONTACTO) assert.equal(esCanalContacto(c), true)
  assert.equal(esCanalContacto('fax'), false)
  assert.equal(esCanalContacto(null), false)

  assert.equal(enlaceWhatsapp('+34 600 123 456'), 'https://wa.me/34600123456')
  assert.equal(enlaceWhatsapp('0034 600123456'), 'https://wa.me/34600123456')
  assert.equal(enlaceWhatsapp('123'), null)
  assert.equal(enlaceWhatsapp(null), null)

  const mensaje = mensajeContactoColaborador({ nombre: 'Ana Pérez', nicho: 'salud', plataforma: 'instagram' })
  assert.match(mensaje, /^Hola Ana:/)
  assert.match(mensaje, /Instagram/)
  assert.match(mensaje, /sobre salud/)
  assert.doesNotMatch(mensaje, /\[Nicho\]/)
  assert.match(mensajeContactoColaborador({ nombre: 'Ana', plataforma: 'youtube' }), /tu contenido/)
})

test('búsqueda de colaboraciones: pipeline, métricas acumuladas, CRM y alta de colaborador', async () => {
  const sql = await leer('supabase/migrations/20261222110000_colaboraciones_pipeline.sql')
  for (const col of [
    'canal_contacto',
    'respondido_at',
    'reunion_at',
    'alta_at',
    'descartado_at',
    'motivo_descarte',
    'crm_contact_id',
    'colaborador_id',
  ]) {
    assert.match(sql, new RegExp(`ADD COLUMN IF NOT EXISTS ${col}`))
  }
  for (const c of CANALES_CONTACTO) assert.match(sql, new RegExp(`'${c}'`))
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.colab_prospect_metricas\(p_tenant_id UUID\)/)
  assert.match(sql, /FILTER \(WHERE p\.fecha_contacto IS NOT NULL\)/)
  assert.match(sql, /FILTER \(WHERE p\.respondido_at IS NOT NULL\)/)
  assert.match(sql, /FILTER \(WHERE p\.reunion_at IS NOT NULL\)/)
  assert.match(sql, /FILTER \(WHERE p\.alta_at IS NOT NULL OR p\.colaborador_id IS NOT NULL\)/)
  assert.match(sql, /FILTER \(WHERE p\.descartado_at IS NOT NULL OR p\.estado = 'descartado'\)/)
  assert.match(sql, /GROUP BY p\.plataforma, p\.estado/)
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.colab_prospect_metricas\(UUID\) FROM PUBLIC, anon, authenticated/)
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.colab_prospect_metricas\(UUID\) TO service_role/)

  const ruta = await leer('app/api/[tenant]/evergreen/colaboraciones/buscar/route.ts')
  assert.match(ruta, /\.rpc\('colab_prospect_metricas', \{ p_tenant_id: auth\.tenantId \}\)/)
  assert.match(ruta, /conteos\[f\.estado\] \+= f\.total/)
  assert.match(ruta, /orden === 'seguidores'/) // validación del orden
  assert.match(ruta, /esEstadoProspecto\(estado\)/)
  assert.match(ruta, /esTipoColaborador\(tipo\)/)
  assert.match(ruta, /esCanalContacto\(canal\)/)
  assert.match(ruta, /url\.searchParams\.get\('conEmail'\) === '1'/)
  assert.match(ruta, /seguidoresMin/)
  assert.match(ruta, /ilike\('pais', patronPais\)/)
  assert.match(ruta, /No se pudieron calcular las métricas del pipeline/)
  assert.match(ruta, /accion === 'al_crm'/)
  assert.match(ruta, /\.rpc\('contacts_get_or_create'/) // reutiliza el resolvedor atómico del CRM
  assert.match(ruta, /entity_type: 'contact'/) // auditoría del alta en CRM
  assert.match(ruta, /crm_contact_id: contactId/) // enlaza prospecto con contacto
  assert.match(ruta, /Colaborador no encontrado en la subcuenta/)
  assert.match(ruta, /\.eq\('tenant_id', auth\.tenantId\)\s*\.eq\('id', body\.id\)/)
  assert.match(ruta, /if \(esContactadoOAvanzado && !actual\.fecha_contacto\) update\.fecha_contacto = ahora/)
  assert.match(ruta, /estado === 'reunion' && !actual\.reunion_at/) // rellena la etapa de reunión
  assert.match(ruta, /estado === 'ganado' && !actual\.alta_at/)
  assert.match(ruta, /estado === 'descartado' && !actual\.descartado_at/)
  assert.match(ruta, /update\.email_origen = email \? 'web' : null/)
  assert.doesNotMatch(ruta, /select\('\*'\)/)

  const detalle = await leer('components/colaboraciones/ProspectoDetalle.tsx')
  assert.match(detalle, /Copiar mensaje/)
  assert.match(detalle, /Abrir email/)
  assert.match(detalle, /Enviar por WhatsApp/)
  assert.match(detalle, /Marcar contactado/)
  assert.match(detalle, /Reunión agendada/)
  assert.match(detalle, /Crear contacto en CRM/)
  assert.match(detalle, /Dar de alta como colaborador/)
  assert.match(detalle, /Motivo de descarte/)
  assert.match(detalle, /SheetContent/)
  assert.doesNotMatch(detalle, /dangerouslySetInnerHTML/)

  const pagina = await leer('app/[tenant]/marketing/afiliados/buscar/page.tsx')
  assert.match(pagina, /Contabilidad del pipeline/)
  assert.match(pagina, /Por plataforma/)
  assert.match(pagina, /Solo con email/)
  assert.match(pagina, /ProspectoDetalle/)
  assert.match(pagina, /enviarAlCrm/)
  assert.match(pagina, /darDeAltaColaborador/)
  assert.match(pagina, /\/evergreen\/colaboradores`/)
  assert.match(pagina, /hidden overflow-x-auto lg:block/) // tabla en escritorio
  assert.match(pagina, /divide-y divide-border lg:hidden/) // tarjetas en móvil
  assert.match(pagina, /sin base/) // no inventa tasas sin denominador
  assert.doesNotMatch(pagina, /dangerouslySetInnerHTML/)
})
