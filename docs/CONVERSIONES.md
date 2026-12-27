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

| Evento             | Fuente                                                          | Notas                                                                  |
| ------------------ | --------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `lead`             | evento canónico `typeform.formulario.enviado` con contacto      | uno por envío del formulario                                           |
| `agenda`           | `appointments` creada y no cancelada                            | se excluyen las pruebas (utm `xxxxx`)                                  |
| `asistencia`       | `appointments.status = 'show'`                                  | la marca el closer                                                     |
| `venta`            | **primer** cobro confirmado (`collections`) de una venta activa | valor = lo cobrado bruto, en moneda base; una reserva abierta no envía |
| `lead_cualificado` | el mismo envío que `lead`, si la persona encaja                 | respuestas guardadas en la ficha del contacto                          |
| `oferta`           | **sin fuente**                                                  | nadie la marca en la app                                               |

Los contactos de prueba (atribución `xxxxx`) nunca se envían. El barrido solo mira los últimos 7 días.

## Varios píxeles o cuentas

`CONVERSIONES_DESTINOS_EXTRA` (JSON, cifrado) añade más destinos a los principales. Cada evento sale a todos, con el
mismo `event_id`; un destino que falla no afecta a los demás y solo él se reintenta. Meta y TikTok llevan su propio
token; Google Ads reutiliza las credenciales de su ficha y cambia el cliente y las acciones de conversión. En las
pruebas se usa un solo destino (el principal, o el indicado), porque un código TEST pertenece a un píxel concreto.

## De quién se avisa: solo cualificados (por defecto)

Una plataforma busca a más personas como las que se le cuentan. Por eso `CONVERSIONES_PERFIL` vale `cualificados` salvo
que alguien escriba `todos`. La lógica está en `lib/conversiones/perfil.ts`:

- **Encaja** = la regla de las métricas (`evaluarCualificacion`) sobre `contacts.qualification.respuestas`. No hay otra.
- El closer solo resta (`no_cualificado` u oferta marcada como no presentada) o decide donde el formulario no preguntó
  (oferta presentada, marcada por él). Una oferta supuesta no aprueba a nadie.
- **Sin dato no se avisa.** Si la lectura falla, tampoco: esos avisos esperan a la próxima pasada.
- Afecta a lead, agenda y asistencia. La **venta sale siempre**: quien paga es a quien se busca.
- Con el filtro puesto el evento es `LeadCualificado`; el `Lead` a secas no sale. **La campaña debe optimizar por
  `LeadCualificado`** (en Meta, creando una conversión personalizada con ese evento).
- `CONVERSIONES_PASOS_APAGADOS` (lista separada por comas) apaga pasos sueltos para todas las plataformas.
- Los otros dos caminos hacia Meta respetan el filtro: el envío inmediato desde la web no manda `Lead` ni `Schedule`, y
  el código de la web lleva `data-meta-avisos="visitas"`, con lo que el píxel solo recibe páginas vistas. Un código pegado
  antes de esto hay que volver a copiarlo.
- **La app no controla otros píxeles.** Un `Lead` lanzado por la landing, GoHighLevel, Calendly o Typeform sigue llegando.

Volumen: Meta aprende mejor con unas 50 conversiones por semana y conjunto de anuncios. El panel «Solo leads
cualificados» cuenta cuántas encajan en 30 días para decidirlo con el número delante.

## Lo que NO está hecho

- **Captura del consentimiento** en la web (hoy `consent_snapshot` está vacío): con la política `exigir` no sale nada.
- **Disparador de `oferta`**: el closer casi nunca la marca y suponerla enviaría avisos falsos.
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

**Integraciones → Tracking y atribución** (`/{tenant}/settings/integraciones/tracking`). Es un mapa: de dónde llegan los
datos → qué se mide → a quién se avisa. Arriba, una frase con el estado y **un solo** siguiente paso (`diagnostico()` en
`lib/tracking/sitios.ts`). Cada pieza abre sus ajustes en un panel lateral, sin salir:

- **Webs**: encender, dominios, código para pegar y «Comprobar». Se guarda solo el dominio: el navegador manda el origen
  sin ruta, y un dominio con `/pagina` no cuenta nada. Si el dominio ya lo mide otra web, sale «Repetida».
- **Otra herramienta**: `TRACKING_INGEST_KEY`, opcional, para enviar eventos con `POST …/tracking/events` y
  `Authorization: Bearer <clave>`. Se genera en el navegador, se guarda cifrada y no se vuelve a mostrar.
- **Envío a tus anuncios**: interruptor general, permiso y «Enviar ahora».
- **Meta, TikTok y Google Ads**: conexión, interruptor y prueba.
- **Audiencias**: interruptor y el ID de cada lista.
- **Qué se avisa** (tabla): un interruptor por paso y el acceso a «Solo leads cualificados».

Coste: una lectura de cada fuente al abrir, sin polling, cancelada al salir. Los totales de 7 días se cuentan en la base
(`head`), sin descargar filas. El recuento de quién encaja lee respuestas: solo se pide al abrir su panel.
