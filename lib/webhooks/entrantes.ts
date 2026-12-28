// ─────────────────────────────────────────────────────────────────────────────
// WEBHOOKS ENTRANTES — la mitad receptora de las integraciones
// ─────────────────────────────────────────────────────────────────────────────
// El panel de Integraciones siempre contó la mitad que SALE a buscar datos
// (tokens, comprobaciones, syncs). La mitad que ESPERA datos — los webhooks que
// los proveedores llaman — era invisible: estaba repartida entre la guía de GHL,
// el help de Stripe y comentarios de código. Este módulo la hace de primera
// clase: URL exacta por subcuenta, estado del secret y fecha del último evento
// recibido CON SU EVIDENCIA (no una fecha inventada ni "nada").
//
// REGLA DE EVIDENCIA: `ultimo_evento` solo puede salir de un registro real de
// recepción. Nunca se deriva de "hay filas en la tabla" — el pull del cron y el
// botón escriben en las mismas tablas que el webhook, y presentarlas como
// recepción del webhook sería la mentira exacta que este bloque existe para
// desterrar (fue la evidencia forense que demostró que el webhook de GHL nunca
// entró en producción: audit_logs con 1 acta de prueba humana, citas 100% con
// forma de cron).

export type WebhookEntrante = {
  id: string
  /** Proveedor tal y como se llama en Integraciones (enlaza la tarjeta con su fila). */
  groupId: string
  titulo: string
  descripcion: string
  /** Ruta con `{tenant}`; la pantalla la resuelve con el slug de la subcuenta. */
  path: string
  /** Método HTTP del evento, tal y como hay que configurarlo en el proveedor. */
  metodo: 'POST'
  /** Cabecera (o firma) que espera el webhook, para el campo del alta en el proveedor. */
  auth: { tipo: 'cabecera' | 'firma'; nombre: string; configKey: string }
  /** Qué hace el webhook, en una frase por evento. */
  eventos: string[]
  /**
   * Dónde queda constancia de una recepción REAL. null = este webhook aún no escribe la suya
   * (contratos): `ultimo_evento` quedará null — no se sustituye por "hay contratos firmados",
   * que sería derivar recepción de resultado.
   */
  evidencia:
    | 'audit_ghl'
    | 'audit_calendly'
    | 'audit_onboarding'
    | 'raw_stripe'
    | 'raw_hotmart'
    | 'raw_whop'
    | 'raw_typeform'
    | 'raw_lanzamiento'
    | 'raw_formularios'
    | null
  /**
   * Aviso persistente cuando aplica. No es un error: es una limitación de la plataforma
   * que de otro modo nadie recordaría al configurar.
   */
  aviso?: string
  /** Documentación del alta (limitaciones conocidas incluidas). */
  doc?: string
  /**
   * CÓMO SE CONECTA, en tres frases que cualquiera pueda seguir sin que haya alguien técnico delante.
   * Es OBLIGATORIO: un webhook nuevo que no diga dónde se crea, dónde va el secreto y cómo se prueba
   * no compila ni pasa el test. El secreto es lo que más se pierde: tiene que decirse en QUÉ DOS
   * SITIOS se pone (el proveedor y aquí) y que es el mismo valor.
   */
  guia: GuiaConexion
}

export type GuiaConexion = {
  /** Dónde se da de alta el webhook en el proveedor (ruta de menús). */
  donde: string
  /** Dónde se escribe o se copia el secreto en el proveedor, y dónde se pega aquí. */
  secreto: string
  /** Cómo provocar un evento real y cómo confirmar que llegó. */
  prueba: string
  /**
   * true cuando el secreto lo INVENTAS tú (Typeform, GHL): se ofrece un botón para generarlo. false
   * cuando lo da el proveedor (Stripe, Whop, Hotmart): se copia de allí, no se genera.
   */
  secretoLoEligesTu: boolean
}

