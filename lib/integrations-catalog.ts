// Catálogo de claves configurables desde el panel Configuración → Integraciones.
// `secret: true` => se cifra en BBDD y se muestra enmascarado. `secret: false` => texto plano.

type FieldType = 'text' | 'password' | 'textarea' | 'boolean'

export type IntegrationField = {
  key: string
  label: string
  type: FieldType
  secret: boolean
  placeholder?: string
  help?: string
  // Campos "hidden" existen en el catálogo (para poder guardarse vía el endpoint genérico)
  // pero no se pintan con el formulario genérico — tienen su propia UI a medida en la página.
  hidden?: boolean
  // `advanced: true` = no hace falta para conectar. Se pinta plegado bajo "Opciones avanzadas".
  // Un formulario con nueve campos cuando solo dos son obligatorios hace que la gente rellene lo que
  // no debe, o abandone pensando que le falta información que en realidad no necesita.
  advanced?: boolean
}

// Categoría para agrupar visualmente el catálogo en Configuración → Integraciones.
export type IntegrationCategory = 'marketing' | 'ventas' | 'pagos' | 'comunicacion' | 'ia' | 'seguridad' | 'negocio'

export const CATEGORY_LABELS: Record<IntegrationCategory, string> = {
  marketing: 'Marketing y publicidad',
  ventas: 'Ventas y agenda',
  pagos: 'Pagos y cobros',
  comunicacion: 'Comunicación',
  ia: 'Inteligencia artificial y reuniones',
  seguridad: 'Seguridad y tracking',
  negocio: 'Negocio',
}

export type IntegrationGroup = {
  id: string
  title: string
  description: string
  category: IntegrationCategory
  test?: boolean // si hay acción "probar conexión"
  required?: string[] // claves mínimas para considerar operativa la integración
  requiredAny?: string[] // alternativas: basta con una (p. ej. DeepSeek O Anthropic)
  // Pantalla donde se edita este grupo. 'empresa' = no es una integración (no hay credencial,
  // conexión que probar ni sincronización): son datos de la propia empresa y se editan en
  // Configuración → Datos de empresa. Sigue en este catálogo porque su persistencia es la misma
  // (integration_settings vía el endpoint genérico, que solo acepta claves conocidas).
  // 'tracking' = no tiene tarjeta propia en la rejilla: se edita dentro de la pantalla completa
  // Integraciones → Tracking y atribución (mismo motivo de persistencia).
  surface?: 'integraciones' | 'empresa' | 'tracking'
  // Guía de puesta en marcha. Existe porque las credenciales no se "rellenan": se van a buscar a
  // otro producto, y saber DÓNDE es la mitad del trabajo. Sin esto, configurar una integración
  // exige que alguien técnico esté delante.
  pasos?: { titulo: string; detalle: string }[]
  // Ruta del webhook ENTRANTE de este proveedor, con `{tenant}` por rellenar. La pantalla la pinta
  // ya montada y con botón de copiar: construir una URL a mano es donde se cuela la errata que
  // luego tarda una tarde en encontrarse.
  webhookPath?: string
  fields: IntegrationField[]
}

