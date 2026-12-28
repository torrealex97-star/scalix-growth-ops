// SOURCE del pixel first-party (gop.js → /tracker.js). Es un string porque la ruta
// app/tracker.js/route.ts lo sirve con headers de cache, y así los tests pueden fijar su
// comportamiento sin evaluar el bundle. Diseño (brief §9): identificador anónimo first-party,
// UTMs/click ids, eventos allowlistados, sin PII, y sin dependencias.
//
// Instalación:
//   <script defer src="https://tu-app.vercel.app/tracker.js" data-site="gop_pk_xxx"></script>
// Eventos manuales (CTAs, formularios, ventas):
//   window.gop('cta_click', { cta: 'reservar' })
//   window.gop('lead', { email: '...@...' })  // solo lo que el form ya envía al negocio
//
// Pixel de Meta (OPCIONAL, opt-in): con data-meta-pixel="<id numérico>" en la etiqueta, el script carga
// fbevents.js y refleja SOLO page_view en el Pixel con el MISMO event_id que se manda al servidor. Los
// eventos de negocio (Lead, Schedule, Purchase) salen del CRM por la Conversions API de la app: un solo
// emisor evita que Meta cuente dos veces el mismo lead. Sin ese atributo no se carga nada de Meta.
// Quien lo active es responsable del consentimiento de cookies de su web; si la página define
// window.gopNoMeta = true, el Pixel no se carga.
//   <script defer src=".../tracker.js" data-site="gop_pk_xxx" data-meta-pixel="1234567890"></script>
// _fbp/_fbc: se leen de las cookies de Meta (o se arma _fbc desde el fbclid) y viajan con cada evento.
export const TRACKER_JS_VERSION = '1.7.1'

