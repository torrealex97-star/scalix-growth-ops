# Conversiones desde la app (Meta, TikTok, Google Ads)

La app puede ser la **única fuente** de las conversiones que se envían a las plataformas de anuncios, servidor a
servidor, con los datos personales hasheados (SHA-256). Está construida y **apagada por defecto**: no sale nada
hasta que alguien la enciende a propósito.

## Qué hay

| Pieza | Fichero |
|---|---|
| Catálogo de eventos internos y su nombre en cada plataforma (estándar o personalizado) | `lib/conversiones/catalogo.ts` |
| Normalización y hash de correo, teléfono (E.164) e identificador propio | `lib/conversiones/identidad.ts` |
| Constructor y emisor de TikTok Events API | `lib/conversiones/tiktok.ts` |
| Constructor y emisor de Google Ads (subida de conversiones de clic) | `lib/conversiones/google-ads.ts` |
| Meta (Conversions API) | `lib/meta/capi.ts` (ya existía; ahora admite nombre libre y `custom_data`) |
| Configuración por destino, apagada por defecto | `lib/conversiones/config.ts` |
| Despachador único: un evento del negocio → todas las plataformas activas | `lib/conversiones/despacho.ts` |
| Identidad de un contacto (datos + último clic de su visita) | `lib/conversiones/contacto.ts` |
| Estado y envío de prueba (admin) | `app/api/[tenant]/evergreen/settings/integraciones/conversiones/route.ts` |

## Eventos del negocio

| Evento interno | Meta | TikTok | Google Ads | Lleva valor |
|---|---|---|---|---|
| `lead` | Lead (estándar) | SubmitForm (estándar) | acción de conversión | no |
| `lead_cualificado` | LeadCualificado (personalizado) | LeadCualificado (personalizado) | acción de conversión | no |
| `agenda` | Schedule (estándar) | Schedule (personalizado) | acción de conversión | no |
| `asistencia` | LlamadaAsistida (personalizado) | LlamadaAsistida (personalizado) | acción de conversión | no |
| `oferta` | OfertaPresentada (personalizado) | OfertaPresentada (personalizado) | acción de conversión | no |
| `venta` | Purchase (estándar) | CompletePayment (estándar) | acción de conversión | **sí: cobrado, bruto** |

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
2. Rellena las claves de cada plataforma en *Configuración → Integraciones* (Meta ya está; TikTok y Google Ads
   tienen su ficha) y, para Google Ads, el ID de la acción de conversión de cada evento.
3. **Envío de prueba** por plataforma (`POST …/integraciones/conversiones`) y comprobación en su herramienta de
   eventos de prueba.
4. Decide la política de consentimiento (`CONVERSIONES_CONSENTIMIENTO`): `exigir` (por defecto) o `asumir`. La
   web **no registra hoy el consentimiento** (`canonical_events.consent_snapshot` está vacío), así que con `exigir`
   no saldría nada. Es una decisión legal de la empresa (RGPD), no técnica.
5. Enciende el interruptor de cada plataforma y, por último, `CONVERSIONES_ACTIVAS`.

## Lo que NO está hecho (esta fase solo deja el motor listo)

- **Los disparadores**: nada llama todavía al despachador desde los flujos de negocio (formulario de Typeform, cita de
  Calendly, marca de asistencia, primer cobro confirmado). Se conectan en una fase posterior, evento a evento, y
  siempre después del paso 1. El primero natural es la `venta` desde el primer cobro confirmado
  (`collections.is_confirmed`), con `resolverIdentidadContacto` para el correo, teléfono y último clic.
- **Captura del consentimiento** en la web (hoy vacío).
- **Reintentos**: un envío fallido queda en `delivery_attempts` con `status = failed`; no hay reintento automático.
- **Retractaciones** (reembolsos) en Google Ads.

## A verificar en el primer envío de prueba real

No se han podido probar contra las plataformas desde aquí; los pasos de prueba existen justo para esto:

- TikTok: el formato exacto del teléfono hasheado (E.164 con «+») y que los eventos personalizados
  (`Schedule`, `LeadCualificado`…) se aceptan en «Test Events».
- Google Ads: la versión de la API por defecto (`v21`; configurable con `GOOGLE_ADS_API_VERSION`), el nivel del
  developer token y que las acciones de conversión sean de tipo «importar conversiones de clic».
- Meta: que `Schedule`, `Purchase` y los personalizados lleguen a «Probar eventos» con el código TEST.