export const WEBHOOKS_ENTRANTES: WebhookEntrante[] = [
  {
    id: 'ghl-citas',
    groupId: 'ghl',
    titulo: 'GoHighLevel — citas y leads',
    descripcion: 'Altas de leads, citas creadas y cambios de estado (show, no show, cancelada) en tiempo real.',
    path: '/api/{tenant}/evergreen/webhooks/ghl',
    metodo: 'POST',
    auth: { tipo: 'cabecera', nombre: 'x-ghl-secret', configKey: 'GHL_WEBHOOK_SECRET' },
    eventos: ['Lead (opt-in)', 'Cita creada', 'Cita actualizada (show / no show / cancelada)'],
    evidencia: 'audit_ghl',
    doc: '/docs/webhooks-ghl.md',
    // Limitación documentada (docs/webhooks-ghl.md): la herramienta simple de webhooks de GHL
    // (Settings › Integrations › Webhooks) no admite cabeceras personalizadas — solo la acción
    // Custom Webhook de workflows. Un alta en el sitio equivocado llega sin secret y todo falla
    // con 401, sin que GHL lo explique.
    aviso:
      'GHL solo puede enviar la cabecera desde un Workflow con acción «Custom Webhook» (LC Premium): su herramienta simple de webhooks no admite cabeceras personalizadas.',
    guia: {
      donde:
        'GoHighLevel → Automation → Workflows → crea un workflow → acción «Custom Webhook» (método POST, con la dirección de arriba).',
      secreto:
        'Tú eliges el secreto. Pégalo aquí en Integraciones → GoHighLevel → Webhook Secret, y en el Custom Webhook de GHL añade una cabecera llamada x-ghl-secret con ese mismo valor.',
      prueba: 'Crea un lead o una cita de prueba en GHL. Aquí, «Último evento» debe cambiar a «hace un momento».',
      secretoLoEligesTu: true,
    },
  },
  {
    id: 'ghl-mensajes',
    groupId: 'ghl',
    titulo: 'GoHighLevel — mensajes de conversaciones',
    descripcion:
      'Cada mensaje entrante y saliente (Instagram, Facebook, WhatsApp…) llega a la bandeja de Conversaciones en el momento.',
    path: '/api/{tenant}/evergreen/webhooks/ghl-mensajes',
    metodo: 'POST',
    auth: { tipo: 'cabecera', nombre: 'x-ghl-secret', configKey: 'GHL_WEBHOOK_SECRET' },
    eventos: ['InboundMessage', 'OutboundMessage'],
    evidencia: null,
    guia: {
      donde:
        'GoHighLevel → Automation → Workflows → crea un workflow con el disparador «Customer Replied» (mensaje entrante) y otro con «Message sent» (saliente); en cada uno añade la acción «Custom Webhook» (método POST) con la dirección de arriba.',
      secreto:
        'Es el MISMO secreto que el webhook de citas de GHL: no generes otro. En el Custom Webhook añade una cabecera llamada x-ghl-secret con ese valor (Integraciones → GoHighLevel → Webhook Secret). En el cuerpo envía conversationId, messageId, contactId, direction, messageType, body y dateAdded; opcional pero recomendado: origen (comentario, seguidor o privado) para separar los KPIs por cómo llegó cada persona, y publicacion (el enlace o el nombre del post/reel que comentó) para ver qué publicaciones traen conversaciones, agendas y ventas.',
      prueba:
        'Escribe un mensaje de prueba por Instagram al perfil conectado a GHL. En Conversaciones debe aparecer la conversación; si no llega, revisa que el workflow esté publicado y que el cuerpo lleve esos campos.',
      secretoLoEligesTu: false,
    },
  },
  {
    id: 'calendly',
    groupId: 'calendly',
    titulo: 'Calendly — citas y cancelaciones',
    descripcion: 'Reservas, cancelaciones y reprogramaciones con su formulario de cualificación.',
    path: '/api/{tenant}/evergreen/webhooks/calendly',
    metodo: 'POST',
    auth: { tipo: 'firma', nombre: 'calendly-webhook-signature', configKey: 'CALENDLY_WEBHOOK_SECRET' },
    eventos: ['invitee.created', 'invitee.canceled'],
    evidencia: 'audit_calendly',
    guia: {
      donde:
        'No lo creas a mano: guarda el token y la clave de firma, y pulsa «Activar tiempo real» aquí mismo. La app da de alta el webhook en tu Calendly con la dirección de arriba.',
      secreto:
        'La clave de firma la eliges tú y se guarda aquí, en «Webhook Signing Key». Al activar, la app le pasa ese mismo valor a Calendly: no tienes que pegarlo allí.',
      prueba: 'Haz una reserva de prueba en un enlace de Calendly. Aquí, «Último evento» debe cambiar.',
      secretoLoEligesTu: true,
    },
  },
  {
    id: 'stripe',
    groupId: 'stripe',
    titulo: 'Stripe — pagos',
    descripcion: 'Cobros, devoluciones y cambios de suscripción en el momento, sin esperar al backfill.',
    path: '/api/{tenant}/evergreen/webhooks/stripe',
    metodo: 'POST',
    auth: { tipo: 'firma', nombre: 'stripe-signature', configKey: 'STRIPE_WEBHOOK_SECRET' },
    eventos: ['payment_intent.succeeded', 'charge.refunded', 'pagos y suscripciones'],
    // Evidencia de primera: el webhook de Stripe escribe TODO en raw_events, incluidos los
    // intentos con firma rechazada (rejected). El estado distingue ambos: "recibido" es la
    // última entrega válida, y el rechazo más reciente avisa de una firma que no cuadra.
    evidencia: 'raw_stripe',
    guia: {
      donde:
        'Stripe → Developers → Webhooks → Add endpoint, con la dirección de arriba y los eventos de pago y reembolso.',
      secreto:
        'Stripe te enseña el Signing secret (empieza por whsec_) en la ficha del endpoint, con «Reveal». Cópialo y pégalo aquí en Integraciones → Stripe.',
      prueba: 'En la ficha del endpoint de Stripe pulsa «Send test webhook». Aquí, «Último evento» debe cambiar.',
      secretoLoEligesTu: false,
    },
  },
  {
    id: 'hotmart',
    groupId: 'hotmart',
    titulo: 'Hotmart — compras',
    descripcion: 'Compras aprobadas y completadas, reembolsos y disputas en el momento.',
    path: '/api/{tenant}/evergreen/webhooks/hotmart',
    metodo: 'POST',
    auth: { tipo: 'cabecera', nombre: 'x-hotmart-hottok', configKey: 'HOTMART_WEBHOOK_SECRET' },
    eventos: [
      'PURCHASE_APPROVED',
      'PURCHASE_COMPLETE',
      'PURCHASE_REFUNDED',
      'PURCHASE_CANCELED',
      'PURCHASE_CHARGEBACK',
    ],
    // Igual que Stripe: el webhook escribe TODO en raw_events, incluidos los intentos con firma
    // rechazada. El estado distingue "recibido" del rechazo de firma más reciente.
    evidencia: 'raw_hotmart',
    doc: '/docs/webhooks-hotmart.md',
    guia: {
      donde: 'Hotmart → Herramientas → Webhook → da de alta la dirección de arriba y marca los eventos de compra.',
      secreto:
        'El Hottok sale en Herramientas → Webhook → Autenticación de Hotmart. Cópialo y pégalo aquí en Integraciones → Hotmart → Webhook Secret.',
      prueba:
        'Usa la opción de probar o reenviar un evento del propio Hotmart, o haz una compra de prueba. Aquí, «Último evento» debe cambiar.',
      secretoLoEligesTu: false,
    },
  },
  {
    id: 'typeform',
    groupId: 'typeform',
    titulo: 'Typeform — respuestas de formularios',
    descripcion: 'Cualificación de leads antes de agendar y feedback de alumnos, en el momento y sin crear duplicados.',
    path: '/api/{tenant}/evergreen/webhooks/typeform',
    metodo: 'POST',
    auth: { tipo: 'firma', nombre: 'typeform-signature', configKey: 'TYPEFORM_WEBHOOK_SECRET' },
    eventos: ['form_response'],
    // Como Stripe, Hotmart y Whop: escribe TODO en raw_events, incluidos los rechazos de firma.
    evidencia: 'raw_typeform',
    guia: {
      donde:
        'Typeform → abre el formulario → Connect → Webhooks → Add a webhook. Pega la dirección de arriba como Destination URL y déjalo en «On».',
      secreto:
        'Tú eliges el secreto: genéralo aquí con el botón y pégalo en dos sitios. En Typeform: Connect → Webhooks → Edit → Add a Secret. Aquí: el campo «Secret del webhook». Tiene que ser EXACTAMENTE el mismo valor, sin espacios.',
      prueba:
        'Envía el formulario público con tu email (la vista previa del editor no dispara el webhook). En Typeform, Webhooks → View deliveries debe mostrar un 200; aquí, «Último evento» cambia.',
      secretoLoEligesTu: true,
    },
  },
  {
    id: 'lanzamiento',
    groupId: 'lanzamiento',
    titulo: 'Lanzamientos — altas, encuesta y confirmación (GHL)',
    descripcion:
      'Apunta cada lead nuevo al lanzamiento abierto con sus UTMs, guarda las respuestas de la encuesta previa y marca quién confirma asistencia.',
    path: '/api/{tenant}/evergreen/webhooks/lanzamiento',
    metodo: 'POST',
    auth: { tipo: 'cabecera', nombre: 'x-ghl-secret', configKey: 'LANZAMIENTO_WEBHOOK_SECRET' },
    eventos: [
      'alta (por defecto)',
      'encuesta (?evento=encuesta)',
      'confirmación (?evento=confirmacion o desconfirmacion)',
    ],
    // Escribe TODO en raw_events (fuente `ghl-launch`) antes de procesar, incluidos los rechazos de firma.
    evidencia: 'raw_lanzamiento',
    aviso:
      'Necesita un lanzamiento ABIERTO: en Lanzamientos programa una fecha y pulsa «Abrir» (también para el primero). Sin lanzamiento abierto las altas no tienen a dónde apuntarse. Las direcciones por evento, ya montadas, están en Lanzamientos → «Conexión con GHL».',
    guia: {
      donde:
        'GHL → Automation → Workflows. Crea una acción «Custom Webhook» (método POST) por cada evento: la del alta usa la dirección de arriba tal cual; la de la encuesta, la misma con ?evento=encuesta al final; y la del botón «Sí, confirmo», con ?evento=confirmacion (o ?evento=desconfirmacion para retirar la asistencia).',
      secreto:
        'Tú eliges el secreto: genéralo aquí con el botón y pégalo en dos sitios, idéntico. En cada Custom Webhook de GHL, como cabecera con nombre x-ghl-secret. Aquí, en el campo «Secreto del webhook». Sin espacios.',
      prueba:
        'Apunta un contacto de prueba desde el formulario de registro (o dispara el workflow a mano). Aquí, «Último evento» cambia, y en Lanzamientos el contacto aparece en el lanzamiento abierto.',
      secretoLoEligesTu: true,
    },
  },
  {
    id: 'formularios',
    groupId: 'formularios_externos',
    titulo: 'Formularios de otras herramientas',
    descripcion:
      'Cada envío crea o encuentra el contacto, guarda sus respuestas y su origen, y cuenta como lead para tus anuncios.',
    path: '/api/{tenant}/evergreen/webhooks/formularios',
    metodo: 'POST',
    auth: { tipo: 'cabecera', nombre: 'x-form-secret', configKey: 'FORMULARIOS_WEBHOOK_SECRET' },
    eventos: ['envío de formulario (añade ?formulario=Nombre para distinguirlos)'],
    evidencia: 'raw_formularios',
    guia: {
      donde:
        'GoHighLevel → Automation → Workflows: disparador «Form Submitted» y acción «Custom Webhook» (POST) con la dirección de arriba y ?formulario= y el nombre. En n8n, Make o tu web, una petición POST con un JSON: email, phone, name, y las preguntas dentro de «respuestas».',
      secreto:
        'Tú eliges el secreto: genéralo aquí con el botón y pégalo en dos sitios, idéntico. En la herramienta, como cabecera con nombre x-form-secret. Aquí, en el campo «Secreto del webhook». Sin espacios.',
      prueba:
        'Rellena el formulario con tu correo. Aquí, «Último evento» cambia, y en Tracking y atribución → «Quién encaja» aparece el formulario con sus preguntas.',
      secretoLoEligesTu: true,
    },
  },
  {
    id: 'whop',
    groupId: 'whop',
    titulo: 'Whop — pagos y membresías',
    descripcion: 'Pagos exitosos y fallidos, reembolsos y altas de membresía en el momento.',
    path: '/api/{tenant}/evergreen/webhooks/whop',
    metodo: 'POST',
    auth: { tipo: 'firma', nombre: 'webhook-signature', configKey: 'WHOP_WEBHOOK_SECRET' },
    eventos: ['payment.succeeded', 'payment.failed', 'refund.created', 'membership.activated'],
    evidencia: 'raw_whop',
    doc: '/docs/webhooks-whop.md',
    guia: {
      donde: 'Whop → Developer → Webhooks → Create webhook, con la dirección de arriba.',
      secreto:
        'Whop enseña el signing secret (empieza por ws_) UNA SOLA VEZ al crear el webhook: cópialo en ese momento y pégalo aquí en Integraciones → Whop.',
      prueba: 'Haz un pago de prueba en Whop. Aquí, «Último evento» debe cambiar.',
      secretoLoEligesTu: false,
    },
  },
  {
    id: 'contratos',
    groupId: 'ghl',
    titulo: 'Firma de contratos (e-sign)',
    descripcion: 'Avisa cuando un contrato se firma: lo marca como firmado y guarda el PDF y la IP.',
    path: '/api/{tenant}/evergreen/webhooks/contract',
    metodo: 'POST',
    // Reutiliza GHL_WEBHOOK_SECRET (comentario de la ruta: "Auth: cabecera x-ghl-secret
    // (reutiliza GHL_WEBHOOK_SECRET)") — mismo valor, mismo transporte que GHL.
    auth: { tipo: 'cabecera', nombre: 'x-ghl-secret', configKey: 'GHL_WEBHOOK_SECRET' },
    eventos: ['Contrato firmado'],
    evidencia: null,
    guia: {
      donde:
        'Va por el flujo de GoHighLevel de firma de contratos: una acción «Custom Webhook» que llama a la dirección de arriba.',
      secreto:
        'Usa el MISMO secreto que el webhook de GHL (Integraciones → GoHighLevel → Webhook Secret), enviado en la cabecera x-ghl-secret.',
      prueba: 'Firma un contrato de prueba: debe pasar a «firmado» en la app con su PDF.',
      secretoLoEligesTu: false,
    },
  },
  {
    id: 'onboarding',
    groupId: 'ghl',
    titulo: 'Onboarding del cliente (GHL)',
    descripcion: 'Marca accesos abiertos, sesión agendada y onboarding completado en el pipeline de alumnos.',
    path: '/api/{tenant}/evergreen/webhooks/onboarding',
    metodo: 'POST',
    auth: { tipo: 'cabecera', nombre: 'x-ghl-secret', configKey: 'ONBOARDING_INBOUND_SECRET' },
    eventos: ['click (accesos)', 'booked (sesión agendada)', 'completed (onboarding realizado)'],
    evidencia: 'audit_onboarding',
    aviso: 'Secreto global (ONBOARDING_INBOUND_SECRET en el entorno), no por subcuenta: es el mismo valor para todas.',
    guia: {
      donde:
        'Va por el flujo de GoHighLevel de onboarding de alumnos: acciones «Custom Webhook» que llaman a la dirección de arriba.',
      secreto:
        'Es un secreto global del entorno (ONBOARDING_INBOUND_SECRET), el mismo para todas las subcuentas. Se envía en la cabecera x-ghl-secret.',
      prueba: 'Haz clic en el enlace de accesos de un alumno de prueba: el pipeline de alumnos debe marcar el paso.',
      secretoLoEligesTu: false,
    },
  },
]

