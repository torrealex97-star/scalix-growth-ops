# Conversaciones y agente de IA de setting

Bandeja de los mensajes de tus leads (Instagram, Facebook, WhatsApp… vía GoHighLevel) y un agente de IA que cualifica por
mensaje directo. Ideas tomadas de Chatwoot (MIT): estados, ventana de mensajería, desduplicación de ecos, traspaso a humano.
No se ha copiado código; las carpetas `enterprise/` de Chatwoot (SLA, capacity, Captain) solo se miraron como idea.

## Cómo está montado

- **Entrada:** webhook `POST /api/{subcuenta}/evergreen/webhooks/ghl-mensajes` (mismo secreto `x-ghl-secret` que el de citas).
  Guarda cada mensaje de forma idempotente (`conversation_messages`, único por subcuenta + id de mensaje) y actualiza la
  conversación (`conversations`). Auditoría en `conversation_events`.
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
  confirmación. La semilla de ejemplo ya no ordena ocultar que es una IA: si preguntan si es una persona o un bot, ni se
  afirma ni se niega y pasa a una persona.
- Permisos: leer y escribir el guion es solo de `admin` y `director`; la lectura por RLS abarca a los roles de gestión.
  Si falla la LECTURA del guion en el orquestador, no se responde a ciegas (`error`).

## Activarlo (paso a paso)

1. Conectar el webhook de mensajes en GHL (Integraciones › GoHighLevel › «Eventos en tiempo real» trae la guía).
2. Conversaciones › Agente de IA (solo admin/director): campos del guion, enlace de agenda https, topes y horario, y el
   texto completo del guion (cargar la plantilla y completar los `[COMPLETAR: …]`). Dejar «Permitir autónomo» apagado
   al principio.
3. Activar el agente y poner UNA conversación de prueba en «Borrador»; comprobar los borradores y aprobarlos a mano.
4. Cuando los borradores sean buenos, permitir autónomo y poner conversaciones concretas en «Autónomo».

## Pendiente de verificar con una cuenta real (no se pudo desde el desarrollo)

- Escopes del token de GHL: hace falta lectura de conversaciones y mensajes además de `conversations/message.write`.
- Que el workflow de GHL envíe el cuerpo con `conversationId, messageId, contactId, direction, messageType, body, dateAdded`.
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

`/conversaciones` reúne lo que antes estaba en `/setting-ai` y en las subpáginas del módulo, con pestañas en la URL
(`?tab=`): **Bandeja** (conversaciones guardadas, estados, borradores), **Plataformas** (lectura en directo de
Instagram/GHL/Facebook/TikTok con análisis), **Agente de IA** (solo admin/director), **Entrenamiento** (simulador, crítico
y mejora del prompt) y **Métricas**. `/setting-ai`, `/conversaciones/agente` y `/conversaciones/metricas` redirigen a la
pestaña correspondiente. «Setting AI» desaparece del menú.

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
