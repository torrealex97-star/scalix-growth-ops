# Conversaciones y agente de IA de setting

Bandeja de los mensajes de tus leads (Instagram, Facebook, WhatsApp… vía GoHighLevel) y un agente de IA que cualifica por
mensaje directo. Ideas tomadas de Chatwoot (MIT): estados, ventana de mensajería, desduplicación de ecos, traspaso a humano.
No se ha copiado código; las carpetas `enterprise/` de Chatwoot (SLA, capacity, Captain) solo se miraron como idea.

## Cómo está montado

- **Entrada:** webhook `POST /api/{subcuenta}/evergreen/webhooks/ghl-mensajes` (mismo secreto `x-ghl-secret` que el de citas).
  Guarda cada mensaje de forma idempotente (`conversation_messages`, único por subcuenta + id de mensaje) y actualiza la
  conversación (`conversations`). Auditoría en `conversation_events`. La conversación se enlaza a su contacto de GHL: usa
  el nombre/email/teléfono del payload o, si falta el nombre, lee la ficha `GET /contacts/{id}`; crea o resuelve el contacto con
  `contacts_get_or_create` y completa un nombre hueco. Si la ficha no se puede leer, guarda el mensaje igual sin inventar
  un contacto.
- **Pantalla:** Conversaciones (menú, junto a Setting AI): lista por estado, hilo, resolver/aplazar/reabrir, responder,
  borradores del agente y métricas. Lecturas por RLS; toda escritura pasa por rutas del servidor.
- **Estados:** `abierta`, `pendiente` (la atiende la IA), `aplazada`, `resuelta`. El traspaso a humano es `pendiente → abierta`.
- **Ventana:** la IA responde solo dentro de 24 h desde el último mensaje del lead (Instagram/Facebook). Nunca se escribe en
  frío. TikTok: la API de mensajería de TikTok Business no está disponible en el EEE; solo lectura vía GHL.
- **Agente:** tras un mensaje entrante NUEVO el webhook lanza `procesarMensajeEntrante` en segundo plano. Orden: ¿puede actuar?
  (`decidirAgente`) → ¿ya procesado? → ¿señal de traspaso? (`evaluarTraspaso`) → redactar con la IA de la subcuenta →
  `validarBorrador` → borrador para aprobar o envío autónomo. La IA solo REDACTA; decide el código.

## Reglas duras (no negociables, probadas)

- **Apagado por defecto.** Sin configuración con `activo: true` no hace nada ni llama a la IA.
- **Autónomo** solo si la subcuenta lo permite Y la conversación está en autónomo; si no, siempre borrador.
- Se calla si una persona respondió, tras 2 mensajes seguidos sin respuesta del lead, al llegar al tope diario o fuera de horario.
- Traspaso inmediato por señales: pide una persona o pregunta si es un bot, enfado, STOP/baja (además etiqueta `no-contactar`),
  precio/financiación/condiciones, intención de compra alta, datos de pago o personales, baja confianza.
- El texto del modelo se rechaza (→ traspaso) si trae precios o condiciones, datos de pago, un enlace distinto del de agenda,
  afirma ser una persona, está vacío, pide `TRASPASO` o es demasiado largo. El borrador editado por una persona se re-valida.
- Nunca toca ventas, cobros ni comisiones (`docs/MONEY.md`).
- Fallo de IA, validación o envío → pasa a una persona y se anota; nunca se reintenta a ciegas.
- El eco que GHL devuelve de un envío de la IA se guarda como mensaje de la IA (no como respuesta humana).

## Análisis diario de conversaciones reales (pestaña Análisis)

Sustituye a la antigua pestaña Entrenamiento; el simulador sigue disponible dentro de **Agente de IA › Simulador y entrenamiento**.
El cron `/api/_/evergreen/cron/conversaciones-analisis` (10:00 UTC) lee las conversaciones con mensajes del lead en las
últimas 24 h de cada subcuenta (los últimos 80 mensajes de cada hilo), independientemente de que el agente esté encendido o
de que atienda un setter humano, y pide a la IA de la subcuenta un JSON con: si la persona es el perfil y por qué, si
agenda y por qué, la fase, un resumen y una recomendación. Se guarda una fila por conversación y día de Madrid en
`conversation_analyses` (migración `20261218100000_conversaciones_analisis.sql`, pendiente de aplicar en producción). El
botón «Analizar ahora» (POST de la misma ruta con sesión de `admin`/`director`) analiza solo la subcuenta de la URL y
hasta 12 conversaciones por pasada; si quedan pendientes, se pueden analizar en la siguiente pasada o pulsando otra vez.
Sin IA conectada en la subcuenta no se llama al modelo. La pantalla resume: perfil sí/no/duda, de los perfiles cuántos
agendan, motivos para agendar y para no agendar, y desglose por setter humano y canal.