// ── Evaluación de estado (funciones puras: las fechas vienen de arriba) ──────

export type EstadoSecret = 'ok' | 'sin_configurar' | 'solo_entorno' | 'no_descifrable'

export type UltimoEvento = {
  fecha: string
  /** Nota de la evidencia, p.ej. "acta en el historial de auditoría". */
  evidencia: string
} | null

export type EstadoSecretInfo = {
  estado: EstadoSecret
  /** Longitud en claro. Una longitud no es una credencial: es lo que delata un pegado a medias. */
  longitud: number | null
  /** Dónde vive el valor que se usa de verdad: panel (cifrado), entorno o ninguno. */
  fuente: 'panel' | 'entorno' | 'ninguno'
  pista: string
}

/** Fila mínima del estado de claves que el GET de Integraciones ya calcula. */
export type EntradaClave = {
  source: 'db' | 'env' | 'none'
  length?: number
}

/** Lo que la API entrega al panel por cada webhook entrante: catálogo + estado vivo. */
export type WebhookEntranteEstado = {
  id: string
  groupId: string
  titulo: string
  descripcion: string
  path: string
  metodo: 'POST'
  auth: WebhookEntrante['auth']
  eventos: string[]
  aviso: string | null
  doc: string | null
  guia: GuiaConexion
  secret: EstadoSecretInfo
  /** Última recepción con evidencia real; null = nunca ha llegado ninguna (NO "0"). */
  ultimoEvento: UltimoEvento
  /** Solo Stripe: la entrega con firma rechazada más reciente, si la hay. */
  ultimoRechazo: UltimoEvento
}

