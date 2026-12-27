# Conversiones desde la app (Meta, TikTok, Google Ads)

La app puede ser la **única fuente** de las conversiones que se envían a las plataformas de anuncios, servidor a
servidor, con los datos personales hasheados (SHA-256). Está construida y **apagada por defecto**: no sale nada
hasta que alguien la enciende a propósito.

## Qué hay

| Pieza                                                                                  | Fichero                                                                    |
| -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Catálogo de eventos internos y su nombre en cada plataforma (estándar o personalizado) | `lib/conversiones/catalogo.ts`                                             |
| Normalización y hash de correo, teléfono (E.164) e identificador propio                | `lib/conversiones/identidad.ts`                                            |
| Constructor y emisor de TikTok Events API                                              | `lib/conversiones/tiktok.ts`                                               |
| Constructor y emisor de Google Ads (subida de conversiones de clic)                    | `lib/conversiones/google-ads.ts`                                           |
| Meta (Conversions API)                                                                 | `lib/meta/capi.ts` (ya existía; ahora admite nombre libre y `custom_data`) |
| Configuración por destino, apagada por defecto                                         | `lib/conversiones/config.ts`                                               |
| Despachador único: un evento del negocio → todas las plataformas activas               | `lib/conversiones/despacho.ts`                                             |
| Identidad de un contacto (datos + último clic de su visita)                            | `lib/conversiones/contacto.ts`                                             |
| Estado y envío de prueba (admin)                                                       | `app/api/[tenant]/evergreen/settings/integraciones/conversiones/route.ts`  |

## Eventos del negocio

| Evento interno     | Meta                             | TikTok                           | Google Ads           | Lleva valor            |
| ------------------ | -------------------------------- | -------------------------------- | -------------------- | ---------------------- |
| `lead`             | Lead (estándar)                  | SubmitForm (estándar)            | acción de conversión | no                     |
| `lead_cualificado` | LeadCualificado (personalizado)  | LeadCualificado (personalizado)  | acción de conversión | no                     |
| `agenda`           | Schedule (estándar)              | Schedule (personalizado)         | acción de conversión | no                     |
| `asistencia`       | LlamadaAsistida (personalizado)  | LlamadaAsistida (personalizado)  | acción de conversión | no                     |
| `oferta`           | OfertaPresentada (personalizado) | OfertaPresentada (personalizado) | acción de conversión | no                     |
| `venta`            | Purchase (estándar)              | CompletePayment (estándar)       | acción de conversión | **sí: cobrado, bruto** |

Un evento personalizado libre (`nombrePersonalizado`) se envía tal cual a Meta y TikTok. Google Ads no admite nombre
libre: lo que identifica qué se mide es la **acción de conversión** (su ID numérico se configura por evento).

## Reglas que el motor impone (no son configurables)

- **Dinero** (`docs/MONEY.md`): solo la `venta` lleva valor, y es lo **cobrado bruto** (D5), con moneda ISO. Sin
  importe y moneda válidos no se envía (un hueco no es un cero). Una **reserva abierta no es compra** (D8). El valor
  nunca se calcula ni se estima aquí. Los reembolsos no se retiran en las plataformas (Meta y TikTok no tienen
  retractación; Google Ads sí, pendiente).
- **Un solo emisor**: con `CONVERSIONES_ACTIVAS` apagado no sale nada.
- **Deduplicación**: el `event_id` es determinista (`<evento>_<id interno>`); Google Ads lo recibe como `orderId`.
- **Antigüedad**: Meta y TikTok no admiten eventos de más de 7 días; se omiten, no se envían mal.
- **Señal mínima**: sin correo, teléfono ni clic de la plataforma, el evento se omite.
- **Un fallo no arrastra a los demás**: cada plataforma es independiente y el despachador nunca lanza.
- **Prueba**: con `prueba`, Meta y TikTok exigen un código TEST y Google Ads solo valida (`validateOnly`); no se
  registra en `delivery_attempts`.

## Activación (en este orden)

1. **Desactiva el envío de eventos de otros emisores** (p. ej. la integración de Facebook/TikTok de GoHighLevel)
   para los eventos que va a enviar la app. Dos emisores duplican las conversiones.