**Setter humano:** la importación de GHL lee el usuario asignado de cada conversación (`assignedTo`) y el nombre de los
usuarios de la subcuenta (`GET /users/`), y los guarda en `conversations.assignee_external_id` / `assignee_name`.
El webhook de mensajes hace lo mismo al guardar: saca el id de `assignedTo` (o de `assignedToUserId`, `assignedUserId` o
`userId` del mensaje) y resuelve el nombre solo si la conversación nace o cambia de asignado; en los ecos de la IA no se
usa `userId` (sería la cuenta que envía). Si el nombre no se puede resolver se guarda el id, nunca un nombre inventado.
Es independiente de `assignee_id`, que es el responsable interno de la app. Sin asignación en GHL sale «Sin asignar».

## Personalidades del bot

En **Agente de IA › Personalidad del bot** hay cuatro presets editables: Setter academia, Setter colaboración,
Setter consultivo y Setter directo. Aplicar uno cambia solo `tono` e `instrucciones` del guion y conserva los datos del
negocio (oferta, avatar, enlace, hechos, pasos, objeciones…). Después se edita y se guarda como cualquier guion; las
reglas duras no cambian.

## Guion editable por subcuenta

Cada subcuenta escribe o pega su guion de setting en **Agente de IA › Guion del agente** (texto completo, hasta 20.000
caracteres). Lo lee el agente real: se inserta en el prompt **antes** de las reglas duras, que no son editables y
mandan siempre; `validarBorrador` no cambia, así que un guion que ordene dar precios o enlaces ajenos no consigue que se
envíen. Sin guion propio el agente usa los campos estructurados de arriba, como antes.

- **Plantilla base**: «Cargar plantilla» genera el texto en el navegador con los datos de esa misma subcuenta
  (negocio, oferta, cliente ideal, tono, enlace de agenda, hechos y llamada). No contiene datos de ningún negocio: lo que
  falta queda como `[COMPLETAR: …]`. Es un recorrido en 6 etapas (apertura, valor con curiosidad, permiso, tres
  preguntas de cualificación, puente, llamada reservada) con una pregunta por mensaje.
- **Puerta de activación**: con marcadores `[COMPLETAR: …]` sin resolver no se puede activar el agente (la ruta responde
  409 con la lista) y, si ya estaba activo, calla (`guion_incompleto`) en vez de hablar con un guion a medias.
- **Versiones**: se conservan las 10 últimas por subcuenta, una activa; guardar numera de forma atómica en BD y
  «Restaurar» crea una versión nueva con el texto antiguo (no reescribe el historial). Cada guardado deja un evento en
  `audit_logs` (`conversaciones_guion`).
- **Avisos al editar** (no bloquean): enlaces (solo se puede enviar el de agenda), precios o condiciones (el agente no
  los da y traspasa) y claves o contraseñas pegadas (el texto llega al modelo).
- **Entrenamiento** usa el mismo guion: el prompt base inicial es el guion activo de la subcuenta y «Aplicar al agente»
  lo guarda como versión nueva. Lo que antes vivía solo en `localStorage` se ofrece una vez para importarlo, con
  confirmación. El simulador se abre dentro de **Agente de IA** (pestaña plegable «Simulador y entrenamiento»). La semilla de ejemplo ya no ordena ocultar que es una IA: si preguntan si es una persona o un bot, ni se
  afirma ni se niega y pasa a una persona.
- Permisos: leer y escribir el guion es solo de `admin` y `director`; la lectura por RLS abarca a los roles de gestión.
  Si falla la LECTURA del guion en el orquestador, no se responde a ciegas (`error`).