/**
 * Estado del secreto esperado a partir de lo que el panel ya sabe.
 *
 * PRECEDENCIA (la que usan las rutas de verdad): el valor del panel GANA sobre el entorno
 * (`cfg.GHL_WEBHOOK_SECRET || process.env.GHL_WEBHOOK_SECRET` en el webhook de GHL). Antes se
 * pintaba "configurado" cuando solo existía en el entorno — y el panel escondía que el valor
 * vivo era otro.
 */
export function evaluarSecret(cfg: EntradaClave | undefined): EstadoSecretInfo {
  const fuente = cfg?.source ?? 'none'
  const longitud = typeof cfg?.length === 'number' ? cfg.length : null
  if (fuente === 'db') {
    // El GET devuelve los secretos con `length` (longitud en claro); si no llegó, no se inventa.
    if (longitud == null) {
      return {
        estado: 'no_descifrable',
        longitud: null,
        fuente: 'panel',
        pista: 'El valor está guardado pero no se pudo descifrar (p. ej. CONFIG_ENC_KEY cambiada): regrábalo.',
      }
    }
    return {
      estado: 'ok',
      longitud,
      fuente: 'panel',
      pista: `Guardado en el panel: ${longitud} caracteres. Debe ser idéntico al que envía el proveedor, byte a byte.`,
    }
  }
  if (fuente === 'env') {
    return {
      estado: 'solo_entorno',
      longitud,
      fuente: 'entorno',
      pista:
        'Vive solo en las variables de entorno del servidor (Vercel): el webhook usará ese valor aunque guardes otro aquí. Grábalo en el panel para que el panel y el webhook digan lo mismo.',
    }
  }
  return {
    estado: 'sin_configurar',
    longitud: null,
    fuente: 'ninguno',
    pista: 'Falta guardar la clave. Hasta entonces no entrará ningún evento.',
  }
}