export const TRACKER_JS = String.raw`
(function () {
  'use strict'
  if (window.__gopLoaded) return
  window.__gopLoaded = true

  var VERSION = '${TRACKER_JS_VERSION}'
  var script =
    document.currentScript ||
    (function () {
      var all = document.getElementsByTagName('script')
      for (var i = all.length - 1; i >= 0; i--) {
        if (all[i].src && all[i].src.indexOf('/tracker.js') !== -1) return all[i]
      }
      return null
    })()
  var SITE = script && script.getAttribute('data-site')
  if (!SITE || !/^gop_pk_/.test(SITE)) return

  var ENDPOINT = script.src.replace(/\/tracker\.js.*$/, '/api/track/') + encodeURIComponent(SITE)
  var AID_KEY = 'gop_aid'
  var SID_KEY = 'gop_sid'
  var UTM_KEY = 'gop_utm'

  // ---- Identidad anónima first-party (sin PII) ----
  function uuid() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID()
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = (Math.random() * 16) | 0
      var v = c === 'x' ? r : (r & 0x3) | 0x8
      return v.toString(16)
    })
  }
  // Sin almacenamiento (cookies bloqueadas) vale lo que dure la página, pero es SIEMPRE el mismo: si cambiara en cada
  // uso, el formulario llegaría con un identificador que no es el de la visita.
  var memAid = ''
  var memSid = ''
  function anonId() {
    try {
      var v = localStorage.getItem(AID_KEY)
      if (!v) {
        v = uuid()
        localStorage.setItem(AID_KEY, v)
      }
      return v
    } catch (e) {
      return memAid || (memAid = uuid())
    }
  }
  function sessionId() {
    try {
      var v = sessionStorage.getItem(SID_KEY)
      if (!v) {
        v = uuid()
        sessionStorage.setItem(SID_KEY, v)
      }
      return v
    } catch (e) {
      return memSid || (memSid = uuid())
    }
  }

  var memAttrs = null
  // ---- Atribución: UTMs y click ids de la URL (persistidos por sesión) ----
  var ATTR_KEYS = [
    'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'utm_id', 'utm_source_platform',
    'campaign_id', 'adset_id', 'ad_id', 'gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'msclkid'
  ]
  var CLICS = ['gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid']
  function currentAttrs() {
    var out = {}
    try {
      var params = new URLSearchParams(window.location.search)
      ATTR_KEYS.forEach(function (k) {
        var v = params.get(k)
        if (v) out[k] = v.slice(0, 200)
      })
      if (Object.keys(out).length > 0) {
        memAttrs = out
        sessionStorage.setItem(UTM_KEY, JSON.stringify(out))
      }
      else {
        var saved = sessionStorage.getItem(UTM_KEY)
        if (saved) out = JSON.parse(saved)
      }
    } catch (e) {
      // Sin storage o JSON roto: queda lo leído en esta página, nunca rompemos la web.
    }
    return Object.keys(out).length ? out : memAttrs || out
  }

  // ---- Cookies de Meta (_fbp / _fbc) para el emparejamiento de la Conversions API ----
  function readCookie(name) {
    try {
      var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'))
      return m ? decodeURIComponent(m[1]) : ''
    } catch (e) {
      return ''
    }
  }
  var memFbc = ''
  function fbc(attrs) {
    var existing = readCookie('_fbc')
    if (existing) return existing
    if (!attrs.fbclid) return ''
    // Formato de Meta: fb.<subdominios>.<ms del clic>.<fbclid>. El valor se calcula UNA vez por carga
    // para que no cambie entre eventos.
    if (!memFbc) memFbc = 'fb.1.' + Date.now() + '.' + attrs.fbclid
    // La cookie es de marketing: solo se escribe si el dueño de la web activó el Pixel (y por tanto
    // asume el consentimiento). Sin Pixel, el valor viaja con el evento pero no se guarda en el navegador.
    if (pixelReady) {
      try {
        document.cookie = '_fbc=' + encodeURIComponent(memFbc) + '; path=/; max-age=7776000; SameSite=Lax'
      } catch (e) {
        // Cookies bloqueadas: el valor viaja igualmente en este evento.
      }
    }
    return memFbc
  }

  // ---- Pixel de Meta opt-in (deduplicado por event_id con la Conversions API) ----
  var PIXEL_ID = (script.getAttribute('data-meta-pixel') || '').trim()
  var META_EVENTS = { page_view: 'PageView' }
  // data-meta-avisos="visitas": el Pixel solo recibe páginas vistas. En la página aún no se sabe quién encaja, y un
  // Lead de cualquiera le enseñaría a Meta a traer a cualquiera.
  var SOLO_VISITAS = script.getAttribute('data-meta-avisos') === 'visitas'
  var pixelReady = false
  if (/^[0-9]{8,20}$/.test(PIXEL_ID) && !window.gopNoMeta) {
    try {
      if (!window.fbq) {
        var n = (window.fbq = function () {
          n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments)
        })
        if (!window._fbq) window._fbq = n
        n.push = n
        n.loaded = true
        n.version = '2.0'
        n.queue = []
        var t = document.createElement('script')
        t.async = true
        t.src = 'https://connect.facebook.net/en_US/fbevents.js'
        document.head.appendChild(t)
      }
      window.fbq('init', PIXEL_ID)
      pixelReady = true
    } catch (e) {
      // Si el Pixel falla, el tracking propio sigue igual.
    }
  }
  function mirrorToPixel(event, eventId) {
    var name = META_EVENTS[event]
    if (!pixelReady || !name || (SOLO_VISITAS && name !== 'PageView')) return
    try {
      window.fbq('track', name, {}, { eventID: eventId })
    } catch (e) {
      // Nunca interferir con la página anfitriona.
    }
  }

  // ---- Envío: sendBeacon si existe, fetch keepalive como fallback ----
  function send(event, props) {
    var attrs = currentAttrs()
    var payload = {
      event: event,
      event_id: uuid(),
      url: String(window.location.href).slice(0, 1000),
      referrer: document.referrer ? String(document.referrer).slice(0, 500) : '',
      anonymous_id: anonId(),
      session_id: sessionId(),
      properties: props || {},
    }
    ATTR_KEYS.forEach(function (k) {
      if (attrs[k]) payload[k] = attrs[k]
    })
    var fbpValue = readCookie('_fbp')
    var fbcValue = fbc(attrs)
    if (fbpValue) payload.fbp = fbpValue.slice(0, 100)
    if (fbcValue) payload.fbc = fbcValue.slice(0, 300)
    mirrorToPixel(event, payload.event_id)
    var body = JSON.stringify(payload)
    // TEXT/PLAIN A PROPÓSITO: es un tipo «simple» de CORS, así que el envío entre dominios NO necesita
    // preflight. Con el tipo JSON el navegador tiene que preguntar antes (OPTIONS) y en iOS/WebKit
    // —el navegador interno de Instagram y Facebook, por donde llega el tráfico de anuncios— el
    // preflight de sendBeacon falla en silencio: sendBeacon devolvía true, no había fallback y el
    // evento se perdía (el pixel recogía ~9 % de las visitas que Meta contaba). El servidor lee el
    // cuerpo como texto y lo parsea, así que el tipo no le importa.
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'text/plain;charset=UTF-8' })))
        return
    } catch (e) {
      // sendBeacon no disponible o bloqueado: el fetch de abajo es el fallback.
    }
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: body,
      keepalive: true,
      credentials: 'omit',
    }).catch(function () {
      // Error de red al mandar el evento: el pixel jamás interfiere con la página anfitriona.
    })
  }

  // ---- API pública ----
  window.gop = function (event, props) {
    if (!event || typeof event !== 'string') return
    send(event.replace(/[^a-z0-9_]/gi, '_').toLowerCase().slice(0, 60), props)
  }
  window.gop.version = VERSION

  // ---- Clics del embudo e identidad hacia Typeform y Calendly (sin PII) ----
  // Un clic a formulario, agenda, WhatsApp o vídeo se anota como cta_click. Todo formulario o agenda se lleva el
  // identificador anónimo: así la respuesta o la reserva se une a TODAS las visitas de ese navegador, también a la del
  // anuncio de hace semanas. A Typeform van como campos ocultos (gop_id, gop_vsl, gop_page); a Calendly, en
  // salesforce_uuid, el único campo libre que devuelve; a los demás, como gop_id.
  var VSL_KEY = 'gop_vsl'
  var visorAnotado = false
  var APP_ORIGIN = script.src.replace(/^(https?:\/\/[^/]+).*$/, '$1')

  function vslId() {
    try {
      return localStorage.getItem(VSL_KEY) || ''
    } catch (e) {
      return ''
    }
  }
  function ocultos() {
    var out = { gop_id: anonId(), gop_page: window.location.origin + window.location.pathname }
    var v = vslId()
    if (v) out.gop_vsl = v
    // El clic del anuncio viaja con el formulario: así se sabe de quién es aunque la visita no se haya podido guardar.
    var attrs = currentAttrs()
    CLICS.forEach(function (k) {
      if (attrs[k]) out[k] = attrs[k]
    })
    return out
  }
  function tipoDestino(u) {
    var h = u.hostname
    if (/(^|\.)typeform\.com$/.test(h)) return 'formulario'
    if (/(^|\.)calendly\.com$/.test(h)) return 'agenda'
    if (/^(wa\.me|api\.whatsapp\.com)$/.test(h)) return 'whatsapp'
    if (/\/widget\/(bookings?|group)\//.test(u.pathname)) return 'agenda'
    if (esFormulario(u)) return 'formulario'
    if (/\/([a-z]+-)?agenda(\/|$)/.test(u.pathname)) return 'agenda'
    if (/\/vsl(\/|$)/.test(u.pathname)) return 'video'
    return ''
  }
  // Calendly también devuelve los UTM: se añaden solo si el enlace no trae los suyos.
  function conCalendly(u) {
    if (!u.searchParams.has('salesforce_uuid')) u.searchParams.set('salesforce_uuid', anonId())
    if (!u.searchParams.has('utm_source')) {
      var attrs = currentAttrs()
      ATTR_KEYS.slice(0, 5).forEach(function (k) {
        if (attrs[k] && !u.searchParams.has(k)) u.searchParams.set(k, attrs[k])
      })
    }
    return u.toString()
  }
  // Formularios de la app y formularios, encuestas y calendarios de GoHighLevel.
  function esFormulario(u) {
    return (
      /\/widget\/(form|survey|quiz|bookings?|group)\//.test(u.pathname) ||
      (u.origin === APP_ORIGIN && /^\/[^/]+\/f\//.test(u.pathname))
    )
  }
  function conGopId(u) {
    var attrs = currentAttrs()
    if (!u.searchParams.has('gop_id')) u.searchParams.set('gop_id', anonId())
    ATTR_KEYS.forEach(function (k) {
      if (attrs[k] && !u.searchParams.has(k)) u.searchParams.set(k, attrs[k])
    })
    return u.toString()
  }
  // Dirección con el identificador puesto, o '' si no es un formulario ni una agenda o ya lo lleva.
  function marcada(href) {
    var u = new URL(href, window.location.href)
    var calendly = /(^|\.)calendly\.com$/.test(u.hostname)
    if (calendly ? u.searchParams.has('salesforce_uuid') : !esFormulario(u) || u.searchParams.has('gop_id')) return ''
    return calendly ? conCalendly(u) : conGopId(u)
  }

  function onClick(ev) {
    try {
      var a = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null
      if (!a) return
      var u = new URL(a.getAttribute('href'), window.location.href)
      var tipo = tipoDestino(u)
      if (!tipo) return
      if (/(^|\.)typeform\.com$/.test(u.hostname)) {
        var hash = new URLSearchParams(u.hash.slice(1))
        var extra = ocultos()
        for (var k in extra) hash.set(k, extra[k])
        u.hash = hash.toString()
        a.setAttribute('href', u.toString())
      } else {
        var nueva = marcada(u.toString())
        if (nueva) a.setAttribute('href', nueva)
      }
      send('cta_click', {
        cta: String(a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60),
        tipo: tipo,
        destino: (u.hostname + u.pathname).slice(0, 200),
      })
    } catch (e) {
      // Nunca interferir con el clic de la página anfitriona.
    }
  }
  try {
    document.addEventListener('click', onClick, true)
  } catch (e) {
    // Navegador sin esta API: se mantiene el tracking de páginas.
  }
  // Los Typeform incrustados (data-tf-live / data-tf-widget) no tienen enlace que pulsar: los campos
  // ocultos van en data-tf-hidden y hay que ponerlos antes de que el embed se inicie. Sin tocar el
  // código de la web anfitriona; se respetan los campos que la página ya hubiera puesto.
  function marcarEmbeds() {
    try {
      var els = document.querySelectorAll('[data-tf-live],[data-tf-widget]')
      for (var i = 0; i < els.length; i++) {
        var actual = els[i].getAttribute('data-tf-hidden') || ''
        var nuevos = actual ? [actual] : []
        var extra = ocultos()
        for (var k in extra) {
          if ((',' + actual).indexOf(',' + k + '=') === -1) nuevos.push(k + '=' + String(extra[k]).replace(/,/g, '%2C'))
        }
        var valor = nuevos.join(',')
        if (valor !== actual) els[i].setAttribute('data-tf-hidden', valor)
      }
      // Agendas y formularios incrustados: se cambia la dirección en cuanto aparecen, antes de que carguen.
      var marcos = document.querySelectorAll('iframe[src],[data-url*="calendly.com"]')
      for (var j = 0; j < marcos.length; j++) {
        var attr = marcos[j].tagName === 'IFRAME' ? 'src' : 'data-url'
        var original = marcos[j].getAttribute(attr) || ''
        var destino = /calendly\.com|\/widget\/|\/f\//.test(original) ? marcada(original) : ''
        if (destino) marcos[j].setAttribute(attr, destino)
      }
      // Cualquier formulario de la página con un campo oculto gop_id lo recibe relleno.
      var campos = document.querySelectorAll('input[name="gop_id"]')
      for (var c = 0; c < campos.length; c++) if (!campos[c].value) campos[c].value = anonId()
    } catch (e) {
      // Nunca interferir con la página anfitriona.
    }
  }
  marcarEmbeds()
  try {
    new MutationObserver(marcarEmbeds).observe(document.documentElement, { childList: true, subtree: true })
  } catch (e) {
    // Navegador sin esta API: quedan marcados los embeds ya presentes.
  }
  // El reproductor del VSL (iframe de la app) anuncia su visor anónimo.
  window.addEventListener('message', function (e) {
    var d = e.data
    if (e.origin !== APP_ORIGIN || !d || d.__tccvsl !== 'ready' || typeof d.anonId !== 'string') return
    try {
      localStorage.setItem(VSL_KEY, d.anonId.slice(0, 128))
    } catch (err) {
      // Sin storage: el vídeo no se podrá unir al formulario en esta visita.
    }
    // El formulario puede haberse iniciado antes que el reproductor: se anota el visor en la visita
    // para que el webhook lo encuentre aunque la respuesta llegue sin gop_vsl.
    if (!visorAnotado) {
      visorAnotado = true
      send('vsl_viewer', { vsl: d.anonId.slice(0, 128) })
      marcarEmbeds()
    }
  })

  // ---- Auto-track: page_view en carga y en navegación SPA (history API) ----
  var lastPath = window.location.pathname + window.location.search
  send('page_view')
  var wrap = function (name) {
    var original = history[name]
    history[name] = function () {
      var result = original.apply(this, arguments)
      var path = window.location.pathname + window.location.search
      if (path !== lastPath) {
        lastPath = path
        send('page_view')
      }
      return result
    }
  }
  wrap('pushState')
  wrap('replaceState')
  window.addEventListener('popstate', function () {
    var path = window.location.pathname + window.location.search
    if (path !== lastPath) {
      lastPath = path
      send('page_view')
    }
  })
})()
`