## Activarlo (paso a paso)

Todo se hace desde **Conversaciones › Agente de IA** (solo admin/director); la pantalla dice qué paso toca:

1. **Conexión** (asistente de 4 pasos): token y Location ID de GHL → «Comprobar permisos» (solo verifica LECTURA de
   conversaciones) → contraseña del webhook (la misma `GHL_WEBHOOK_SECRET` que usa el webhook de citas; generarla de nuevo
   pide confirmación) → workflow de GHL con Custom Webhook. El estado sale de `GET …/conversaciones/agente/conexion`
   (nunca devuelve secretos) y, mientras se espera el primer mensaje, la pantalla lo consulta cada 5 s durante 5 min.
   Si GHL llama con el cuerpo incompleto, se guarda UN diagnóstico con los NOMBRES de los campos que faltan (nunca sus
   valores) y se enseña en el paso 4 (`conversaciones_ghl_diagnostico` en `integration_settings`).
2. **Prompt y guion**: instrucciones libres (≤4000 caracteres), **información de la empresa** (≤6000; son DATOS que el agente
   consulta, separados del comportamiento; sin precios, y como viaja en cada conversación cuanto más larga más caro sale
   cada mensaje), **temas prohibidos** (≤20, ≤80 caracteres cada uno), preguntas, objeciones, hechos, tono, negocio y enlace
   de agenda https. Los temas prohibidos van al prompt Y `validarBorrador` los comprueba en el texto del modelo (sin
   mayúsculas ni tildes, desde el inicio de palabra: «precio» atrapa «precios» pero no «aprecio»): si aparece uno, la
   respuesta se descarta y la conversación pasa a una persona. La auditoría guarda de la información de la empresa solo el
   tamaño. Se guarda con historial de versiones de las instrucciones (en `audit_logs`, entidad
   `conversaciones_agente`, últimas 10 distintas). Las **reglas duras mandan siempre**: las instrucciones se insertan antes
   de ellas y, aunque pidieran saltárselas, `validarBorrador` rechaza el texto del modelo.
3. **Encender** con el selector de tres modos (Apagado / Borrador / Autónomo; `PATCH …/conversaciones/agente {modo}`):
   - Los tres modos son una vista de tres interruptores (`activo`, `permitirAutonomo`, `modoNuevas`); el único puente es
     `modoDeConfig`/`configConModo` de `lib/conversaciones/config.ts`. Encender se bloquea hasta completar la conexión y el
     guion; apagar siempre se puede (también desde la píldora de la cabecera de Conversaciones).
   - `modoNuevas` es el modo con el que NACEN las conversaciones nuevas (antes nacían siempre en `off` y encender el agente
     no hacía nada). Las que ya existen se pasan con «Aplicar a las abiertas» (`POST …/agente/aplicar-modo`): solo abiertas,
     canal con ventana de IA y dentro de ella, tope 500, con evento `modo_ia` y auditoría.
   - Autónomo pide confirmación y enseña la tasa de borradores aprobados/descartados de los últimos 30 días. Los umbrales
     (10 aprobados, ≤30 % descartados) son de TRABAJO y no bloquean.
4. Empezar siempre en **Borrador**, aprobar a mano y pasar a autónomo cuando los borradores sean buenos.

## Ajustes por canal

Cada canal donde actúa la IA (Instagram y Facebook, los de `CANALES_IA`) puede tener su propio **nombre del negocio**,
**enlace de agenda**, **tono** e **instrucciones** (`guion.canales`). Nombre, enlace y tono del canal SUSTITUYEN a los
generales; las instrucciones se AÑADEN a las generales (`Solo en Instagram: …`). Vacío = usa lo general. El enlace de canal
solo se acepta si es `https://` sin credenciales. Datos de la empresa, preguntas, objeciones, ejemplos, temas prohibidos y
reglas duras son comunes: un canal nunca relaja una regla.

El orquestador resuelve el guion con `guionParaConversacion(guion, canal, origen)`, y valida el borrador del modelo (y el
editado por una persona al aprobar) con el enlace de ESE canal: el enlace general en una conversación cuyo canal tiene otro
se traspasa a una persona por «enlace no autorizado». Un ejemplo es válido si respeta las reglas con alguno de los enlaces
del guion (`motivoEjemploEnGuion`). El KPI «enlace enviado» cuenta cualquiera de los enlaces (`enlacesDelGuion`).