/** Fila mínima de audit_logs para la evidencia. */
export type ActaAudit = {
  entity_type: string
  action: string
  created_at: string
  new_values: Record<string, unknown> | null
}

/** Última recepción de un webhook con constancia en audit_logs (GHL, Calendly, onboarding). */
export function ultimoEventoEnAudit(evidencia: WebhookEntrante['evidencia'], actas: ActaAudit[]): UltimoEvento {
  const marcadoresWebhook = ['ghl_webhook', 'ghl_onboarding_click', 'ghl_onboarding_booked', 'ghl_onboarding_completed']
  const esRecepcion = (acta: ActaAudit): boolean => {
    const via = acta.new_values?.via
    const viaEsMarcador = typeof via === 'string' && marcadoresWebhook.includes(via)
    switch (evidencia) {
      case 'audit_ghl':
        // El webhook de GHL y el cron/botón escriben en appointments: sin el marcador via, el
        // pull diario contaminaría este estado con fechas que no son suyas.
        return via === 'ghl_webhook'
      case 'audit_onboarding':
        return viaEsMarcador
      case 'audit_calendly':
        // Acciones que nacen SOLO del webhook de Calendly (el pull de Calendly no escribe actas;
        // reprogramaciones solo entran por webhook). El webhook de Calendly no marca via: la
        // combinación entity_type+action es su huella — PERO las actas de los webhooks de GHL
        // usan esas mismas acciones (create/update con via ghl_webhook), así que se excluyen
        // explícitamente. La reprogramación manual escribe action='reschedule' (distinta de
        // reschedule_in/out): tampoco es de Calendly.
        return (
          acta.entity_type === 'appointment' &&
          ['create', 'update', 'cancel', 'reschedule_in', 'reschedule_out'].includes(acta.action) &&
          !(typeof via === 'string' && via.startsWith('ghl_'))
        )
      default:
        return false
    }
  }
  const ultima = actas.filter(esRecepcion).sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0]
  if (!ultima) return null
  const nota =
    evidencia === 'audit_calendly'
      ? 'acta en el historial de auditoría'
      : evidencia === 'audit_onboarding'
        ? 'acta en el historial de auditoría (via ghl_onboarding_*)'
        : 'acta en el historial de auditoría (via ghl_webhook)'
  return { fecha: ultima.created_at, evidencia: nota }
}