export const INTEGRATION_GROUPS: IntegrationGroup[] = [
  {
    id: 'meta',
    title: 'Meta Ads',
    description: 'Sincroniza el gasto y los leads de tus campañas de Meta.',
    category: 'marketing',
    test: true,
    required: ['META_ACCESS_TOKEN'],
    pasos: [
      {
        titulo: 'Localiza el ID de la cuenta publicitaria',
        detalle:
          'En business.facebook.com, junto al nombre de la cuenta publicitaria verás un número largo precedido de act_. Ese es el Ad Account ID. Si gestionas varias, puedes pegarlas separadas por comas.',
      },
      {
        titulo: 'Genera un token de System User (el del Explorador caduca en horas)',
        detalle:
          'En business.facebook.com › Configuración del negocio › Usuarios del sistema: crea uno (rol Administrador), asígnale la cuenta publicitaria, la Página y la cuenta de Instagram, y pulsa «Generar token» eligiendo tu app y los permisos que necesites (como mínimo ads_read para el gasto; para Instagram, instagram_basic, instagram_manage_insights, pages_show_list y pages_read_engagement). Ese token NO caduca ni se invalida al cambiar una contraseña. El token del Explorador de la API Graph sirve para probar, pero muere en horas y la sincronización se detiene.',
      },
      {
        titulo: 'Opcional: enviar conversiones a Meta (Conversions API)',
        detalle:
          'En business.facebook.com › Administrador de eventos copia el ID de tu Pixel y pégalo en «ID del Pixel». Asigna el Pixel a tu System User (Configuración del negocio › Orígenes de datos › Píxeles) con permiso de gestión. Para probarlo, en Administrador de eventos › Probar eventos copia el código TEST… y úsalo desde Integraciones antes de activar el envío real.',
      },
      {
        titulo: 'Prueba la conexión',
        detalle:
          'Si da error de permisos, casi siempre falta ads_read o el token es de una cuenta sin acceso a esa cuenta publicitaria. El gasto tarda unas horas en aparecer: Meta no lo publica al instante.',
      },
    ],
    fields: [
      {
        key: 'META_ACCESS_TOKEN',
        label: 'Access Token',
        type: 'password',
        secret: true,
        help: 'Se rellena con OAuth o puedes pegar un token de System User que no caduque.',
      },
      { key: 'META_TOKEN_EXPIRES_AT', label: 'Caducidad OAuth Meta', type: 'text', secret: false, hidden: true },
      {
        key: 'META_APP_SECRET',
        advanced: true,
        label: 'App Secret',
        type: 'password',
        secret: true,
        help: 'Para firmar las llamadas (appsecret_proof).',
      },
      {
        key: 'META_AD_ACCOUNT_ID',
        label: 'Cuenta(s) publicitaria(s)',
        type: 'text',
        secret: false,
        placeholder: 'Vacío = todas las accesibles',
        help: 'Déjalo VACÍO para sincronizar TODAS las cuentas a las que el token tiene acceso. O lista cuentas concretas separadas por comas (con o sin prefijo act_).',
      },
      {
        key: 'META_API_VERSION',
        advanced: true,
        label: 'Versión de la API',
        type: 'text',
        secret: false,
        placeholder: 'v25.0 (recomendada)',
        help: 'Déjalo vacío salvo que sepas lo que haces. Meta retira versiones por calendario: todas las anteriores a v24.0 están deprecadas desde junio de 2026.',
      },
      {
        key: 'META_APP_ID',
        advanced: true,
        label: 'ID de la app de Meta',
        type: 'text',
        secret: false,
        help: 'Opcional. Con él y el App Secret, la comprobación pregunta a Meta cuándo caduca el token y qué permisos tiene realmente.',
      },
      {
        key: 'META_PIXEL_ID',
        label: 'ID del Pixel de Meta',
        type: 'text',
        secret: false,
        placeholder: '15-16 dígitos',
        help: 'En business.facebook.com › Administrador de eventos › tu Pixel › Configuración: el «ID del conjunto de datos». Necesario para enviar conversiones a Meta (Conversions API).',
      },
      {
        key: 'META_CAPI_ENABLED',
        label: 'Enviar conversiones a Meta (Conversions API)',
        type: 'boolean',
        secret: false,
        help: 'Apagado por defecto. Antes de activarlo, prueba con un código de prueba del Administrador de eventos (pestaña «Probar eventos»). El token necesita el permiso ads_management o un System User con el Pixel asignado; con solo ads_read Meta rechazará los envíos.',
      },
      {
        key: 'META_AD_ACCOUNTS_ALL',
        advanced: true,
        label: 'Sincronizar todas las cuentas accesibles',
        type: 'boolean',
        secret: false,
        help: 'Actívalo para descubrir automáticamente todas las cuentas publicitarias del token.',
      },
    ],
  },
  {
    id: 'instagram',
    title: 'Instagram',
    description: 'Analítica orgánica, transcripción de reels y guiones.',
    category: 'marketing',
    test: true,
    required: ['IG_USER_ID'],
    pasos: [
      {
        titulo: 'La cuenta debe ser profesional y estar enlazada a una página',
        detalle:
          'Instagram solo deja leer métricas de cuentas de empresa o creador vinculadas a una página de Facebook. Si es personal, ningún token funcionará: conviértela primero desde los ajustes de Instagram.',
      },
      {
        titulo: 'Consigue el IG User ID',
        detalle:
          'Es un número largo, distinto del arroba de tu perfil. Se obtiene desde el Explorador de la API Graph consultando la página enlazada y su campo instagram_business_account.',
      },
      {
        titulo: 'Usa un token con permisos de Instagram',
        detalle:
          'Pulsa «Conectar Instagram» para autorizar instagram_basic e instagram_manage_insights sin copiar tokens. También puedes pegar un token manual: se conserva como alternativa para apps de Meta que todavía estén en revisión.',
      },
      {
        titulo: 'Para publicar desde la app, da también el permiso de publicar',
        detalle:
          'El token necesita además instagram_content_publish y el IG User ID tiene que estar relleno aquí abajo: la app publica solo en esa cuenta. Para probarlo, aprueba una pieza en Marketing › Contenido; si falta el permiso, lo dice antes de publicar nada.',
      },
    ],
    fields: [
      {
        key: 'INSTAGRAM_ACCESS_TOKEN',
        label: 'Access Token',
        type: 'password',
        secret: true,
        help: 'Si se deja vacío, usa el token de Meta.',
      },
      {
        key: 'INSTAGRAM_TOKEN_EXPIRES_AT',
        label: 'Caducidad OAuth Instagram',
        type: 'text',
        secret: false,
        hidden: true,
      },
      {
        key: 'IG_USER_ID',
        label: 'IG User ID (business)',
        type: 'text',
        secret: false,
        placeholder: '17841400000000000',
      },
      { key: 'IG_PAGE_ID', label: 'Page ID (Facebook vinculada)', type: 'text', secret: false, advanced: true },
      {
        key: 'IG_HANDLE',
        label: 'Handle de Instagram',
        type: 'text',
        secret: false,
        placeholder: '@tucuenta',
        advanced: true,
      },
      {
        key: 'IG_ENABLE_DM_SYNC',
        label: 'Sincronizar DMs (1 = sí)',
        type: 'text',
        secret: false,
        placeholder: '0',
        advanced: true,
      },
    ],
  },
  {
    id: 'tiktok',
    title: 'TikTok',
    description:
      'Tu cuenta de TikTok. De momento solo sirve para que la app sepa cuál es la tuya; todavía no trae métricas.',
    category: 'marketing',
    fields: [
      {
        key: 'TIKTOK_HANDLE',
        label: 'Handle de TikTok',
        type: 'text',
        secret: false,
        placeholder: '@tucuenta',
        help: 'Sin @ al guardar no pasa nada: el sistema lo normaliza. Se usa para impedir que Apify scrapee esta cuenta y, en el futuro, para la sync oficial.',
      },
      {
        key: 'TIKTOK_PIXEL_CODE',
        label: 'Código del Pixel de TikTok',
        type: 'text',
        secret: false,
        placeholder: 'p. ej. C1ABCDEFGH12',
        help: 'TikTok Ads Manager › Activos › Eventos › Web Events › tu Pixel › «Pixel code». Es el destino de las conversiones que la app envía a TikTok.',
      },
      {
        key: 'TIKTOK_EVENTS_TOKEN',
        label: 'Token de la Events API',
        type: 'password',
        secret: true,
        help: 'En la configuración de ese mismo Pixel › «Generate access token» (Events API). Se muestra una sola vez: cópialo aquí al generarlo.',
      },
      {
        key: 'TIKTOK_EVENTS_ENABLED',
        label: 'Enviar conversiones a TikTok',
        type: 'boolean',
        secret: false,
        help: 'Apagado por defecto. No sale nada hasta que también esté encendido el interruptor general de «Conversiones desde la app». Antes de activarlo, prueba con el código de «Test Events» de TikTok.',
      },
    ],
  },
  {
    id: 'apify',
    title: 'Apify (investigación externa)',
    description:
      'Perfiles y reels públicos de otras cuentas, para investigar competencia y colaboraciones. NO toca tu cuenta de Instagram: esa se gestiona solo con la API oficial de Meta. Para búsqueda de colaboraciones puedes conectar varias cuentas de Apify por subcuenta en Marketing → Colaboraciones → Buscar colaboraciones → Cuentas de Apify; el token de aquí queda como reserva si no hay cuentas allí.',
    category: 'marketing',
    test: true,
    required: ['APIFY_API_TOKEN'],
    webhookPath: '/api/webhooks/apify',
    pasos: [
      {
        titulo: 'Crea el API Token en Apify',
        detalle:
          'En console.apify.com, Settings → Integrations → API tokens. Copia el token personal. Ten en cuenta el consumo: cada investigación gasta créditos de tu cuenta de Apify. Si varias personas del equipo tienen cuenta propia (gratis o de pago), conéctalas en Buscar colaboraciones → Cuentas de Apify para repartir las búsquedas.',
      },
      {
        titulo: 'Los IDs de actor ya vienen puestos',
        detalle:
          'Los campos de actor traen valores por defecto que funcionan. Solo cámbialos si quieres usar otro actor: su ID está en la URL dentro de Apify, con el formato usuario~nombre-del-actor.',
      },
      {
        titulo: 'Ajusta los límites antes de lanzar nada grande',
        detalle:
          'Resultados por investigación y máximo de perfiles controlan cuánto se gasta en cada ejecución. Empieza con valores bajos y súbelos al ver el coste real en Apify.',
      },
    ],
    fields: [
      {
        key: 'APIFY_API_TOKEN',
        label: 'API Token',
        type: 'password',
        secret: true,
        help: 'Se genera en console.apify.com → Settings → API & Integraciones. Se guarda cifrado y nunca se vuelve a mostrar completo.',
      },
      {
        key: 'APIFY_INSTAGRAM_REELS_ACTOR_ID',
        label: 'Actor: Reels de Instagram',
        type: 'text',
        secret: false,
        placeholder: 'apify/instagram-reel-scraper',
        advanced: true,
        help: 'Identificador del Actor (nombre o ID). Cambiarlo aquí no toca código: la capa de adaptadores se adapta al esquema del Actor configurado.',
      },
      {
        key: 'APIFY_INSTAGRAM_PROFILE_ACTOR_ID',
        label: 'Actor: Perfiles de Instagram',
        type: 'text',
        secret: false,
        placeholder: 'apify/instagram-scraper',
        advanced: true,
      },
      {
        key: 'APIFY_TIKTOK_ACTOR_ID',
        label: 'Actor: TikTok',
        type: 'text',
        secret: false,
        placeholder: 'clockworks/tiktok-scraper',
        advanced: true,
      },
      {
        key: 'APIFY_YOUTUBE_ACTOR_ID',
        label: 'Actor: YouTube',
        type: 'text',
        secret: false,
        placeholder: 'streamers/youtube-scraper',
        advanced: true,
      },
      {
        key: 'APIFY_COLAB_YOUTUBE_ACTOR_ID',
        label: 'Actor: búsqueda de colaboradores en YouTube',
        type: 'text',
        secret: false,
        placeholder: 'influencer-data/influencer-search',
        advanced: true,
        help: 'Buscador de colaboraciones: creadoras y canales de YouTube. Por defecto usa el actor de búsqueda de influencers por palabras clave y país.',
      },
      {
        key: 'APIFY_COLAB_INSTAGRAM_ACTOR_ID',
        label: 'Actor: búsqueda de colaboradores en Instagram',
        type: 'text',
        secret: false,
        placeholder: 'influencer-data/influencer-search',
        advanced: true,
      },
      {
        key: 'APIFY_COLAB_TIKTOK_ACTOR_ID',
        label: 'Actor: búsqueda de colaboradores en TikTok',
        type: 'text',
        secret: false,
        placeholder: 'influencer-data/influencer-search',
        advanced: true,
      },
      {
        key: 'APIFY_COLAB_LINKEDIN_ACTOR_ID',
        label: 'Actor: búsqueda en LinkedIn (personas)',
        type: 'text',
        secret: false,
        placeholder: 'bebity/linkedin-premium-actor',
        advanced: true,
      },
      {
        key: 'APIFY_COLAB_GOOGLE_MAPS_ACTOR_ID',
        label: 'Actor: búsqueda en Google Maps',
        type: 'text',
        secret: false,
        placeholder: 'compass/crawler-google-places',
        advanced: true,
      },
      {
        key: 'APIFY_COLAB_PODCAST_ACTOR_ID',
        label: 'Actor: búsqueda de podcasts',
        type: 'text',
        secret: false,
        placeholder: 'apify/google-search-scraper',
        advanced: true,
      },
      {
        key: 'APIFY_COLAB_EMPLEO_ACTOR_ID',
        label: 'Actor: búsqueda de empleo',
        type: 'text',
        secret: false,
        placeholder: 'automatic/linkedin-jobs-scraper',
        advanced: true,
      },
      {
        key: 'APIFY_COLAB_WEB_ACTOR_ID',
        label: 'Actor: búsqueda web / directorios',
        type: 'text',
        secret: false,
        placeholder: 'apify/google-search-scraper',
        advanced: true,
      },
      {
        key: 'APIFY_RESULTS_LIMIT',
        label: 'Resultados por investigación',
        type: 'text',
        secret: false,
        placeholder: '30',
        advanced: true,
      },
      {
        key: 'APIFY_MAX_PROFILES_PER_RUN',
        label: 'Máximo de perfiles por ejecución',
        type: 'text',
        secret: false,
        placeholder: '10',
        advanced: true,
      },
      {
        key: 'APIFY_RADAR_AUTO_ENABLED',
        label: 'Radar diario automático',
        type: 'boolean',
        secret: false,
        advanced: true,
        help: 'Desactivado por defecto. Al activarlo, Apify ejecutará como máximo una investigación diaria para esta subcuenta y consumirá créditos del proveedor.',
      },
      {
        key: 'APIFY_RADAR_USERNAMES',
        label: 'Perfiles de referencia para el Radar',
        type: 'textarea',
        secret: false,
        placeholder: 'competidor_1\ncompetidor_2',
        advanced: true,
        help: 'Un usuario de Instagram por línea o separados por comas. Las cuentas propias se excluyen y nunca se investigan mediante scraping.',
      },
    ],
  },
  {
    id: 'calendly',
    title: 'Calendly',
    description: 'Agendas automáticas y cancelación desde la app.',
    category: 'ventas',
    test: true,
    required: ['CALENDLY_API_TOKEN', 'CALENDLY_WEBHOOK_SECRET'],
    webhookPath: '/api/{tenant}/evergreen/webhooks/calendly',
    pasos: [
      {
        titulo: 'Crea el token personal en Calendly',
        detalle:
          'En Calendly, Integraciones → API y webhooks → Personal Access Tokens → Generate. Se enseña una sola vez: cópialo antes de cerrar. Hace falta plan de pago para tener API.',
      },
      {
        titulo: 'Inventa la clave de firma y guárdala aquí',
        detalle:
          'No la da Calendly: la eliges tú, como una contraseña. Usa algo largo y aleatorio y guárdalo, junto con el token, en los campos de abajo.',
      },
      {
        titulo: 'Pulsa «Activar tiempo real»',
        detalle:
          'La app crea el webhook en tu Calendly y le pasa la clave del paso 2: no tienes que tocar nada allí. Después haz una reserva de prueba y comprueba que aparece en Agendas.',
      },
    ],
    fields: [
      { key: 'CALENDLY_API_TOKEN', label: 'API Token (PAT)', type: 'password', secret: true },
      { key: 'CALENDLY_WEBHOOK_SECRET', label: 'Webhook Signing Key', type: 'password', secret: true },
    ],
  },
  {
    id: 'trustpilot',
    title: 'Trustpilot (reseñas)',
    description:
      'Enlace de reseñas al que llevan tus formularios de feedback a quien valora con 4 o más estrellas (o con un NPS de 9-10).',
    category: 'marketing',
    pasos: [
      {
        titulo: 'Copia tu enlace de reseñas en Trustpilot',
        detalle:
          'En Trustpilot Business, entra en Reunir reseñas → Enlace de invitación (o abre tu página pública en trustpilot.com y copia el botón «Escribir una reseña»). Tiene la forma https://es.trustpilot.com/evaluate/tu-dominio.',
      },
      {
        titulo: 'Pégalo aquí y guarda',
        detalle:
          'Los formularios de feedback usan este enlace automáticamente en su final de 4 o más estrellas. Si lo dejas vacío, esos formularios solo dan las gracias, sin redirigir.',
      },
      {
        titulo: 'Compruébalo con un formulario de prueba',
        detalle:
          'Publica una plantilla de feedback, ábrela desde su enlace, responde con 5 estrellas y verifica que te lleva a tu página de reseñas.',
      },
    ],
    fields: [
      {
        key: 'TRUSTPILOT_REVIEW_URL',
        label: 'Enlace de reseñas de Trustpilot',
        type: 'text',
        secret: false,
        placeholder: 'https://es.trustpilot.com/evaluate/tu-dominio',
      },
    ],
  },
  {
    id: 'fathom',
    title: 'Fathom',
    description:
      'Importa reuniones, grabaciones, resúmenes y transcripciones en tiempo real; incluye el servidor MCP oficial.',
    category: 'ia',
    test: true,
    required: ['FATHOM_API_KEY'],
    webhookPath: '/api/{tenant}/evergreen/webhooks/fathom',
    pasos: [
      {
        titulo: 'Genera la API Key en Fathom',
        detalle:
          'En la configuración de tu cuenta de Fathom, apartado de API o integraciones, crea una clave nueva con acceso a las grabaciones y transcripciones de las reuniones del equipo.',
      },
      {
        titulo: 'Crea el webhook en Fathom → Settings → API Access → Add Webhook',
        detalle:
          'Pega la dirección de arriba como Destination URL, elige que dispare con tus reuniones nuevas (y las compartidas contigo, si quieres) y marca incluir summary, transcript y action items en el payload. Así cada reunión entra en cuanto Fathom la procesa, sin esperar al botón de histórico.',
      },
      {
        titulo: 'Guarda aquí el Webhook signing secret que te da Fathom',
        detalle:
          'Fathom lo genera al crear el webhook y empieza por whsec_. Sin él el webhook rechaza todo por seguridad: es lo que prueba que la entrega viene de Fathom y no ha sido alterada.',
      },
      {
        titulo: 'Comprueba que las reuniones llevan invitado con correo',
        detalle:
          'La app empareja cada grabación con su cita por el correo del invitado. Si se crean sin invitado identificado, la grabación entra pero queda en la cola de revisión en vez de asociarse sola.',
      },
    ],
    fields: [
      {
        key: 'FATHOM_API_KEY',
        label: 'API Key',
        type: 'password',
        secret: true,
        help: 'Se genera en Fathom → Settings → API Access. Solo accede a reuniones visibles para ese usuario/equipo.',
      },
      {
        key: 'FATHOM_WEBHOOK_SECRET',
        label: 'Webhook signing secret',
        type: 'password',
        secret: true,
        help: 'El que Fathom muestra al crear el webhook (empieza por whsec_). Verifica la firma de cada entrega; si lo dejas vacío, el webhook queda desactivado.',
      },
      {
        key: 'FATHOM_MCP_URL',
        advanced: true,
        label: 'Servidor MCP oficial',
        type: 'text',
        secret: false,
        placeholder: 'https://api.fathom.ai/mcp',
        help: 'URL oficial para conectar Fathom con clientes MCP compatibles.',
      },
    ],
  },
  {
    id: 'email',
    title: 'Email (Resend)',
    description: 'Envío de invitaciones, recuperación y contratos.',
    category: 'comunicacion',
    test: true,
    required: ['RESEND_API_KEY', 'RESEND_FROM'],
    pasos: [
      {
        titulo: 'Verifica tu dominio en Resend',
        detalle:
          'En resend.com/domains → Add Domain. Te dará tres registros DNS (un MX y dos TXT) que hay que añadir donde tengas el dominio. Sin dominio verificado, Resend SOLO entrega a la dirección con la que te registraste: los demás no salen, ni a spam.',
      },
      {
        titulo: 'Crea la API Key',
        detalle: 'En resend.com/api-keys → Create. Con permiso de envío basta. Se enseña una sola vez.',
      },
      {
        titulo: 'Escribe el remitente con el formato completo',
        detalle:
          'Nombre y dirección juntos, así: Mi Empresa <hola@midominio.com>. El dominio tiene que ser el que verificaste en el paso 1; con otro, Resend rechaza el envío.',
      },
    ],
    fields: [
      { key: 'RESEND_API_KEY', label: 'API Key', type: 'password', secret: true, placeholder: 're_…' },
      {
        key: 'RESEND_FROM',
        label: 'Remitente',
        type: 'text',
        secret: false,
        placeholder: 'Tu Empresa <app@tudominio.com>',
      },
    ],
  },
  {
    id: 'stripe',
    title: 'Stripe',
    description: 'Verifica cobros con Stripe y coteja los pagos del proveedor con los registrados en la app.',
    category: 'pagos',
    test: true,
    required: ['STRIPE_SECRET_KEY'],
    webhookPath: '/api/{tenant}/evergreen/webhooks/stripe',
    pasos: [
      {
        titulo: 'Copia la clave secreta desde Stripe',
        detalle:
          'En dashboard.stripe.com, Desarrolladores → Claves de API. Usa la clave SECRETA (empieza por sk_live_ en producción, sk_test_ en pruebas). La publicable no sirve: no puede leer cobros.',
      },
      {
        titulo: 'Crea el webhook con la dirección de arriba',
        detalle:
          'Desarrolladores → Webhooks → Añadir endpoint. Pega la dirección que aparece aquí arriba y suscríbete al menos a payment_intent.succeeded, charge.refunded e invoice.payment_failed: cobro, devolución e impago.',
      },
      {
        titulo: 'Copia el signing secret que te da Stripe',
        detalle:
          'Al crear el endpoint, Stripe muestra un valor que empieza por whsec_. Este sí lo da Stripe, a diferencia de otros webhooks donde la clave la eliges tú, y sirve para comprobar que el aviso viene de ellos.',
      },
    ],
    fields: [
      {
        key: 'STRIPE_SECRET_KEY',
        label: 'Secret Key',
        type: 'password',
        secret: true,
        placeholder: 'sk_live_…',
        help: 'Clave secreta restringida o estándar con permiso de lectura de PaymentIntents.',
      },
      {
        // El webhook es la mitad CONTINUA de la ingesta: sin esto, un cobro no existe en la app hasta
        // que alguien pulsa el importador. No es `required` porque la Secret Key sola ya permite el
        // backfill histórico y la conciliación; sin el secreto lo que se pierde es el tiempo real.
        key: 'STRIPE_WEBHOOK_SECRET',
        label: 'Signing secret del webhook',
        type: 'password',
        secret: true,
        placeholder: 'whsec_…',
        help: 'De Stripe → Developers → Webhooks, en el endpoint que apunta a /api/{subcuenta}/evergreen/webhooks/stripe. Sin él los eventos entrantes se rechazan: no se puede verificar quién los envía.',
      },
      {
        key: 'STRIPE_ACCOUNT_ID',
        advanced: true,
        label: 'Connected Account ID (opcional)',
        type: 'text',
        secret: false,
        placeholder: 'acct_…',
        help: 'Solo para Stripe Connect. Déjalo vacío si los pagos están en la cuenta principal.',
      },
    ],
  },
  {
    id: 'ghl',
    title: 'GoHighLevel',
    description: 'CRM: contactos, citas (sustituye Calendly), pipeline y conversaciones.',
    category: 'ventas',
    test: true,
    required: ['GHL_API_TOKEN', 'GHL_LOCATION_ID', 'GHL_CALENDARIOS', 'GHL_WEBHOOK_SECRET'],
    webhookPath: '/api/{tenant}/evergreen/webhooks/ghl',
    pasos: [
      {
        titulo: 'Copia el Location ID desde la URL de GHL',
        detalle:
          'Entra en tu subcuenta de GoHighLevel y mira la barra de direcciones del navegador. ' +
          'Verás algo como .../location/SZwf.../ — ese trozo entre barras es el Location ID. ' +
          'Cópialo y pégalo abajo.',
      },
      {
        titulo: 'Crea el token en GHL: Ajustes → Integraciones privadas',
        detalle:
          'En GHL, Settings (Ajustes) → Private Integrations → New. Dale un nombre (por ejemplo ' +
          '"GrowthOps") y marca los permisos de contactos, calendarios (con ESCRITURA de eventos: sin ella, cambiar el closer de una ' +
          'cita desde la agenda no se refleja en GHL) y oportunidades; si quieres bandeja de ' +
          'conversaciones o publicar en redes, añade también conversaciones/mensajes y Social Planner. ' +
          'Al "Probar conexión" la app te dice qué permisos faltan. Al crearla ' +
          'te enseña el token UNA sola vez y empieza por "pit-": cópialo antes de cerrar y pégalo abajo.',
      },
      {
        titulo: 'Inventa una contraseña para el webhook y guárdala aquí',
        detalle:
          'No la da GHL: la eliges tú. Sirve para que nadie que conozca la dirección del webhook ' +
          'pueda meter citas falsas. Usa algo largo y aleatorio (30 caracteres o más, letras y ' +
          'números). Escríbela en el campo de abajo, guarda, y tenla a mano para el paso siguiente.',
      },
      {
        titulo: 'Pega la dirección del webhook en GHL',
        detalle:
          'Copia la dirección que aparece aquí arriba y pégala en GHL, en la automatización que ' +
          'avisa de las citas (Workflows → acción "Webhook", o Settings → Webhooks según tu plan). ' +
          'Método POST. Añade una cabecera llamada x-ghl-secret y, como valor, EXACTAMENTE la misma ' +
          'contraseña del paso 3: se compara carácter a carácter y un espacio de más la invalida.',
      },
      {
        titulo: 'Elige qué eventos envía GHL',
        detalle:
          'Marca al menos: cita creada, cita actualizada (asistió, no asistió, cancelada) y alta de ' +
          'lead. Cada uno de esos avisos es lo que mantiene el CRM al día sin que nadie copie nada ' +
          'a mano.',
      },
      {
        titulo: 'Escribe los calendarios de esta subcuenta',
        detalle:
          'Una cuenta de GHL puede tener calendarios de varios negocios. Guarda el token y el Location ID, pulsa ' +
          '"Probar conexión" y verás los calendarios que hay. Copia el nombre exacto de los de ESTA subcuenta en el ' +
          'campo Calendarios, separados por comas, y guarda. Solo entran sus citas; sin ninguno no entra ninguna.',
      },
      {
        titulo: 'Comprueba que funciona',
        detalle:
          'Crea o mueve una cita de prueba en GHL y mira si aparece en Agendas. Si no aparece, revisa ' +
          'que su calendario esté en la lista del paso 6 y que la contraseña del paso 3 sea idéntica en los dos sitios.',
      },
    ],
    fields: [
      {
        key: 'GHL_API_TOKEN',
        label: 'Private Integration Token',
        type: 'password',
        secret: true,
        placeholder: 'pit-…',
        help: 'Paso 2. GHL solo lo enseña al crearlo: si lo perdiste, crea otra integración privada.',
      },
      {
        key: 'GHL_LOCATION_ID',
        label: 'Location ID',
        type: 'text',
        secret: false,
        placeholder: 've9EPM428h8vShlRW1KT',
        help: 'Paso 1. Está en la URL de GHL, entre /location/ y la barra siguiente.',
      },
      {
        key: 'GHL_CALENDARIOS',
        label: 'Calendarios de esta subcuenta',
        type: 'text',
        secret: false,
        placeholder: 'Llamada de venta, Llamada de seguimiento',
        help: 'Paso 6. Nombre exacto o ID de los calendarios de ESTA subcuenta, separados por comas. Solo se importan sus citas; sin ninguno no entra ninguna. Guarda y pulsa «Probar conexión»: te dice los que hay y cuáles se importan.',
      },
      {
        key: 'GHL_DM_CUENTAS',
        label: 'Cuentas de Instagram y TikTok (para importar DM)',
        type: 'text',
        secret: false,
        placeholder: 'mi_cuenta, Mi Cuenta en TikTok',
        help: 'Nombre o ID de las cuentas de ESTA subcuenta, separadas por comas. Sin ellas no se importa ningún DM; pulsa «Importar DM de GHL» y te dirá las que ve.',
      },
      {
        key: 'GHL_WEBHOOK_SECRET',
        label: 'Webhook Secret (entrante)',
        type: 'password',
        secret: true,
        help: 'Paso 3. La eliges tú, no la da GHL. Debe ser idéntica aquí y en la cabecera x-ghl-secret de GHL.',
      },
      {
        key: 'GHL_ONBOARDING_WEBHOOK_URL',
        advanced: true,
        label: 'Webhook de altas/bajas de clientes',
        type: 'text',
        secret: false,
        placeholder: 'https://…',
        help: 'Automatización de tu plataforma de formación (GoHighLevel, Hotmart, HubSpot, Skool, Whop, Make/Zapier o una propia) que concede o revoca el acceso. Recibe el evento contract.signed al firmar y course_access.grant/revoke al darlo o quitarlo.',
      },
      {
        key: 'GHL_ONBOARDING_WEBHOOK_SECRET',
        advanced: true,
        label: 'Secreto del webhook de altas/bajas (cabecera x-onboarding-secret)',
        type: 'password',
        secret: true,
      },
      {
        key: 'ONBOARDING_INBOUND_SECRET',
        label: 'Secreto de onboarding entrante',
        type: 'password',
        secret: true,
        advanced: true,
      },
      {
        key: 'ONBOARDING_LANDING_URL',
        advanced: true,
        label: 'URL de onboarding',
        type: 'text',
        secret: false,
        placeholder: 'https://…',
      },
    ],
  },
  {
    id: 'ai',
    title: 'Inteligencia artificial',
    description:
      'Motores de la plataforma: generación de contenido, carruseles e imágenes, análisis de llamadas, guiones, tareas y transcripción. DeepSeek es uno más — cuando su clave está puesta, atiende el texto; si no, lo hace Anthropic. Los carruseles y las imágenes funcionan también con Gemini u OpenAI.',
    category: 'ia',
    test: true,
    // El texto funciona con DeepSeek O Anthropic. Groq aporta transcripción, pero no puede hacer que
    // un agente de texto correctamente configurado aparezca como desconectado.
    requiredAny: ['DEEPSEEK_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'OPENAI_API_KEY'],
    pasos: [
      {
        titulo: 'Necesitas al menos un proveedor, no todos',
        detalle:
          'Cada clave es de un servicio distinto y basta con una para que el asistente funcione. DeepSeek suele ser el más barato; Anthropic, el más capaz en análisis largos. Puedes empezar con uno y añadir otro después.',
      },
      {
        titulo: 'Crea la clave en el panel del proveedor',
        detalle:
          'DeepSeek en platform.deepseek.com, Anthropic en console.anthropic.com, Groq en console.groq.com. En los tres es el mismo sitio: apartado de API Keys → crear. Se enseñan una sola vez.',
      },
      {
        titulo: 'Pon un límite de gasto antes de repartirlo al equipo',
        detalle:
          'Estas claves se cobran por uso. Casi todos los proveedores permiten fijar un tope mensual: hazlo antes de dejar el asistente en manos de más gente.',
      },
    ],
    fields: [
      {
        key: 'ANTHROPIC_API_KEY',
        label: 'Anthropic API Key',
        type: 'password',
        secret: true,
        placeholder: 'sk-ant-…',
        help: 'Opcional si usas DeepSeek. Motor alternativo para asistentes, contenido, tareas y análisis.',
      },
      {
        key: 'GEMINI_API_KEY',
        label: 'Gemini API Key (Google AI Studio)',
        type: 'password',
        secret: true,
        placeholder: 'AIza…',
        help: 'Opcional. Crea carruseles, flyers e historias sin necesitar Anthropic, y genera imágenes con «Nano Banana». Créala en aistudio.google.com → Get API key.',
      },
      {
        key: 'OPENAI_API_KEY',
        label: 'OpenAI API Key',
        type: 'password',
        secret: true,
        placeholder: 'sk-…',
        help: 'Opcional. Alternativa a Gemini/Anthropic para los carruseles y para generar imágenes (gpt-image). Créala en platform.openai.com → API keys.',
      },
      {
        key: 'OPENAI_BASE_URL',
        advanced: true,
        label: 'URL base compatible con OpenAI',
        type: 'text',
        secret: false,
        placeholder: 'https://api.groq.com/openai/v1',
        help: 'Opcional. Para usar un proveedor gratuito o alternativo con la clave de arriba (Groq: https://api.groq.com/openai/v1 · OpenRouter: https://openrouter.ai/api/v1) y poner el modelo en OPENAI_MODELO_TEXTO. Debe ser https. Con otra URL las imágenes se generan con Gemini, no con gpt-image.',
      },
      {
        key: 'CARRUSELES_IA_MOTOR',
        advanced: true,
        label: 'Motor de los carruseles',
        type: 'text',
        secret: false,
        placeholder: 'Automático',
        help: 'anthropic, gemini u openai. Vacío = el primero que tenga clave (en ese orden).',
      },
      {
        key: 'CARRUSELES_IMAGEN_MOTOR',
        advanced: true,
        label: 'Motor de imágenes',
        type: 'text',
        secret: false,
        placeholder: 'Automático',
        help: 'gemini u openai. Vacío = Gemini si tiene clave y, si no, OpenAI.',
      },
      {
        key: 'GEMINI_MODELO_TEXTO',
        advanced: true,
        label: 'Modelo de texto de Gemini',
        type: 'text',
        secret: false,
        placeholder: 'gemini-2.5-pro',
        help: 'Opcional. Google renombra sus modelos a menudo: escribe aquí el que prefieras.',
      },
      {
        key: 'GEMINI_MODELO_IMAGEN',
        advanced: true,
        label: 'Modelo de imagen de Gemini',
        type: 'text',
        secret: false,
        placeholder: 'gemini-2.5-flash-image',
        help: 'Opcional. «Nano Banana»; los modelos «pro» de imagen dan más calidad y cuestan más.',
      },
      {
        key: 'OPENAI_MODELO_TEXTO',
        advanced: true,
        label: 'Modelo de texto de OpenAI',
        type: 'text',
        secret: false,
        placeholder: 'gpt-4.1',
        help: 'Opcional.',
      },
      {
        key: 'OPENAI_MODELO_IMAGEN',
        advanced: true,
        label: 'Modelo de imagen de OpenAI',
        type: 'text',
        secret: false,
        placeholder: 'gpt-image-1',
        help: 'Opcional.',
      },
      {
        key: 'GROQ_API_KEY',
        label: 'Groq API Key',
        type: 'password',
        secret: true,
        placeholder: 'gsk_…',
        help: 'Opcional para el agente. Se usa para transcribir llamadas y reels.',
      },
      {
        // DeepSeek vive AQUÍ y no en su propia tarjeta: es un motor más de los que la plataforma
        // puede usar, no una integración aparte. Tenerlo separado obligaba a configurar la IA en dos
        // sitios y escondía que ambos hacen el mismo trabajo.
        key: 'DEEPSEEK_API_KEY',
        label: 'DeepSeek API Key',
        type: 'password',
        secret: true,
        placeholder: 'sk-…',
        help: 'Opcional. Si la pones, DeepSeek pasa a ser el motor de texto de esta subcuenta. Se guarda cifrada y solo se usa en el servidor.',
      },
      {
        key: 'DEEPSEEK_MODEL',
        advanced: true,
        label: 'Modelo de DeepSeek',
        type: 'text',
        secret: false,
        placeholder: 'Automático',
        help: 'Opcional. Pulsa "Buscar modelos" para elegir entre los que tu clave puede usar de verdad. Vacío = el primero disponible.',
      },
      {
        key: 'GOOGLE_API_KEY',
        advanced: true,
        label: 'Google API Key (Drive)',
        type: 'password',
        secret: true,
        help: 'Opcional; permite descargar grabaciones públicas de Google Drive por ID.',
      },
    ],
  },
  {
    id: 'youtube',
    title: 'YouTube',
    description: 'Conecta el canal y sus analíticas. La publicación se autoriza por separado.',
    category: 'marketing',
    required: [],
    pasos: [
      {
        titulo: 'Conecta el canal',
        detalle: 'Pulsa «Conectar canal y analíticas» y elige la cuenta de Google que administra el canal.',
      },
      {
        titulo: 'Autoriza la publicación solo si la necesitas',
        detalle:
          'Pulsa «Conectar» junto a «Publicación de Shorts» con la cuenta de Google que administra el canal. Consultar datos nunca concede escritura. Para probarlo, aprueba una pieza en Marketing › Contenido.',
      },
    ],
    fields: [
      {
        key: 'YOUTUBE_COPIAR_REELS',
        label: 'Copiar cada reel nuevo a YouTube Shorts',
        type: 'boolean',
        secret: false,
        help: 'Apagado de fábrica. Al activarlo, cada reel que publiques en Instagram desde ese momento sale también como Short público, sin pasar por la aprobación. Los anteriores no se copian. Necesita «Publicación de Shorts» conectada.',
      },
    ],
  },
  {
    id: 'sequra',
    title: 'SeQura',
    description: 'Consulta financiación, deuda y morosidad para cotejar las cuotas.',
    category: 'pagos',
    test: true,
    required: ['SEQURA_MCP_TOKEN'],
    fields: [
      {
        key: 'SEQURA_MCP_TOKEN',
        label: 'Token MCP',
        type: 'password',
        secret: true,
        help: 'Token de acceso a SeQura. Puede caducar y debe renovarse cuando la prueba devuelva 401.',
      },
    ],
  },
  {
    id: 'creatuagente',
    title: 'Creatuagente',
    description: 'Notifica citas y ventas al agente externo del funnel de Setting IA.',
    category: 'ventas',
    test: true,
    required: ['CREATUAGENTE_WEBHOOK_URL', 'CREATUAGENTE_WEBHOOK_SECRET'],
    fields: [
      { key: 'CREATUAGENTE_WEBHOOK_URL', label: 'Webhook URL', type: 'text', secret: false, placeholder: 'https://…' },
      { key: 'CREATUAGENTE_WEBHOOK_SECRET', label: 'Webhook Secret', type: 'password', secret: true },
    ],
  },
  {
    id: 'hotmart',
    title: 'Hotmart',
    description:
      'Compras y suscripciones de tus productos vendidos en Hotmart: cotejo por API y recepción en tiempo real por webhook.',
    category: 'pagos',
    test: true,
    required: ['HOTMART_CLIENT_ID', 'HOTMART_CLIENT_SECRET'],
    webhookPath: '/api/{tenant}/evergreen/webhooks/hotmart',
    pasos: [
      {
        titulo: 'Crea las credenciales de API en Hotmart',
        detalle:
          'En Hotmart abre Herramientas → Credenciales y crea una app: copia el Client ID y el Client Secret tal cual se enseñan. Son los que la app usa para cotejar las compras por API; el webhook no los necesita, pero sí el cotejo y la comprobación de conexión.',
      },
      {
        titulo: 'Registra el webhook y copia tu Hottok',
        detalle:
          'Da de alta el webhook de Hotmart apuntando a la dirección de arriba. Después abre Herramientas → Webhook → Autenticación, copia el Hottok único de tu cuenta y pégalo EXACTAMENTE en el campo de abajo. Hotmart lo envía en X-HOTMART-HOTTOK y la comparación es byte a byte.',
      },
      {
        titulo: 'Suscríbete a los eventos de compra',
        detalle:
          'Al registrar el webhook, marca al menos PURCHASE_APPROVED, PURCHASE_COMPLETE y PURCHASE_REFUNDED: compra aprobada, entrega completa y reembolso. Cada entrega entra en la app en el momento, con su contacto encajado por el email del comprador y su atribución registrada.',
      },
    ],
    fields: [
      {
        key: 'HOTMART_CLIENT_ID',
        label: 'Client ID',
        type: 'text',
        secret: false,
        help: 'Credencial de la API de Hotmart (Herramientas → Credenciales).',
      },
      { key: 'HOTMART_CLIENT_SECRET', label: 'Client Secret', type: 'password', secret: true },
      {
        key: 'HOTMART_BASIC_TOKEN',
        label: 'Token Basic',
        type: 'password',
        secret: true,
        advanced: true,
        help: 'Opcional. Hotmart muestra un "token Basic" junto al Client ID y el Secret. Si lo dejas vacío se calcula a partir de los otros dos, que es lo que hace Hotmart; ponlo solo si el suyo es distinto.',
      },
      {
        key: 'HOTMART_WEBHOOK_SECRET',
        advanced: true,
        label: 'Webhook Secret (Hottok)',
        type: 'password',
        secret: true,
        help: 'Hottok único de tu cuenta. Cópialo desde Herramientas → Webhook → Autenticación en Hotmart. Hotmart lo envía en X-HOTMART-HOTTOK y debe coincidir byte a byte.',
      },
    ],
  },
  {
    id: 'typeform',
    title: 'Typeform',
    description:
      'Formularios de cualificación de leads y de feedback de alumnos: cada respuesta llega en tiempo real, encaja por email y viaja a las agendas.',
    category: 'ventas',
    required: ['TYPEFORM_WEBHOOK_SECRET'],
    webhookPath: '/api/{tenant}/evergreen/webhooks/typeform',
    pasos: [
      {
        titulo: 'Crea el webhook en tu formulario',
        detalle:
          'En Typeform abre el formulario → Connect → Webhooks → Add a webhook. Pega la dirección de arriba como Destination URL y déjalo en «On». Repite en cada formulario que quieras conectar.',
      },
      {
        titulo: 'Pon el mismo secreto en Typeform y aquí',
        detalle:
          'Genera un secreto con el botón de «Eventos en tiempo real» (más abajo). En Typeform pulsa Edit junto al webhook → Add a Secret y pégalo. Pega ese MISMO valor en el campo «Secret del webhook» de abajo y guarda. La app lo usa para comprobar que cada respuesta viene de Typeform; sin él, o si no coincide, se rechazan todas.',
      },
      {
        titulo: 'Cualificación de leads (lo habitual)',
        detalle:
          'Pide siempre el email en el formulario (campo de tipo Email). Si pones los UTMs en la URL del formulario como campos ocultos (utm_source, utm_medium, utm_campaign…) la respuesta también queda atribuida. Quien rellena el formulario y luego agenda llega a la agenda con sus respuestas.',
      },
      {
        titulo: 'Traer las respuestas anteriores al webhook (opcional)',
        detalle:
          'El webhook solo trae lo que llega después de crearlo. Para recuperar las respuestas de antes: en Typeform abre tu cuenta → Account → Personal tokens → Generate a new token, con los permisos forms:read y responses:read; pégalo en «Token personal» de abajo y guarda. Si tu cuenta es del centro de datos europeo, escribe eu en «Región». Después pulsa «Sincronizar histórico» (aparece al estar conectado): encaja cada respuesta con su contacto por email o teléfono y la copia a sus citas. No crea leads nuevos.',
      },
      {
        titulo: 'Feedback de clientes',
        detalle:
          'Para un formulario de feedback añade el campo oculto purpose=feedback a su URL, o apunta su id en «Formularios de feedback» abajo. Estas respuestas no crean contactos nuevos: se guardan en la ficha del alumno (CSM) con su nota si el formulario trae una escala.',
      },
    ],
    fields: [
      {
        key: 'TYPEFORM_WEBHOOK_SECRET',
        label: 'Secret del webhook',
        type: 'password',
        secret: true,
        help: 'El mismo Secret que escribiste al crear el webhook en Typeform. Se usa para verificar la firma de cada respuesta.',
      },
      {
        key: 'TYPEFORM_API_TOKEN',
        label: 'Token personal (para el histórico)',
        type: 'password',
        secret: true,
        help: 'Opcional. Token personal de Typeform (Account → Personal tokens) con permisos forms:read y responses:read. Solo se usa para leer respuestas anteriores al webhook; el webhook no lo necesita.',
      },
      {
        key: 'TYPEFORM_REGION',
        label: 'Región de la cuenta (eu)',
        type: 'text',
        secret: false,
        advanced: true,
        placeholder: 'eu',
        help: 'Solo si tu cuenta de Typeform está en el centro de datos europeo: escribe eu. En blanco = cuenta estándar.',
      },
      {
        key: 'TYPEFORM_FEEDBACK_FORMS',
        label: 'Formularios de feedback (ids)',
        type: 'text',
        secret: false,
        advanced: true,
        placeholder: 'abc123, xyz789',
        help: 'Opcional. Ids de los formularios (los ves en su URL) que son de feedback de alumnos y no de captación, separados por comas. También puedes usar el campo oculto purpose=feedback.',
      },
    ],
  },
  {
    id: 'lanzamiento',
    title: 'Lanzamientos (GHL)',
    description:
      'Calendario de lanzamientos y apuntados: GHL avisa de cada alta, de la encuesta previa y de quién confirma asistencia.',
    category: 'marketing',
    required: ['LANZAMIENTO_WEBHOOK_SECRET'],
    webhookPath: '/api/{tenant}/evergreen/webhooks/lanzamiento',
    pasos: [
      {
        titulo: 'Programa y abre un lanzamiento',
        detalle:
          'En Lanzamientos pulsa «Programar fecha», elige el día del evento y después «Abrir». Vale también para el primer lanzamiento de la subcuenta. Solo los leads que lleguen con un lanzamiento abierto se apuntan a él.',
      },
      {
        titulo: 'Crea tres Custom Webhook en GHL',
        detalle:
          'En GHL → Automation → Workflows añade una acción «Custom Webhook» (POST) en cada flujo: el del registro usa la dirección de arriba; el de la encuesta, la misma con ?evento=encuesta al final; y el del botón «Sí, confirmo», con ?evento=confirmacion (?evento=desconfirmacion para retirar la asistencia). Las cuatro direcciones ya montadas, cada una con su botón de copiar, están en Lanzamientos → pestaña «Conexión con GHL».',
      },
      {
        titulo: 'Pon el secreto en los dos sitios',
        detalle:
          'Genera el secreto abajo con el botón y pégalo idéntico, sin espacios, como cabecera x-ghl-secret en cada Custom Webhook de GHL y en el campo de abajo.',
      },
      {
        titulo: 'Compruébalo',
        detalle:
          'Registra un contacto de prueba: en «Recepción de webhooks» el último evento cambia, y en Lanzamientos aparece apuntado al lanzamiento abierto y el asistente de activación marca el último paso como hecho.',
      },
    ],
    fields: [
      {
        key: 'LANZAMIENTO_WEBHOOK_SECRET',
        label: 'Secreto del webhook',
        type: 'password',
        secret: true,
        help: 'El mismo valor que pones en la cabecera x-ghl-secret de los Custom Webhook de GHL. Lo eliges tú.',
      },
    ],
  },
  {
    id: 'formularios_externos',
    title: 'Otros formularios',
    description:
      'Formularios de GoHighLevel, de tu web o de cualquier herramienta: cada envío entra como lead con sus respuestas y su origen.',
    category: 'ventas',
    required: ['FORMULARIOS_WEBHOOK_SECRET'],
    webhookPath: '/api/{tenant}/evergreen/webhooks/formularios',
    pasos: [
      {
        titulo: 'Envía cada respuesta a la dirección de arriba',
        detalle:
          'En GoHighLevel → Automation → Workflows: disparador «Form Submitted» y acción «Custom Webhook» (POST). En n8n, Make o tu web, una petición POST. Añade ?formulario=Nombre al final para distinguir un formulario de otro.',
      },
      {
        titulo: 'Manda el correo o el teléfono, y las respuestas',
        detalle:
          'JSON: {"email":"…","phone":"…","name":"…","respuestas":{"¿Cuánto ingresas al mes?":"Entre 1.000 € y 2.000 €"}}. En GoHighLevel, pon cada pregunta en «Custom Data».',
      },
      {
        titulo: 'Crea un campo oculto «gop_id»',
        detalle:
          'La app lo rellena sola en tu web y así sabe por qué anuncio entró la persona, aunque rellene el formulario otro día. Añade también utm_source, utm_medium y utm_campaign si tu herramienta los guarda.',
      },
      {
        titulo: 'Pon el secreto en los dos sitios',
        detalle:
          'Genera el secreto abajo con el botón y pégalo idéntico, sin espacios, como cabecera x-form-secret en la herramienta y en el campo de abajo.',
      },
      {
        titulo: 'Compruébalo',
        detalle:
          'Rellena el formulario con tu correo: «Último evento» cambia y el formulario aparece en Tracking y atribución → «Quién encaja».',
      },
    ],
    fields: [
      {
        key: 'FORMULARIOS_WEBHOOK_SECRET',
        label: 'Secreto del webhook',
        type: 'password',
        secret: true,
        help: 'El mismo valor que pones en la cabecera x-form-secret de la otra herramienta. Lo eliges tú.',
      },
    ],
  },
  {
    id: 'whop',
    title: 'Whop',
    description: 'Membresías y pagos de tu comunidad en Whop: cotejo por API y recepción en tiempo real por webhook.',
    category: 'pagos',
    test: true,
    required: ['WHOP_API_KEY'],
    webhookPath: '/api/{tenant}/evergreen/webhooks/whop',
    pasos: [
      {
        titulo: 'Genera la API Key de Whop',
        detalle:
          'En Whop abre Developer Settings y genera una API Key con acceso de lectura a membresías y pagos. Es la que la app usa para cotejar por API y para la comprobación de conexión; el webhook no la necesita, pero sí el cotejo.',
      },
      {
        titulo: 'Crea el webhook y copia el signing secret',
        detalle:
          'En el Developer tab del panel de Whop, Create webhook: pega la dirección de arriba como URL. Whop te enseñará UNA VEZ un signing secret que empieza por ws_: cópialo antes de cerrar y pégalo en el campo de abajo. Whop firma cada entrega con él (Standard Webhooks) y la comparación es byte a byte.',
      },
      {
        titulo: 'Suscríbete a los eventos de pago y membresía',
        detalle:
          'Al crear el webhook, marca al menos payment.succeeded, refund.created y membership.activated: pago exitoso, reembolso y membresía activada. Cada entrega entra en la app en el momento, con su contacto encajado por el email del comprador y su atribución registrada.',
      },
    ],
    fields: [
      {
        key: 'WHOP_API_KEY',
        label: 'API Key',
        type: 'password',
        secret: true,
        help: 'Clave de la API de Whop (Developer Settings) con acceso de lectura a membresías y pagos.',
      },
      {
        key: 'WHOP_WEBHOOK_SECRET',
        advanced: true,
        label: 'Webhook Secret',
        type: 'password',
        secret: true,
        placeholder: 'ws_…',
        help: 'Signing secret (empieza por ws_) que Whop te da UNA VEZ al crear el webhook. Firma cada entrega según la especificación Standard Webhooks y debe ser idéntico al de la columna Secret del webhook. Pégalo tal cual, sin quitar el prefijo ni codificarlo.',
      },
    ],
  },
  {
    id: 'skool',
    title: 'Skool',
    description: 'Cotejo de miembros y pagos de tu comunidad/curso en Skool.',
    category: 'pagos',
    // Skool no expone una API pública oficial y estable para verificar credenciales — a diferencia
    // de Hotmart/Whop, aquí no hay "Probar conexión" (sin test:true); se guarda igualmente para
    // poder usarse en webhooks/cotejo manual.
    required: ['SKOOL_API_KEY'],
    fields: [
      {
        key: 'SKOOL_API_KEY',
        label: 'API Key',
        type: 'password',
        secret: true,
        help: 'Clave de la API de Skool con acceso de lectura a miembros y pagos de la comunidad.',
      },
      {
        key: 'SKOOL_WEBHOOK_SECRET',
        advanced: true,
        label: 'Webhook Secret',
        type: 'password',
        secret: true,
        help: 'Firma que valida los webhooks entrantes de Skool (altas/bajas/pagos de miembros).',
      },
    ],
  },
  {
    id: 'tracking',
    title: 'Tracking y atribución',
    description:
      'Todo el tracking en una sola pantalla: el píxel de tus páginas, Meta, TikTok y Google Ads, las audiencias y la clave de servidor.',
    category: 'seguridad',
    pasos: [
      {
        titulo: 'Esta ficha solo guarda la clave de servidor (Ingest Key)',
        detalle:
          'Es OPCIONAL. Solo la necesita otra herramienta (n8n, Make, tu propio servidor) que vaya a ENVIAR eventos a la app. El píxel de tus páginas NO la usa: lleva su propia clave pública del sitio.',
      },
      {
        titulo: 'La clave la eliges tú',
        detalle:
          'No viene de ningún proveedor. En Integraciones → Tracking y atribución → «Otra herramienta» hay un botón que genera una larga y aleatoria. Pégala aquí y en la herramienta que envía los eventos, idéntica en los dos sitios.',
      },
      {
        titulo: 'Para el píxel, las plataformas y las audiencias',
        detalle:
          'Todo eso se ve y se configura en la pantalla completa de Tracking y atribución (botón «Abrir pantalla completa» de la tarjeta), no aquí.',
      },
    ],
    fields: [
      {
        key: 'TRACKING_INGEST_KEY',
        label: 'Clave de servidor (Ingest Key) — opcional',
        type: 'password',
        secret: true,
        help: 'Contraseña que protege la entrada de eventos que envía OTRA herramienta a la app. El píxel de la web no la usa. Déjala vacía si ninguna herramienta externa envía eventos.',
      },
    ],
  },
  {
    id: 'audiencias',
    title: 'Audiencias personalizadas (Meta y Google Ads)',
    description:
      'La app mantiene listas de contactos en tus audiencias de Meta y Google Ads (compradoras, asistieron sin comprar, leads sin agenda, no-show). Se configura en Tracking y atribución.',
    category: 'marketing',
    surface: 'tracking',
    pasos: [
      {
        titulo: 'Crea la audiencia vacía en la plataforma',
        detalle:
          'La app NUNCA crea ni toca una audiencia por su cuenta: solo escribe en las que le indiques con su ID. En Meta: Administrador de anuncios › Audiencias › Crear › Audiencia personalizada › Lista de clientes. En Google Ads: Herramientas › Administrador de públicos › Segmentos › Lista de clientes.',
      },
      {
        titulo: 'Pega su ID en cada segmento',
        detalle:
          'El ID de Meta son 8-20 cifras (aparece bajo el nombre de la audiencia). El de Google Ads es el ID de la lista de usuarios. Se guardan en la pantalla de Tracking y atribución.',
      },
      {
        titulo: 'Enciende y prueba',
        detalle:
          'Con el interruptor general apagado no se sube nada. Al encenderlo, «Sincronizar ahora» sube las altas y retira las bajas; la política de consentimiento es la misma que la de las conversiones.',
      },
    ],
    fields: [
      {
        key: 'AUDIENCIAS_ACTIVAS',
        label: 'La app mantiene las audiencias (interruptor general)',
        type: 'boolean',
        secret: false,
        help: 'Apagado por defecto. Mientras esté apagado no se sube ni se retira nadie de ninguna audiencia.',
      },
      {
        key: 'AUDIENCIAS_DESTINOS',
        label: 'IDs de las audiencias por segmento',
        type: 'textarea',
        secret: false,
        advanced: true,
        placeholder: '{"compradoras":{"meta":"123456789012","google_ads":"987654321"}}',
        help: 'Lista JSON {segmento: {meta, google_ads}}. Lo edita la pantalla de Tracking y atribución; solo escribe a mano si sabes lo que haces.',
      },
    ],
  },
  {
    id: 'bunny',
    title: 'Bunny Stream (vídeos de VSL)',
    description:
      'Aloja y sirve los vídeos de tus VSL: se suben desde la app y se reproducen rápido en cualquier conexión.',
    category: 'marketing',
    test: true,
    required: ['BUNNY_STREAM_LIBRARY_ID', 'BUNNY_STREAM_API_KEY', 'BUNNY_STREAM_CDN_HOSTNAME'],
    pasos: [
      {
        titulo: 'Crea una cuenta en bunny.net y entra en Stream',
        detalle:
          'Regístrate en bunny.net (tiene prueba gratuita). En el menú de la izquierda del panel entra en "Stream". ' +
          'Stream es el servicio de vídeo; no lo confundas con "Storage" ni con "CDN", que son otros productos.',
      },
      {
        titulo: 'Crea una biblioteca de vídeo (Video Library)',
        detalle:
          'Pulsa "Add Video Library", ponle un nombre (por ejemplo "VSL") y elige las regiones de almacenamiento más ' +
          'cercanas a tu público (Europa si vendes en España). Una biblioteca es la carpeta donde vivirán tus vídeos.',
      },
      {
        titulo: 'Copia el ID de la biblioteca',
        detalle:
          'Abre la biblioteca y entra en la pestaña "API". Verás "Video Library ID": es un número (por ejemplo 123456). ' +
          'Pégalo en el campo "ID de la biblioteca" de abajo.',
      },
      {
        titulo: 'Copia la API key de la biblioteca',
        detalle:
          'En esa misma pestaña "API" está "API Key". Tiene que ser la de la BIBLIOTECA, no la de tu cuenta de Bunny ' +
          '(la de la cuenta está en Account Settings y no sirve aquí). Pégala en "API key". Se guarda cifrada.',
      },
      {
        titulo: 'Copia el hostname de la CDN',
        detalle:
          'También en la pestaña "API" aparece "CDN Hostname", con una forma parecida a vz-abc123-456.b-cdn.net. Pégalo ' +
          'tal cual en "Hostname de la CDN"; da igual si copias también el https:// delante, la app lo limpia.',
      },
      {
        titulo: 'Activa «MP4 Fallback» si vas a publicar en redes desde la app',
        detalle:
          'En la biblioteca entra en "Encoding" y activa "MP4 Fallback". Instagram y YouTube piden el vídeo como archivo ' +
          'MP4. Solo vale para lo que subas a partir de entonces: un vídeo anterior hay que volver a subirlo.',
      },
      {
        titulo: 'Guarda, pulsa "Probar" y sube tu primer vídeo',
        detalle:
          'Si la prueba sale en verde, ve a Marketing › VSL, crea un vídeo y pulsa "Subir archivo". El vídeo va directo ' +
          'a Bunny. Después Bunny lo procesa: según el tamaño tarda de uno a varios minutos en poder reproducirse, y ' +
          'mientras tanto el reproductor puede mostrar un error. Es normal, no hace falta volver a subirlo.',
      },
    ],
    fields: [
      {
        key: 'BUNNY_STREAM_LIBRARY_ID',
        label: 'ID de la biblioteca',
        type: 'text',
        secret: false,
        help: 'Stream › tu biblioteca › API › Video Library ID. Es un número.',
      },
      {
        key: 'BUNNY_STREAM_API_KEY',
        label: 'API key',
        type: 'password',
        secret: true,
        help: 'La de la biblioteca (Stream › tu biblioteca › API), no la de la cuenta. Se guarda cifrada.',
      },
      {
        key: 'BUNNY_STREAM_CDN_HOSTNAME',
        label: 'Hostname de la CDN',
        type: 'text',
        secret: false,
        help: 'Stream › tu biblioteca › API › CDN Hostname. Parecido a vz-abc123-456.b-cdn.net.',
      },
    ],
  },
  {
    id: 'conversiones',
    title: 'Conversiones desde la app (Meta, TikTok, Google Ads)',
    description:
      'Avisa a las plataformas de anuncios de quién agendó, asistió o compró, con los datos personales cifrados. Todo viene apagado.',
    category: 'marketing',
    pasos: [
      {
        titulo: 'Antes de encender nada: un solo emisor',
        detalle:
          'Si otra herramienta (por ejemplo GoHighLevel) ya envía Lead, Schedule o Purchase a esas plataformas, desactiva ese envío ANTES de encender el interruptor de aquí. Dos emisores a la vez duplican las conversiones y las campañas optimizan sobre números inflados.',
      },
      {
        titulo: 'Decide el consentimiento',
        detalle:
          '«asumir» envía desde el servidor sin depender del aviso de cookies. «exigir» (por defecto) solo envía si consta el permiso, y hoy la app no lo guarda, así que no saldría nada. Es una decisión legal de la empresa (RGPD), no técnica.',
      },
      {
        titulo: 'Prueba cada plataforma',
        detalle:
          'En cada plataforma configurada hay un envío de prueba (con el código TEST de Meta o TikTok; en Google Ads solo valida, no crea nada). Comprueba que aparece en su herramienta de eventos de prueba antes de encender el interruptor general.',
      },
    ],
    fields: [
      {
        key: 'CONVERSIONES_ACTIVAS',
        label: 'La app envía conversiones (interruptor general)',
        type: 'boolean',
        secret: false,
        help: 'Apagado por defecto. Mientras esté apagado no sale ningún evento, aunque cada plataforma tenga sus claves e interruptor.',
      },
      {
        key: 'CONVERSIONES_DESTINOS_EXTRA',
        label: 'Píxeles o cuentas adicionales',
        type: 'textarea',
        secret: true,
        advanced: true,
        placeholder: '[{"plataforma":"meta","pixelId":"…","token":"…"}]',
        help: 'Opcional: más de un píxel o cuenta por plataforma. Una lista JSON con entradas {"plataforma":"meta","pixelId","token"}, {"plataforma":"tiktok","pixelCode","token"} o {"plataforma":"google_ads","customerId","loginCustomerId","acciones":{"venta":"id"}}. Google Ads reutiliza las credenciales de su ficha. Cada evento sale a todos con el mismo event_id. Lleva tokens: se guarda cifrado.',
      },
      {
        key: 'CONVERSIONES_PERFIL',
        label: 'De quién se avisa',
        type: 'text',
        secret: false,
        placeholder: 'cualificados (por defecto) o todos',
        help: '«cualificados»: Meta, TikTok y Google solo reciben a quien encaja según sus respuestas y el closer, y a quien compra. «todos»: también a quien no encaja. Se cambia mejor en Tracking y atribución.',
      },
      {
        key: 'CONVERSIONES_REGLAS',
        label: 'Qué respuestas encajan',
        type: 'textarea',
        secret: false,
        advanced: true,
        placeholder: '{"preguntas":{"…":{"…":"si"}}}',
        help: 'Se rellena solo desde Tracking y atribución → «Quién encaja». Vacío: la regla de cualificación de las métricas.',
      },
      {
        key: 'CONVERSIONES_PASOS_APAGADOS',
        label: 'Pasos que no se avisan',
        type: 'text',
        secret: false,
        placeholder: 'asistencia',
        help: 'Opcional, separados por comas: lead, lead_cualificado, agenda, asistencia, venta. Se cambia mejor en Tracking y atribución.',
      },
      {
        key: 'CONVERSIONES_CONSENTIMIENTO',
        label: 'Política de consentimiento',
        type: 'text',
        secret: false,
        placeholder: 'exigir (por defecto) o asumir',
        help: '«asumir»: se envía por API sin depender del aviso de cookies. «exigir»: solo si consta el permiso (hoy la app no lo guarda). Cualquier otro valor se trata como «exigir».',
      },
    ],
  },
  {
    id: 'google_ads',
    title: 'Google Ads (conversiones)',
    description:
      'Sube a Google Ads las conversiones del negocio (clic y conversiones mejoradas) desde el servidor. Es distinto de Google Analytics: aquí se escribe, allí solo se lee.',
    category: 'marketing',
    required: [
      'GOOGLE_ADS_CUSTOMER_ID',
      'GOOGLE_ADS_DEVELOPER_TOKEN',
      'GOOGLE_ADS_CLIENT_ID',
      'GOOGLE_ADS_CLIENT_SECRET',
      'GOOGLE_ADS_REFRESH_TOKEN',
    ],
    pasos: [
      {
        titulo: 'ID de cliente de Google Ads',
        detalle:
          'Arriba a la derecha en Google Ads: el número de 10 dígitos de la cuenta (xxx-xxx-xxxx). Si entras con una cuenta de administrador, pon también el ID de esa cuenta de administrador.',
      },
      {
        titulo: 'Developer token',
        detalle:
          'En la cuenta de administrador: Herramientas › Configuración › Centro de API. Necesita nivel de acceso «Basic» o superior para escribir conversiones.',
      },
      {
        titulo: 'Credenciales OAuth',
        detalle:
          'En Google Cloud Console crea un cliente OAuth con la API de Google Ads habilitada, y obtén un refresh token con el permiso de Google Ads (adwords) de la cuenta que gestiona los anuncios.',
      },
      {
        titulo: 'Acciones de conversión',
        detalle:
          'En Google Ads › Objetivos › Conversiones crea una acción de tipo «Importar › Otras fuentes de datos o CRM › Hacer un seguimiento de las conversiones de clics» por cada evento que quieras enviar, y pega aquí el ID numérico de cada una (se ve en la URL de la acción: ctId).',
      },
    ],
    fields: [
      {
        key: 'GOOGLE_ADS_CUSTOMER_ID',
        label: 'ID de cliente (10 dígitos)',
        type: 'text',
        secret: false,
        placeholder: '123-456-7890',
      },
      {
        key: 'GOOGLE_ADS_LOGIN_CUSTOMER_ID',
        label: 'ID de la cuenta de administrador',
        type: 'text',
        secret: false,
        advanced: true,
        help: 'Solo si accedes a esta cuenta a través de una cuenta de administrador (MCC).',
      },
      { key: 'GOOGLE_ADS_DEVELOPER_TOKEN', label: 'Developer token', type: 'password', secret: true },
      { key: 'GOOGLE_ADS_CLIENT_ID', label: 'Client ID de OAuth', type: 'text', secret: false },
      { key: 'GOOGLE_ADS_CLIENT_SECRET', label: 'Client secret de OAuth', type: 'password', secret: true },
      { key: 'GOOGLE_ADS_REFRESH_TOKEN', label: 'Refresh token de OAuth', type: 'password', secret: true },
      {
        key: 'GOOGLE_ADS_CONVERSIONS_ENABLED',
        label: 'Enviar conversiones a Google Ads',
        type: 'boolean',
        secret: false,
        help: 'Apagado por defecto. No sale nada hasta que también esté encendido el interruptor general de «Conversiones desde la app».',
      },
      {
        key: 'GOOGLE_ADS_API_VERSION',
        label: 'Versión de la API',
        type: 'text',
        secret: false,
        advanced: true,
        placeholder: 'v21',
        help: 'Solo si Google retira la versión por defecto y las subidas empiezan a fallar.',
      },
      {
        key: 'GOOGLE_ADS_CA_LEAD',
        label: 'Acción de conversión · Lead',
        type: 'text',
        secret: false,
        advanced: true,
        placeholder: 'ID numérico',
      },
      {
        key: 'GOOGLE_ADS_CA_LEAD_CUALIFICADO',
        label: 'Acción de conversión · Lead cualificado',
        type: 'text',
        secret: false,
        advanced: true,
        placeholder: 'ID numérico',
      },
      {
        key: 'GOOGLE_ADS_CA_AGENDA',
        label: 'Acción de conversión · Agenda',
        type: 'text',
        secret: false,
        advanced: true,
        placeholder: 'ID numérico',
      },
      {
        key: 'GOOGLE_ADS_CA_ASISTENCIA',
        label: 'Acción de conversión · Llamada asistida',
        type: 'text',
        secret: false,
        advanced: true,
        placeholder: 'ID numérico',
      },
      {
        key: 'GOOGLE_ADS_CA_OFERTA',
        label: 'Acción de conversión · Oferta presentada',
        type: 'text',
        secret: false,
        advanced: true,
        placeholder: 'ID numérico',
      },
      {
        key: 'GOOGLE_ADS_CA_VENTA',
        label: 'Acción de conversión · Venta (cobrado)',
        type: 'text',
        secret: false,
        advanced: true,
        placeholder: 'ID numérico',
      },
    ],
  },
  {
    id: 'recobro',
    title: 'Recobro con agencias',
    description:
      'Interruptores generales de recobro. La URL, las rutas y el token de cada agencia se guardan por agencia en Finanzas › Morosidad › Recobro.',
    category: 'pagos',
    fields: [
      {
        key: 'RECOBROS_API_ACTIVA',
        label: 'Permitir el canal API de recobro',
        type: 'boolean',
        secret: false,
        help: 'Apagado por defecto. Mientras esté apagado no se llama a la API de ninguna agencia: ni la exportación manual ni el cron diario de estado. El CSV y el correo no dependen de este interruptor.',
      },
      {
        key: 'RECOBROS_PAUSA_ACCESO',
        label: 'Pausar el acceso al curso al enviar a recobro y restaurarlo al recuperar',
        type: 'boolean',
        secret: false,
        help: 'Apagado por defecto. Al enviar casos a la agencia (CSV, correo o API) se pide a GHL revocar el acceso al curso; al marcarlos como recuperados se pide concederlo de nuevo. Necesita el webhook de onboarding/accesos de GHL configurado; sin él no se pausa nada y se avisa. Los botones manuales de cada caso funcionan aunque este interruptor esté apagado.',
      },
    ],
    pasos: [
      {
        titulo: 'Decide los interruptores generales de recobro',
        detalle:
          'Estos dos interruptores son de toda la subcuenta y vienen apagados. Activa «Permitir el canal API» solo cuando tengas una agencia con API configurada y quieras que el cron diario sincronice estados; el CSV y el correo funcionan sin él. Activa «Pausar el acceso al curso» si quieres que al enviar un caso se revoque el acceso en GHL y se restaure al recuperarlo; sin el webhook de accesos de GHL no se pausa nada y la propia pantalla lo avisa. Los botones manuales de cada caso siguen disponibles aunque los interruptores estén apagados.',
      },
      {
        titulo: 'Da de alta cada agencia en Finanzas › Morosidad › Recobro',
        detalle:
          'La URL, las rutas de exportación e importación y el token se guardan por agencia dentro de la pestaña Recobro de Morosidad, no en esta ficha. Crea primero la agencia con su canal (CSV, correo o API), pega las credenciales que te haya dado la agencia y prueba la exportación con un caso en borrador antes de enviar cartera real. El histórico de envíos y resultados queda en la misma pestaña.',
      },
    ],
  },
  {
    id: 'google',
    title: 'Google Analytics',
    description: 'Conecta GA4 con una cuenta que tenga acceso de lectura a la propiedad.',
    category: 'marketing',
    required: [],
    pasos: [
      {
        titulo: 'Conecta tu cuenta de Google',
        detalle: 'Pulsa «Conectar Google Analytics». No necesitas crear un proyecto ni copiar credenciales.',
      },
      {
        titulo: 'Elige una propiedad accesible',
        detalle:
          'La cuenta autorizada necesita permiso de lectura en GA4. Después de conectar podrás elegir entre sus propiedades.',
      },
    ],
    fields: [],
  },
  {
    id: 'negocio',
    title: 'Negocio',
    description: 'Contexto que usa la IA para generar guiones a tu estilo.',
    category: 'negocio',
    surface: 'empresa',
    fields: [
      {
        key: 'IG_BUSINESS_CONTEXT',
        label: 'Contexto de negocio',
        type: 'textarea',
        secret: false,
        help: 'Modelo de negocio, avatares y funnel. Lo usa la IA al generar guiones y los carruseles/flyers.',
      },
      {
        key: 'IG_BRAND_ASSETS',
        label: 'Assets de marca (JSON interno)',
        type: 'text',
        secret: false,
        hidden: true,
        help: 'Array JSON {url,name} de logos/fotos de marca. Gestionado desde Configuración → Datos de empresa.',
      },
    ],
  },
]

export const ALL_FIELDS: IntegrationField[] = INTEGRATION_GROUPS.flatMap((g) => g.fields)

// Grupos que se pintan en Configuración → Integraciones: todo menos lo que no es una integración.
export const INTEGRATION_ONLY_GROUPS: IntegrationGroup[] = INTEGRATION_GROUPS.filter(
  (g) => g.surface !== 'empresa' && g.surface !== 'tracking'
)
export const SECRET_KEYS = new Set(ALL_FIELDS.filter((f) => f.secret).map((f) => f.key))
export function isKnownKey(k: string): boolean {
  return ALL_FIELDS.some((f) => f.key === k)
}