## Ajustes por origen

Según cómo llegó la persona (`comentario`, `seguidor` o `privado`) se pueden fijar **tono** e **instrucciones**
(`guion.origenes`). Solo eso: datos, enlace y reglas duras no cambian. Precedencia del tono: origen > canal > general; las
instrucciones se acumulan (generales, canal, origen).

El origen lo declara el workflow de GHL con el campo opcional `origen` del webhook `ghl-mensajes`; se guarda al crear la
conversación como evento `origen`. **Sin origen declarado se usa el guion general: nunca se adivina.** Solo se consulta el
origen si hay ajustes por origen configurados (una lectura menos por respuesta en el resto de casos).

## Fases y ejemplos

Ejemplos de buenas respuestas por fase (apertura, cualificación, objeción, propuesta de llamada; hasta 3 por fase,
`guion.ejemplos`): lo que dice el lead y cómo contestaría el agente. Entran al prompt como estilo, longitud y estructura —
NO como datos— y antes de las reglas duras. Un ejemplo que rompa una regla dura (`validarBorrador`: precio, datos de pago,
enlace ajeno, tema prohibido…) no se guarda: la pantalla lo marca y bloquea el guardado, y `leerConfigAgente` lo descarta
igualmente.

**Desde borradores aprobados.** El botón «Buscar sugerencias» (`GET …/agente/ejemplos-sugeridos`, solo admin/director, solo
lectura, 4 lecturas acotadas por subcuenta y nunca por sondeo) propone ejemplos a partir de los últimos 60 borradores
aprobados: lo que dijo el lead y lo que se envió (con las correcciones de la persona si las hubo; los corregidos van
primero). Se anonimizan correos, teléfonos y usuarios (`anonimizar`) y se descartan los vacíos, los de más de 400
caracteres, los repetidos o ya existentes y los que rompan una regla dura con los enlaces del guion. La fase se propone
(enlace → propuesta de llamada; pega → objeción; resto → cualificación) y la persona elige dónde añadirlo. **Nunca se guardan
solos**: se añaden al editor y pasan por las mismas reglas al guardar. Ojo: un ejemplo entra al prompt de todas las
conversaciones, así que hay que revisar que no quede nada que identifique a una persona (nombres propios, por ejemplo).

## Tiempos de respuesta

Sección «Tiempos de respuesta» del Agente de IA (`retardoMinSeg` / `retardoMaxSeg` en la configuración + `horario`):

- **Retardo humano**: solo en modo Autónomo (en Borrador aprueba una persona). Se elige al azar entre mínimo y máximo (0–40 s;
  0/0 = inmediato, que es el comportamiento de antes). Se cuenta desde que llega el mensaje del lead: lo que tarda la IA se
  descuenta (`esperaAntesDeEnviar`), y nunca se supera un presupuesto de 50 s porque la respuesta corre en `after()` con
  `maxDuration` de 60 s. Esperas de minutos necesitarían un planificador (Vercel Queues/Schedules): no está hecho.
- **Re-comprobación tras esperar** (`sigueVigente`): si una persona contestó, llegó otro mensaje del lead (contestará el
  nuevo, con todo el contexto), se apagó el agente o la conversación, o no se puede comprobar, NO se envía. Se anota como
  evento `ia_descartada` con el motivo y la respuesta devuelve `silencio`.
- **Horario**: fuera de horario el agente no responde y no lo hace más tarde por su cuenta; el mensaje queda en la bandeja.

## KPIs del agente, día a día

`GET …/conversaciones/embudo?dias=7|30|90` (rol de gestión) → `lib/conversaciones/embudo.ts` (puro, probado). Día natural en
hora de Madrid. La unidad es la **persona** (`contact_id`, o la conversación si no hay contacto).

