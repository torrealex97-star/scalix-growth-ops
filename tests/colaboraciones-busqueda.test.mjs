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
import { ACTORES_POR_DEFECTO, construirInputApify, getColabApifyActores } from '../lib/colaboraciones/apify.ts'
import { hashTokenApify, normalizarTokenApify } from '../lib/colaboraciones/apify-cuentas.ts'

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

const leerPantalla = async () =>
  (
    await Promise.all(
      ['app/[tenant]/marketing/afiliados/buscar/page.tsx', 'components/colaboraciones/FormularioBusqueda.tsx'].map(leer)
    )
  ).join('\n')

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
  const actores = getColabApifyActores({ APIFY_COLAB_LINKEDIN_ACTOR_ID: 'x/y' })
  assert.equal(actores.linkedin, 'x/y')
  assert.equal(actores.instagram, ACTORES_POR_DEFECTO.instagram)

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
  // El setter capta (busca, añade, mueve el pipeline) pero no da de alta ni vincula colaboradoras.
  assert.match(ruta, /ROLES_PERMITIDOS = \['admin', 'director', 'manager', 'marketing', 'setter'\]/)
  assert.match(ruta, /auth\.role === 'setter' && \(body\.estado === 'ganado' \|\| body\.colaborador_id !== undefined\)/)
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

  const pagina = await leerPantalla()
  assert.match(pagina, /Buscar colaboraciones/)
  assert.match(pagina, /De encontrada a colaboradora/)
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
  assert.match(ruta, /select\(COLUMNAS_PROSPECTO, \{ count: 'exact' \}\)/) // total filtrado exacto aparte del global
  assert.match(ruta, /totalFiltrado: prospectsRes\.count \?\?/)
  assert.match(ruta, /orden === 'seguidores'/) // validación del orden
  assert.match(ruta, /esEstadoProspecto\(estado\)/)
  assert.match(ruta, /esTipoColaborador\(tipo\)/)
  assert.match(ruta, /esCanalContacto\(canal\)/)
  assert.match(ruta, /url\.searchParams\.get\('conEmail'\) === '1'/)
  assert.match(ruta, /ilike\('pais', patronPais\)/)
  assert.doesNotMatch(ruta, /seguidoresMin|seguidoresMax/) // el rango de seguidores vive en la búsqueda, no en el filtro del listado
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
  assert.match(detalle, /Añadido manualmente/) // email editado en la ficha
  assert.match(detalle, /useState\(\(\) => prospecto\?\.notas/) // no se pisan notas al cambiar de estado
  assert.match(detalle, /SheetContent/)
  assert.doesNotMatch(detalle, /dangerouslySetInnerHTML/)

  const pagina = await leerPantalla()
  assert.match(pagina, /nombre: 'Perfiles'/)
  assert.match(pagina, /Dónde contestan más/)
  assert.match(pagina, /Solo con email/)
  assert.match(pagina, /ProspectoDetalle/)
  assert.match(pagina, /enviarAlCrm/)
  assert.match(pagina, /darDeAltaColaborador/)
  assert.match(pagina, /Seguidores mínimos/)
  assert.match(pagina, /key=\{detalle\?\.id \?\? 'sin-detalle'\}/)
  assert.match(pagina, /\/evergreen\/colaboradores`/)
  assert.match(pagina, /<FilaFicha key=\{p\.id\} href=\{null\} onAbrir=\{abrir\}>/) // la fila entera abre la ficha
  assert.match(pagina, /parteDe\(totales\.altas, totales\.contactados/) // `parteDe` no inventa tasas sin denominador
  assert.doesNotMatch(pagina, /dangerouslySetInnerHTML/)
})

test('colaboraciones: varias cuentas de Apify por subcuenta, rotación y token cifrado', async () => {
  assert.equal(normalizarTokenApify('  apify_api_1234567890  '), 'apify_api_1234567890')
  assert.equal(normalizarTokenApify('corto'), null)
  assert.equal(normalizarTokenApify('token con espacios'), null)
  assert.equal(normalizarTokenApify(123), null)
  assert.equal(hashTokenApify(' apify_api_1234567890 ').length, 64)
  assert.notEqual(hashTokenApify('token-a-123456'), hashTokenApify('token-b-123456'))

  const actores = getColabApifyActores({ APIFY_COLAB_LINKEDIN_ACTOR_ID: 'x/y' })
  assert.equal(actores.linkedin, 'x/y')
  assert.equal(actores.instagram, ACTORES_POR_DEFECTO.instagram)

  const sql = await leer('supabase/migrations/20261223000000_colaboraciones_apify_cuentas.sql')
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.colab_apify_accounts/)
  assert.match(sql, /token_encrypted   TEXT NOT NULL/)
  assert.match(sql, /token_hash        TEXT NOT NULL CHECK \(char_length\(token_hash\) = 64\)/)
  assert.match(sql, /UNIQUE \(tenant_id, token_hash\)/)
  assert.match(sql, /estado            TEXT NOT NULL DEFAULT 'activa' CHECK \(estado IN \('activa', 'pausada'\)\)/)
  assert.match(
    sql,
    /ADD COLUMN IF NOT EXISTS apify_account_id UUID REFERENCES public\.colab_apify_accounts\(id\) ON DELETE SET NULL/
  )
  assert.match(sql, /ADD COLUMN IF NOT EXISTS procesando_desde TIMESTAMPTZ/)
  assert.match(sql, /CREATE INDEX IF NOT EXISTS colab_search_jobs_apify_account_idx/)
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/)
  assert.match(sql, /REVOKE ALL ON public\.colab_apify_accounts FROM anon, authenticated/)
  assert.match(sql, /AS RESTRICTIVE FOR ALL/)
  assert.match(sql, /NOTIFY pgrst, 'reload schema'/)

  const lib = await leer('lib/colaboraciones/apify-cuentas.ts')
  assert.match(lib, /inspectEncryptedSecret/)
  assert.match(lib, /encryptSecret\(token\)/)
  assert.match(lib, /hashTokenApify\(token\)/)
  assert.match(lib, /ApifyService\.validateConnection\(token\)/)
  assert.match(lib, /Ese token ya está conectado en esta subcuenta/)
  assert.match(lib, /MAX_CUENTAS = 20/)
  assert.match(lib, /No se pudieron leer las cuentas de Apify/)
  assert.match(lib, /Hay búsquedas en curso con esta cuenta/)
  assert.match(lib, /cuentas\.sort\(\(a, b\) =>/) // preferencia por cuentas sin error reciente
  assert.match(lib, /tokenDeJobApify/)
  assert.match(lib, /APIFY_API_TOKEN\?\.trim\(\)/) // fallback a la cuenta heredada
  assert.doesNotMatch(lib, /console\.log/)

  const ruta = await leer('app/api/[tenant]/evergreen/colaboraciones/buscar/route.ts')
  assert.match(ruta, /listarCuentasApifyPublicas/)
  assert.match(ruta, /listarCuentasApifyEjecutables/)
  assert.match(ruta, /getColabApifyActores\(cfgEnv\)/)
  assert.match(ruta, /reconciliarBusquedasColab\(sb, cfgEnv, auth\.tenantId\)/)
  // A quien entra porque le han añadido la pantalla no se le mandan las cuentas.
  // La setter capta, pero no recibe titular ni consumo de las cuentas de Apify.
  assert.match(ruta, /ADMINISTRAN_APIFY = \['admin', 'director', 'manager', 'marketing'\]/)
  assert.match(ruta, /cuentasApify: auth\.role && ADMINISTRAN_APIFY\.includes\(auth\.role\) \? cuentasApify : \[\]/)
  assert.match(ruta, /configurado = cuentasApify\.some/)
  assert.match(ruta, /conecta una cuenta de Apify o añade el API Token/)
  assert.match(ruta, /crearBusquedaColaborador\([\s\S]*?cuentasRes\.cuentas/)

  const apify = await leer('lib/colaboraciones/apify.ts')
  assert.match(apify, /for \(const cuenta of cuentas\)/)
  assert.match(apify, /marcarErrorCuenta\(cuenta, mensaje\)/)
  assert.match(apify, /marcarUsoCuenta\(cuenta, actorRun\)/)
  assert.match(apify, /apify_account_id: cuenta\.id/)
  assert.match(apify, /Ninguna de las \$\{cuentas\.length\} cuentas de Apify pudo lanzar la búsqueda/)
  assert.match(apify, /tokenDeJobApify/)
  assert.match(apify, /procesarResultadoColab\(sb, token, runId/) // el webhook procesa con el token de la cuenta que lanzó
  assert.match(apify, /job\.procesando_desde/) // lease propio, no started_at
  assert.match(apify, /\.eq\('procesando_desde', claimedAt\)/)
  assert.match(apify, /\.upsert\(filas, \{ onConflict: 'tenant_id,plataforma,dedupe_key' \}\)/) // un solo upsert, sin N+1
  assert.doesNotMatch(apify, /started_at: claimedAt/) // no pisa la hora de inicio del run
  assert.doesNotMatch(apify, /getColabApifyConfig/) // quedó sustituido por cuentas
  assert.doesNotMatch(apify, /console\.log/)

  const webhook = await leer('app/api/webhooks/apify/route.ts')
  assert.match(webhook, /tokenDeJobApify/)
  assert.match(webhook, /apify_account_id/)
  assert.match(webhook, /La cuenta de Apify de esta búsqueda ya no está disponible/)

  const rutaCuentas = await leer('app/api/[tenant]/evergreen/colaboraciones/apify-cuentas/route.ts')
  assert.match(rutaCuentas, /requireTenant/)
  assert.match(rutaCuentas, /ROLES_PERMITIDOS = \['admin', 'director', 'manager', 'marketing'\]/)
  assert.match(rutaCuentas, /crearCuentaApify/)
  assert.match(rutaCuentas, /actualizarCuentaApify/)
  assert.match(rutaCuentas, /eliminarCuentaApify/)
  assert.match(rutaCuentas, /export async function POST/)
  assert.match(rutaCuentas, /export async function PATCH/)
  assert.match(rutaCuentas, /export async function DELETE/)
  assert.doesNotMatch(rutaCuentas, /export async function GET/) // la lista vive en el GET de buscar
  assert.doesNotMatch(rutaCuentas, /token_encrypted/) // el token cifrado no se expone en la ruta
  assert.doesNotMatch(rutaCuentas, /select\('\*'\)/)

  const settings = await leer('app/api/[tenant]/evergreen/settings/integraciones/route.ts')
  assert.match(settings, /listarCuentasApifyPublicas/)
  assert.match(settings, /configuredKeys\.add\('APIFY_API_TOKEN'\)/) // health ve las cuentas conectadas
  assert.match(settings, /listarCuentasApifyEjecutables\(svc\(\), tenantId, cfg\)/) // prueba con una cuenta si no hay token heredado

  const panel = await leer('components/colaboraciones/CuentasApifyPanel.tsx')
  assert.match(panel, /Cuentas de Apify/)
  assert.match(panel, /Probar y conectar/)
  assert.match(panel, /Probar/)
  assert.match(panel, /Pausar/)
  assert.match(panel, /Activar/)
  assert.match(panel, /Quitar/)
  assert.match(panel, /El token guardado no se puede descifrar/)
  assert.match(panel, /type="password"/) // el token no se muestra al escribir
  assert.match(panel, /SheetContent/)
  assert.doesNotMatch(panel, /dangerouslySetInnerHTML/)

  const pagina = await leerPantalla()
  assert.match(pagina, /CuentasApifyPanel/)
  assert.match(pagina, /Cuentas de Apify/)
  assert.match(pagina, /Conectar cuenta de Apify/)
  assert.match(pagina, /Se usará la cuenta activa con menos uso reciente/)
  assert.match(pagina, /masFiltros/)
  assert.match(pagina, /Más filtros \(nicho, cargo, ciudad, seguidores, idioma\)/)
  assert.match(pagina, /formAbierto/) // búsqueda plegable cuando ya hay pipeline
  assert.match(pagina, /Ocultar/) // botón para plegar el formulario
  assert.match(pagina, /Abrir nueva búsqueda/)
  assert.match(pagina, /min-h-10/)
  assert.match(pagina, /scroll-mt-24/) // el salto a Nueva búsqueda no queda bajo la cabecera fija
  assert.match(pagina, /No hay ninguna cuenta de Apify activa en esta subcuenta/)
  assert.match(pagina, /totalFiltrado/) // distingue coincidencias filtradas del total global
  assert.match(pagina, /con estos filtros, de/) // el total no se confunde con lo filtrado
})