2. Rellena las claves de cada plataforma en _Configuración → Integraciones_ (Meta ya está; TikTok y Google Ads
   tienen su ficha) y, para Google Ads, el ID de la acción de conversión de cada evento.
3. **Envío de prueba** por plataforma (`POST …/integraciones/conversiones`) y comprobación en su herramienta de
   eventos de prueba.
4. Decide la política de consentimiento (`CONVERSIONES_CONSENTIMIENTO`): `exigir` (por defecto) o `asumir`. La
   web **no registra hoy el consentimiento** (`canonical_events.consent_snapshot` está vacío), así que con `exigir`
   no saldría nada. Es una decisión legal de la empresa (RGPD), no técnica.
5. Enciende el interruptor de cada plataforma y, por último, `CONVERSIONES_ACTIVAS`.

## Disparadores: el barrido (fase E2)

Los eventos NO se disparan desde dentro de los flujos de cobro, citas o formularios: esos son código de dinero y de
ingesta con muchas rutas de entrada, y engancharse a todas multiplica el riesgo de duplicar o de romper un cobro. Un
**barrido** (`lib/conversiones/barrido.ts`, cron diario `cron/conversiones` a las 22:00 UTC y botón «Ejecutar el
barrido» en la ficha) lee el estado ya confirmado y envía lo que falta. Es **idempotente**: la tabla
`conversion_envios` guarda una fila por hecho × plataforma × píxel/cuenta, no reenvía lo enviado, reintenta los
fallos hasta 5 veces y anota las omisiones definitivas (más de 7 días, consentimiento denegado). Coste: los eventos
salen con hasta un día de retraso (Meta y TikTok admiten 7).

| Evento             | Fuente                                                                                                                       | Notas                                                                         |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `lead`             | evento canónico `typeform.formulario.enviado` con contacto o, si no lo hay, el contacto del CRM (GHL, Calendly, alta manual) | un lead por contacto y por envío de formulario; el CRM es la fuente de verdad |
| `agenda`           | `appointments` creada y no cancelada                                                                                         | se excluyen las pruebas (utm `xxxxx`)                                         |
| `asistencia`       | `appointments.status = 'show'`                                                                                               | la marca el closer                                                            |
| `venta`            | **primer** cobro confirmado (`collections`) de una venta activa                                                              | valor = lo cobrado bruto, en moneda base; una reserva abierta no envía        |
| `lead_cualificado` | **sin fuente**                                                                                                               | el resultado del formulario no se guarda en ningún sitio                      |
| `oferta`           | **sin fuente**                                                                                                               | nadie la marca en la app                                                      |

Los contactos de prueba (atribución `xxxxx`) nunca se envían. El barrido solo mira los últimos 7 días. Cuando `CONVERSIONES_ACTIVAS` está encendido, es el único emisor hacia Meta: la ingesta del píxel deja de mandar Lead/Schedule a la CAPI y el Pixel del navegador solo refleja `PageView`, para que Meta y el CRM cuenten los mismos leads y citas.

## Varios píxeles o cuentas

`CONVERSIONES_DESTINOS_EXTRA` (JSON, cifrado) añade más destinos a los principales. Cada evento sale a todos, con el
mismo `event_id`; un destino que falla no afecta a los demás y solo él se reintenta. Meta y TikTok llevan su propio
token; Google Ads reutiliza las credenciales de su ficha y cambia el cliente y las acciones de conversión. En las
pruebas se usa un solo destino (el principal, o el indicado), porque un código TEST pertenece a un píxel concreto.

## Dónde se maneja

Configuración → Integraciones → **Conversiones desde la app**: estado de cada plataforma (qué claves faltan, envíos
de los últimos 7 días), envío de prueba por plataforma y evento, y el botón del barrido. Las claves de cada
plataforma están en sus propias fichas (Meta, TikTok, Google Ads).

## Lo que NO está hecho

- **Captura del consentimiento** en la web (hoy `consent_snapshot` está vacío): con la política `exigir` no sale nada.
- **Disparadores de `lead_cualificado` y `oferta`**: falta guardar el dato en la app.
- **Tiempo real**: el barrido es diario; un disparo inmediato exigiría tocar los flujos de dinero.
- **Retractaciones** (reembolsos) en Google Ads.

## A verificar en el primer envío de prueba real

No se han podido probar contra las plataformas desde aquí; los pasos de prueba existen justo para esto:

- TikTok: el formato exacto del teléfono hasheado (E.164 con «+») y que los eventos personalizados
  (`Schedule`, `LeadCualificado`…) se aceptan en «Test Events».
- Google Ads: la versión de la API por defecto (`v21`; configurable con `GOOGLE_ADS_API_VERSION`), el nivel del
  developer token y que las acciones de conversión sean de tipo «importar conversiones de clic».
- Meta: que `Schedule`, `Purchase` y los personalizados lleguen a «Probar eventos» con el código TEST.

## Audiencias personalizadas (fase F)

La app también puede **mantener listas de clientes** en Meta y Google Ads (altas y bajas), apagada por defecto.

- Segmentos (`lib/audiencias/segmentos.ts`): `compradoras` (venta activa; una reserva sin completar no cuenta),
  `asistieron_sin_comprar`, `leads_sin_agenda` (formulario en 60 días y sin cita) y `no_show_sin_recuperar`.
  Los contactos de prueba (utm `xxxxx`) quedan fuera.
- Activación: `AUDIENCIAS_ACTIVAS=1` y `AUDIENCIAS_DESTINOS` con el id de cada audiencia, p. ej.
  `{"compradoras":{"meta":"<id>","google_ads":"<id de la lista>"}}`. Solo se escribe en esas audiencias, nunca en
  otras. Las listas se crean antes en cada plataforma (Meta: audiencia personalizada de lista de clientes; Google:
  lista de Customer Match). Credenciales de Google: las mismas `GOOGLE_ADS_*` de las conversiones.
- Consentimiento: las **altas** siguen `CONVERSIONES_CONSENTIMIENTO` (por defecto `exigir`; como la web aún no lo
  registra, no sube a nadie hasta decidirlo). Las **bajas** nunca lo exigen.
- Seguridad: un segmento mal leído se salta (un hueco no es una lista vacía); una baja de más de la mitad de una
  lista de 20+ se bloquea; el estado (`audiencia_miembros`) solo se anota tras confirmar el envío.
- Cron `cron/audiencias`, diario 22:30. Meta admite hasta 10.000 usuarios por petición; en Google, altas y bajas van
  en trabajos distintos. **TikTok no está implementado** (exige subir un fichero y un tamaño mínimo de audiencia).

## Dónde se configura todo (pantalla única)

Todo el tracking y la atribución se gestiona en **Integraciones → Tracking y atribución**
(`/{tenant}/settings/integraciones/tracking`), con un semáforo arriba y cuatro bloques:

1. **Píxel de tus páginas** (antes en Data Health): sitios, snippet `tracker.js` y eventos de las últimas 24 h.
   Usa una clave **pública** del sitio (`data-site`); no necesita ningún secreto.
2. **Meta, TikTok y Google Ads**: estado real, envío de prueba y barrido manual (`ConversionesPanel`). Cada
   plataforma enlaza a su ficha con `/settings/integraciones?abrir=<meta|tiktok|google_ads|conversiones>`.
3. **Audiencias**: interruptor `AUDIENCIAS_ACTIVAS` y el ID de la audiencia de cada segmento (`AUDIENCIAS_DESTINOS`,
   JSON que escribe la pantalla y valida con las mismas reglas que el sincronizador). Estado por lista leído de
   `audiencia_miembros` con conteos `head`, última sincronización y «Sincronizar ahora».
   GET `/api/{tenant}/evergreen/settings/integraciones/audiencias` (solo lectura, admin/director).
4. **Clave de servidor (`TRACKING_INGEST_KEY`) — opcional**: solo para herramientas externas (n8n, Make, un
   servidor propio) que envían eventos con `POST /api/{tenant}/evergreen/tracking/events` y
   `Authorization: Bearer <clave>`. Se genera en el navegador, se guarda cifrada y no se vuelve a mostrar.
   El endpoint acepta la clave guardada **por subcuenta** o, como respaldo, la variable de entorno
   (antes solo miraba el entorno: una clave guardada en la app nunca autenticaba nada).

Coste: la pantalla hace una lectura de cada fuente al abrirse (sitios, conversiones, ajustes y audiencias), sin
polling; las peticiones se cancelan al salir. Data Health conserva únicamente un enlace a esta pantalla.