| KPI diario               | Definición                                                                                                                              |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Conversaciones iniciadas | Personas cuyo primer mensaje cae ese día                                                                                                |
| Mensajes respondidos     | Respuestas (IA / equipo) a un mensaje de un lead. Las aperturas nuestras no cuentan                                                     |
| Enlace de agenda enviado | Conversaciones distintas a las que se mandó el enlace por PRIMERA vez (mensajes salientes que lo contienen)                             |
| Agendados                | Primera cita no cancelada ni reprogramada, creada después del primer mensaje                                                            |
| Ventas                   | Primera venta que cuenta (`VENTAS_QUE_CUENTAN`, sin reservas abiertas, D8) desde el primer mensaje. Solo recuento: importes en Finanzas |

- **Origen** (privado / comentario / seguidor / apertura): el repo no tiene señal comentario→DM, así que lo declara el
  workflow de GHL con el campo opcional `origen` (`comentario`, `seguidor` o `privado`; se aceptan sinónimos). Se guarda como
  evento `origen` al crear la conversación. Sin campo se infiere por quién escribió primero (entrante → privado; saliente →
  «apertura», sin clasificar) y la pantalla lo avisa.
- **Rendimiento por publicación**: el workflow de GHL puede mandar el campo opcional `publicacion` (el enlace o el nombre
  del post/reel que comentó la persona; también `post`, `postUrl` o `post_url`). Se guarda dentro del evento `origen`, al crear
  la conversación, y es solo una ETIQUETA para agrupar: un enlace se reduce a `https://dominio/ruta` (sin credenciales,
  parámetros ni #fragmento; `http` se descarta) y un texto se limpia a una línea de ≤200 caracteres. El embudo se calcula
  por publicación con la MISMA cohorte y predicados que el total (`calcularPorPublicacion`): iniciadas, siguió, enlace,
  agendadas y ventas; las 15 con más conversaciones, y se avisa de cuántas personas no traían publicación. Sin campo no hay
  tabla (la pantalla explica qué mandar). Una persona con conversaciones de dos publicaciones cuenta en cada una.
- Los pasos del embudo NO van anidados y el % es siempre sobre las iniciadas. «% de las iniciadas» no es la «Tasa de agenda»
  canónica (agendas / leads cualificados): no se mezclan.
- Un hueco es «Sin datos», nunca 0: sin enlace de agenda configurado, o si una consulta falla, esa columna llega `null`.
- Acotado por egress: 1000 conversaciones, 20 000 mensajes y 400 contactos; si se toca un tope la respuesta trae `parcial`.
- Limitaciones conocidas: si cambias el enlace de agenda, los envíos con el enlace antiguo no se detectan; no hay tendencia
  frente al periodo anterior; el rendimiento por publicación (qué contenido genera conversaciones) necesita el id de la
  publicación en el payload comentario→DM y queda para una fase siguiente.

**Guion de texto (versionado).** Además de las instrucciones, el negocio puede escribir el guion completo como texto: se
carga la plantilla base (se rellena con «Datos para la plantilla del guion»: qué vendes, a quién y qué llamada propones) y
se completan los `[COMPLETAR: …]`. Entra al prompt ANTES de las secciones de instrucciones, datos, temas prohibidos y
ejemplos, y las reglas duras mandan siempre sobre todo ello. **Puerta de activación:** mientras el guion tenga
`[COMPLETAR: …]` sin resolver no se puede pasar a Borrador ni a Autónomo (el servidor responde 409 y la pantalla enumera
lo que falta); apagar siempre se permite.

## Pendiente de verificar con una cuenta real (no se pudo desde el desarrollo)

- Escopes del token de GHL: hace falta lectura de conversaciones y mensajes además de `conversations/message.write`.
- Que el workflow de GHL envíe el cuerpo con `conversationId, messageId, contactId, direction, messageType, body, dateAdded` (y `origen` si se quiere separar comentario / seguidor / privado). Los nombres exactos de los merge fields de GHL no están verificados: el diagnóstico del paso 4 enseña qué campos llegan de verdad.
- Que el token de GHL tenga ESCRITURA de mensajes: «Comprobar permisos» solo verifica lectura.
- Si GHL permite/rechaza enviar por «IG» fuera de las 24 h (hoy la app impone 24 h para todos).
- Que el eco saliente de GHL trae el mismo texto que se envió (así se reconoce).
- La migración `20261216100000_conversaciones_guion_versiones.sql` está aplicada en producción desde el 2026-12-17
  (dry-run con rollback, aislamiento sin membresía = 0 filas, advisors sin avisos nuevos). El aviso INFO de FK sin índice
  en `autor_user_id` es esperado: la tabla tiene como máximo 10 filas por subcuenta.
- El editor del guion y la pestaña de Entrenamiento no se han probado en un navegador con sesión real (solo código
  fuente, tipos y lint).

## Datos personales

Los mensajes son datos personales: entran en el mapa de PII. Pendiente incluir `conversation_messages` y `conversations` en el
plan de borrado de personas (`lib/privacidad/*`).

## Reparto, memoria y borrado de datos personales

- **Reparto round-robin** (`lib/conversaciones/reparto.ts`, `asignar.ts`): apagado por defecto (casilla en la configuración
  del agente). Reparte entre los setters ACTIVOS de la subcuenta (`users.role_id` → `roles.key = 'setter'` y miembro del
  tenant): gana la menor carga viva (abiertas + pendientes, tope 40), luego quien lleva más sin recibir una. Solo rellena
  huecos (`assignee_id is null`), nunca pisa una asignación humana, y deja un evento `asignacion` con `auto: true`.
  Se aplica a conversaciones atendidas por personas y a los traspasos de la IA.
- **Memoria por contacto** (`memoria.ts`, `memoria-bd.ts`): resumen en `conversations.summary` de lo que ya no cabe en el
  prompt (más de 24 turnos), actualizado cada ≥4 mensajes nuevos (evento `resumen` con la marca `hasta`), más los resúmenes
  de otras conversaciones de la misma persona. Es texto de un modelo sobre texto del lead: se limpia (sin enlaces, sin
  cabeceras de rol, sin `TRASPASO`, ≤700 car.) y entra al prompt etiquetado como DATOS. Si falla, el agente sigue sin memoria.
- **Borrado de personas**: `erase_person` borra las conversaciones del contacto (por `contact_id` y por el id de GHL, para
  las que nunca se enlazaron); mensajes, borradores y resumen caen en cascada. Ver `docs/F6-MAPA-PII.md` §1.1.

## Una sola pantalla

`/conversaciones` reúne lo que antes estaba en `/setting-ai` y en las subpáginas del módulo, con **cinco pestañas** en
la URL (`?tab=`): **Conversaciones** (todas las conversaciones guardadas —webhook de GHL e importación de DM de IG y
TikTok— con filtro por plataforma: Todas / Instagram / TikTok / Otros canales, estados, hilo, notas, borradores y
respuestas), **Agente de IA** (solo admin/director: encendido, conexión, prompt, KPIs y ajustes), **Automatizaciones**
(solo admin/director: reglas deterministas sobre GHL), **Análisis** (análisis diario de conversaciones reales) y
**Métricas** (cómo se atienden los mensajes, en total y **por plataforma**). La antigua pestaña «Plataformas» se retiró
porque duplicaba la bandeja con un snapshot aparte; `?tab=bandeja` y `?tab=plataformas` caen en **Conversaciones**. El
simulador de entrenamiento vive dentro de **Agente de IA**. `/setting-ai`, `/conversaciones/agente` y
`/conversaciones/metricas` redirigen a la pestaña correspondiente. «Setting AI» desaparece del menú.

## Automatizaciones de conversaciones (reglas sobre GHL)

Motor determinista para responder, etiquetar, pasar a una persona o programar seguimientos sin depender de la IA. El
envío sale por **GoHighLevel** (el mismo adaptador que usa el agente); el motor está desacoplado del canal para poder
conectar el envío directo de Meta más adelante sin cambiar las reglas. No se usa la API directa de Meta ni la de TikTok.

- **Disparadores:** palabra clave (contiene o exacta, sin distinguir tildes ni mayúsculas), origen declarado por el
  workflow de GHL (`comentario`, `seguidor`, `privado`, con publicación opcional) y primer mensaje de la conversación.
  Se puede acotar por canal (`instagram`, `facebook`, `whatsapp`, `tiktok`, `sms`, `email`, `chat`).
- **Acciones en orden:** enviar mensaje (con `{{nombre}}`, `{{negocio}}`, `{{enlace_agenda}}`), añadir etiquetas, pasar a
  IA (`borrador` o `autonomo`), pausar IA / pasar a una persona (con reparto opcional), cambiar estado y esperar. Cada
  automatización admite como máximo una espera.
- **Prioridad y exclusividad:** gana la regla activa de mayor prioridad; una sola regla actúa por mensaje. Si la regla
  responde o pausa la IA, el orquestador de IA no contesta encima; si solo etiqueta o cambia el modo, la IA puede seguir.
- **Seguridad:** se respeta la ventana de 24 h (48 h en TikTok), la etiqueta `no-contactar`, las conversaciones
  `resuelta` y que una persona no haya tomado el hilo. Un fallo de envío deja la ejecución en error, pasa la conversación
  a `abierta` con la IA apagada y registra un evento `traspaso`; no se reintenta a ciegas.
- **Seguimientos programados (cola `conversation_outbox`):**
  - **Tiempo:** entre 1 y 23 h por paso, contado desde que se programa (normalmente justo después del mensaje del lead).
    `programarSeguimiento` (`lib/conversaciones/seguimientos.ts`) rechaza menos de 1 h, más de 23 h y cualquier vencimiento
    que caiga fuera de la ventana de 24 h del último mensaje entrante. La BD lo refuerza con `base_inbound_at` y
    `due_at < base_inbound_at + 24 h`.
  - **Sin envíos en frío:** sin un mensaje entrante válido no se programa nada (`sin_entrante`). Antes de enviar se
    vuelve a comprobar la ventana (24 h; TikTok mantiene su ventana de 48 h en `estadoVentana`), la etiqueta
    `no-contactar`, que la conversación no esté `resuelta`, que la regla siga activa y que no haya una respuesta humana.
    Si el lead responde (cuando `solo_si_sin_respuesta` está activo) o una persona contesta, el seguimiento se omite.
    Las respuestas se cuentan por consulta dirigida, sin depender de un límite de mensajes del hilo. Si la regla cambió
    y la espera ya no está en el mismo paso, el seguimiento se omite (`automatizacion_cambiada`).
  - **Cancelación al responder:** cuando llega un mensaje entrante nuevo, los seguimientos `pendiente` de esa conversación
    pasan a `omitido` (`respondio_lead`) antes de evaluar reglas, aunque no haya reglas activas; los que ya están
    `enviando` no se tocan a mitad de envío. Un reintento del mismo mensaje no cancela el seguimiento que ese mensaje
    ya programó. En el webhook, la automatización se evalúa antes que la cola para que un seguimiento viejo no salga
    encima del mensaje nuevo.
  - **Idempotencia:** una fila por `(tenant_id, run_id, paso)` (único en BD). El alta pasa por
    `conversation_outbox_encolar`, que devuelve `duplicado` si ya existe la fila, y el envío se reclama con
    `conversation_outbox_reclamar`, que cambia `pendiente → enviando` de forma atómica antes de llamar a GHL; un
    reintento del webhook o dos workers no duplican el mensaje. Un claim `enviando` de más de 5 min se recupera como
    `error` (`claim_vencido`), pasa la conversación a una persona y **no se reintenta a ciegas** (podría haber salido
    ya).
  - **Límites por subcuenta:** máximo 200 seguimientos pendientes/enviando, 200 enviados por día UTC y 1 pendiente por
    conversación (índice único parcial en BD). El encolado y el reclamo pasan por las funciones SQL
    `conversation_outbox_encolar` y `conversation_outbox_reclamar`, que toman un candado de transacción por subcuenta
    (`pg_advisory_xact_lock`) antes de contar y escribir: dos peticiones concurrentes no pueden pasar ambas el mismo
    límite. El cupo diario se reserva al reclamar y cuenta lo enviado hoy más lo que otro worker ya reclamó hoy; si no
    se puede contar, no se envía. Si se llena la cola de la conversación o de la subcuenta, la ejecución queda
    `omitido` (`limite_conversacion` / `limite_pendientes_tenant`); si se llena el cupo diario, el seguimiento queda
    `pendiente` para la siguiente pasada.
  - **Procesado:** de forma oportunista al recibir un mensaje de la subcuenta, en las pasadas diarias de Vercel (09:00 y
    21:00 UTC) y con el botón «Procesar esperas ahora». La cadencia diaria limita la precisión: un seguimiento vence a su
    hora y puede salir en la siguiente oportunidad o pasada, nunca antes; si para entonces la ventana se cerró, se omite.
- **Comentario → DM:** el workflow de GHL debe declarar `origen=comentario` (y `publicacion` si se quiere separar por
  publicación) en el webhook de mensajes. La respuesta pública al comentario queda en GHL; el motor responde en DM.
- **Datos:** `conversation_automations`, `conversation_automation_runs` (idempotencia por regla, conversación y mensaje
  disparador) y `conversation_outbox`. RLS restrictiva por subcuenta, lectura para roles de gestión y escritura solo por
  rutas de servidor (service role). La migración `20261218120000_conversaciones_automatizaciones.sql` **no está aplicada
  en producción**: hasta aplicarla, la pantalla avisa y no se envía nada. El dry-run `BEGIN…ROLLBACK` del 18-dic pasó
  con aislamiento A/B y límites 200/200/1; `authenticated` solo conserva `SELECT` (sin REFERENCES/TRIGGER).
- **Rutas:** `GET/POST/PUT/DELETE /api/[tenant]/evergreen/conversaciones/automatizaciones`,
  `POST …/automatizaciones/ejecutar` y `GET /api/[tenant]/evergreen/cron/conversaciones-automatizaciones` (solo
  `CRON_SECRET`, declarado en `lib/ops/sync-health.ts`).

## Notas privadas y replay temporal

- **Notas privadas** (patrón Chatwoot): comunicación interna del EQUIPO sobre el fichero, con autor,
  fijable/desfijable y menciones `@Nombre` contra el equipo de gestión (solo se marca si el nombre
  coincide con alguien del equipo: sin menciones inventadas). Nunca se envían al lead ni tocan
  `conversation_messages`: tabla propia `conversation_notes` con la MISMA RLS que el resto del módulo
  (tenant isolation restrictiva + lectura solo para admin/director/manager/marketing/setter) y
  escritura SOLO por la ruta `/conversaciones/[id]/notas` (service-role, con evento de auditoría
  `nota` / `nota_fijar` en la bitácora; las tablas no admiten escritura directa de authenticated).
  El texto se valida con la constraint de BD (entre 1 y 2000 caracteres ya recortados) y la cadena de
  borrado de conversaciones limpia sus notas en cascada (ver mapa PII, §1.1). El cuadro de nota solo
  aparece para el equipo de gestión que ya puede actuar en la conversación
  (`acciones.ts · ROLES_GESTION`); la lista incluye al propio autor y la fecha de cada nota.
- **Replay temporal** (patrón OpenReplay, en la app, sin servicio externo): botón «Replay» en la
  cabecera del hilo. Reconstruye la línea de tiempo pura (mensajes por `sent_at` + eventos de
  bitácora + notas por su instante) y la reproduce sobre el RELOJ REAL de la conversación: burbujas y
  hechos van apareciendo en orden y el paso actual queda resaltado, con reproducir/pausa (velocidad
  1× / 5× / 20× sobre ticks de 100 ms), salto al paso anterior/siguiente y barra de posición. Las
  entradas sin instante utilizable se excluyen: NUNCA se muestra una hora inventada ("un hueco no es
  un cero"). Helper puro en `lib/conversaciones/replay.ts` (`lineaReplay`, `programaReplay`,
  `indiceEnReplay`, `etiquetaEvento`) y reproductor en `app/[tenant]/conversaciones/HiloReplay.tsx`.

## Etiquetas y respuestas rápidas

- **Etiquetas**: chips en la cabecera del hilo (añadir con Enter, quitar con ×). Máx. 12 por conversación; se auditan como
  evento `etiquetas` (`acciones.ts`).
- **Respuestas rápidas**: plantillas por subcuenta (máx. 30) en `integration_settings` (`conversaciones_respuestas_rapidas`).
  Las usa todo el equipo de gestión; las crean/quitan admin, director, manager y marketing (con registro en `audit_logs`).
  `{{nombre}}` se sustituye por el nombre de pila. Elegir una **solo rellena el cuadro**: nada se envía sin pulsar «Enviar»,
  y fuera de la ventana de respuesta el cuadro está bloqueado.