/** Fila mínima de raw_events para la evidencia de Stripe (query del GET ya filtrada por fuente). */
export type RawStripe = { received_at: string; processing_status: string }

/** Fila mínima de raw_events para la evidencia por fuente. */
export type RawEntrega = { source: string; received_at: string; processing_status: string }

/**
 * Última entrega válida y el rechazo de firma más reciente, POR FUENTE (raw_events).
 *
 * Stripe, Hotmart y Whop escriben TODO en raw_events — incluidos los intentos con firma rechazada
 * — así que aquí se separan: "recibido" es la última entrega válida, y `ultimo_rechazo` avisa de
 * una firma que no cuadra.
 */
export function eventosPorFuente(
  rows: RawEntrega[]
): Record<string, { ultimo_valido: UltimoEvento; ultimo_rechazo: UltimoEvento }> {
  const salida: Record<string, { ultimo_valido: UltimoEvento; ultimo_rechazo: UltimoEvento }> = {}
  const porFecha = (a: RawEntrega, b: RawEntrega) => Date.parse(b.received_at) - Date.parse(a.received_at)
  for (const source of new Set(rows.map((r) => r.source))) {
    const deLaFuente = rows.filter((r) => r.source === source)
    const valido = deLaFuente.filter((r) => r.processing_status !== 'rejected').sort(porFecha)[0]
    const rechazo = deLaFuente.filter((r) => r.processing_status === 'rejected').sort(porFecha)[0]
    salida[source] = {
      ultimo_valido: valido
        ? { fecha: valido.received_at, evidencia: 'registro en la capa de eventos crudos (raw_events)' }
        : null,
      ultimo_rechazo: rechazo
        ? { fecha: rechazo.received_at, evidencia: 'entrega con firma rechazada en raw_events' }
        : null,
    }
  }
  return salida
}

/**
 * Estado de las entregas de Stripe. Las filas vienen ya filtradas por fuente (la query del GET de
 * Integraciones); eventosPorFuente es la forma general que sirve para todas las fuentes raw.
 */
export function eventosStripe(rows: RawStripe[]): { ultimo_valido: UltimoEvento; ultimo_rechazo: UltimoEvento } {
  return (
    eventosPorFuente(rows.map((r) => ({ ...r, source: 'stripe' })))['stripe'] ?? {
      ultimo_valido: null,
      ultimo_rechazo: null,
    }
  )
}
