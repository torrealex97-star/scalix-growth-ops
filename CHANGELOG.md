# Registro de cambios — Growth Ops App

> Aquí se anota **cada cambio que se sube a producción**. Formato sencillo:
> una línea por cambio, agrupado por fecha. Lo más nuevo, arriba.
>
> Etiquetas: `[nuevo]` funcionalidad, `[fix]` corrección, `[mejora]` cambio a algo existente.

---

## Publicado 28-dic-2026 — envío por API sin depender de las cookies

- `[mejora]` **Envío a tus anuncios**: la opción «Por API, sin depender de las cookies» dice lo que hace. La otra espera un permiso que la app aún no guarda.
- `[fix]` Con las cookies bloqueadas, el identificador cambiaba en cada uso y el formulario no se unía a la visita. Ahora se mantiene en toda la página.
- `[mejora]` El clic del anuncio (Google, TikTok, Meta) viaja con el formulario: se sabe de quién es la persona aunque la visita no se guarde. En Typeform hay que crear los campos ocultos `gclid`, `ttclid` y `fbclid`.
- `[fix]` Los webhooks de compras, Calendly, Typeform, GoHighLevel, contratos y alta de alumnos ya no confunden una subcuenta inexistente con un fallo de la base de datos: el proveedor deja de reintentar sin sentido.

## Publicado 27-dic-2026 — cada plataforma recibe solo lo suyo

- `[nuevo]` **De quién es cada persona**: la app mira todo su recorrido y avisa solo a la plataforma del anuncio que la trajo, aunque luego entre por un setter, la bio o la web. Si no vino de un anuncio, a ninguna.
- `[nuevo]` **Quién encaja**: eliges el formulario (Typeform, Calendly, la app, GoHighLevel u otro) y marcas qué respuestas encajan. El recuento cambia al momento, antes de guardar.
- `[nuevo]` **Salud de la medición**: avisa de otra herramienta que también envía a Meta, enlaces mal puestos, visitas sin unir y rechazos, cada uno con su arreglo.
- `[nuevo]` **Registro de avisos**: cada lead, agenda, llamada y venta de 7 días, a dónde va y, si no va, por qué. Funciona también con el envío apagado.
- `[nuevo]` **Otros formularios** en Integraciones: recibe envíos de GoHighLevel, de tu web o de cualquier herramienta.
- `[mejora]` Cada persona cuenta una vez: rellenar dos veces el formulario o cambiar la cita no duplica.
- `[mejora]` El código de la web une también Calendly, GoHighLevel y los formularios de la app con la visita. Se actualiza solo; solo hay que volver a copiarlo si el tuyo lleva el píxel de Meta.
- `[fix]` La web podía avisar a Meta por un segundo camino que duplicaba. Eliminado.
- `[fix]` El origen de quien se apunta a un lanzamiento no se guardaba.

## Publicado 27-dic-2026 — Tracking y atribución, y anuncios que solo aprenden de quien encaja

- `[mejora]` **Tracking y atribución** es un mapa: tus webs → lo que se mide → Meta, TikTok, Google Ads y audiencias. Arriba dice cómo está y cuál es el siguiente paso. Cada pieza se configura ahí mismo.
- `[nuevo]` **Solo leads cualificados**: a las plataformas solo llega quien encaja (formulario y closer) y quien compra. Viene puesto. Cada paso se puede apagar por separado.
- `[fix]` **Agenda cualificada**: el formulario actual hace dos preguntas sobre la situación laboral y solo se leía la primera. Quien trabaja y llega al mínimo de ingresos salía «sin dato»; ahora cuenta. El número de agendas cualificadas puede subir y su coste, bajar.
- `[fix]` Los eventos de cada web se cortaban en 1.000 al contarlos. Ahora se cuentan todos.
- `[fix]` Un dominio escrito con una página detrás (`midominio.com/gracias`) no contaba nada. Ahora se guarda bien y avisa.

## Publicado 26-dic-2026 — las gráficas de dinero ya no rompen la pantalla

- `[fix]` **Resumen financiero**, **Unit Economics** y la gráfica de ventas del **Dashboard** se caían al pasar el ratón por encima («Algo ha fallado en esta pantalla»). Ahora enseñan los importes. Hay una prueba en navegador que lo vigila.

## Publicado 26-dic-2026 — Instagram vuelve a actualizarse cada noche

- `[fix]` **Instagram** no actualizaba las publicaciones desde el 19-dic: el tiempo de la tarea se repartía entre todas las subcuentas, también las que no lo usan. Ahora solo entre las que lo tienen conectado, con tiempo suficiente y por turnos.
- `[fix]` Una pasada que no guarda ninguna publicación por falta de tiempo ya no sale como correcta.

## Publicado 26-dic-2026 — Agendas por fechas y guía de uso

- `[mejora]` **Agendas** abre con los últimos 30 días y lo futuro (1.039 → 176 citas). El histórico se carga al abrir Tabla, Análisis, Métricas o una semana anterior; si falla, se puede reintentar.
- `[fix]` **Aviso de «contacto ya atendido por otro closer»**: con cientos de contactos la petición no cabía y no salía nunca.
- `[nuevo]` **`docs/GUIA_DE_USO.md`**: qué ha mejorado, qué falta y cómo se usa la app por rol. Lo que queda por construir está arriba en `PENDIENTES.md`.

## Publicado 26-dic-2026 — nada sale en YouTube sin permiso y repaso de Contenido

- `[fix]` **Copia automática a YouTube Shorts**: viene apagada. Antes, conectar «Publicación de Shorts» habría subido en público los reels de los últimos meses sin aprobación. Ahora se activa a propósito en Integraciones › YouTube y solo copia los que se publiquen desde entonces.
- `[fix]` **Tareas programadas**: si la base rechaza una lectura por un fallo momentáneo, se repite una vez. El radar perdió una noche por eso.
- `[fix]` **Analizar reel**: dice por qué falló un análisis (antes desaparecía sin más), enseña también los reels antiguos y abre los ya leídos dentro de la app, sin volver a gastar.
- `[mejora]` **Mi estilo, Shorts y Rendimiento**: menos botones y cajas, textos claros, «Vaciar» se puede deshacer y avisa de que las piezas se guardan en el navegador.

## Publicado 25-dic-2026 — cifras completas con mucho volumen

- `[fix]` **Dashboard, Unit Economics, Ranking, Finanzas, Ventas y Salud de datos** leen todas las filas. Antes, al pasar de 1.000 citas o contactos, contaban solo 1.000 sin avisar. Si algo no se puede leer entero, se dice.
- `[fix]` **Comisiones y conciliación de Stripe**: los cálculos por tramos y los cruces por email ya no se quedan en las primeras 1.000 filas.
- `[mejora]` **Agendas y Seguimiento** descargan casi la mitad (9,3 → 5,0 MB).
- `[fix]` **Audiencias de retargeting, conversiones, Conversaciones, formularios, voz del cliente y asistente de IA**: la misma corrección. Los avisos de «dato parcial» ahora sí saltan cuando toca.

## Publicado 25-dic-2026 — aprobar y publicar en redes

- `[nuevo]` **Aprobar y publicar**: la pieza sale en Instagram y YouTube desde la app, al momento o a su hora, solo cuando alguien la aprueba. El editor marca «Listo para revisar» y no puede aprobar lo suyo.
- `[nuevo]` **Estado por red**: publicado con su enlace, programado, fallido con el motivo o sin confirmar. Nunca se publica dos veces.

## Publicado 25-dic-2026 — buscar virales y adaptarlos a cada negocio

- `[nuevo]` **«Buscar virales ahora»** en el Radar: lee los perfiles que sigues por la conexión oficial de Instagram, sin gastar créditos. También lo hace solo cada noche. Se elige el periodo (48 h a 90 días).
- `[mejora]` **«Adaptar a mi negocio»**: conserva lo que hizo funcionar el vídeo, con palabras nuevas y para tu cliente. Antes copiaba casi igual el gancho original.
- `[nuevo]` **Cómo cierras tus vídeos**: cada subcuenta escribe su llamada a la acción y todos los guiones la usan.
- `[nuevo]` **Sacar el texto de un viral**: con el botón si Instagram da el vídeo; si no, subiéndolo tú.
- `[fix]` **Datos de empresa**: la descripción del negocio escrita allí ya llega a los guiones y hooks. Antes solo la leían los carruseles.

## Publicado 25-dic-2026 — del tema a la pieza de contenido

- `[nuevo]` **Probar hooks**: escribes el tema, la IA propone 5 hooks y cada uno se convierte en una pieza; el guion se completa desde la propia pieza. «Título y miniatura» también crea piezas.
- `[mejora]` **La IA sirve para cualquier oferta**: guiones y hooks usan la descripción del negocio de la subcuenta o, si falta, sus productos activos. Antes llevaba un sector fijo.
- `[mejora]` **Agendas y Seguimiento más ligeros**: ya no descargan las transcripciones de todas las citas (13,5 de 19 MB); se leen al abrir la ficha.
- `[mejora]` **Seguimiento de vídeo**: las muestras seguidas se guardan en una fila en lugar de unas 90.
- `[fix]` **Impagos cerrados** («No cobrar», «Es baja»): ya no se reclaman en recobro, alumnos ni auditoría.
- `[fix]` **Agenda por día**: las citas sin closer activo ya se ven. **Contratos de equipo**: el último día de vigencia cuenta.
- `[fix]` **Acceso**: quien pierde una subcuenta ya no queda atrapado en ella al abrir la app.
- `[mejora]` **Móvil**: «Seleccionar todas» en Comisiones y orden en Agendas.

## Publicado 25-dic-2026 — revisar los impagos en Morosidad

- `[mejora]` **«Por revisar» en Finanzas → Morosidad**: cuotas vencidas y ventas a medio pagar sin calendario, con «¿Qué ha pasado?» para registrar la decisión. Reglas en `docs/MONEY.md` D15.
- `[fix]` **Reproductor de vídeo colgado hasta 60 s**: el pooler no contestaba a consultas encadenadas; ahora van de una en una y con límite de 20 s.
- `[fix]` **Visitas sin contar**: dos eventos simultáneos del mismo visitante chocaban y el segundo se quedaba sin procesar.
- `[fix]` **Contratos de equipo**: ya no proponen tramos de comisión caducados.
- `[fix]` **Alta de colaboradora**: pide la comisión acordada antes de invitar; antes podía salir un contrato sin porcentaje.

## Publicado 25-dic-2026 — el móvil, como una app

- `[mejora]` **Móvil como app instalada**: barra inferior por rol, listas en fichas, agenda por horas, ventanas desde abajo y pestañas en una fila. Detalle en `docs/superpowers/cambios/movil-como-app.md`.
- `[fix]` **Los estilos nuevos no llegaban a producción**: Vercel reutilizaba la caché de webpack. `prebuild` la borra.
- `[nuevo]` **`docs/DISENO.md`**: guía única de diseño, enlazada desde `CLAUDE.md`, `AGENTS.md` y `PROJECT_CONTEXT.md`.

## Publicado 29-nov-2026 — BD: data repair aplicado y escritura de `anon` cerrada

- `[fix]` **Data repair `20261009200000` aplicado y verificado**: la migración estaba registrada sin haberse ejecutado; enlaza **9 ventas** con su única cita con asistencia en 90 días (1 tenant, 7 filas de comisión con base afectada). Sonda posterior: **0** candidatas, **0** enlaces inconsistentes, 49 ventas con `appointment_id`. Autorizado por el dueño en la misión.
- `[mejora]` **`W2-04` cerrado (`20261129134000_revoke_anon_write_grants.sql`)**: `anon` pierde `INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER` en las 114 tablas donde los tenía y `authenticated` pierde `TRUNCATE` (122→0), con `ALTER DEFAULT PRIVILEGES` para tablas futuras; el `SELECT` de `anon` se conserva (lecturas públicas intactas). Dry-run `BEGIN…ROLLBACK`; advisors security **6/3/1/18/1** y `unindexed_foreign_keys` **31** sin cambios.

## Publicado 29-sep → 2-oct-2026 — composer del inbox y bandeja (deployment READY verificado por API de Vercel en cada merge)

- `[fix]` **Composer del inbox: sin `Content-Type: application/json` GHL ignoraba el body (PR #307)**: `fetch` sin cabecera manda el JSON como `text/plain` y la API lo descarta (404 `Contact id not given` en TODA respuesta del composer). `ghlHeaders()` añade la cabecera + sonda QA reutilizable `scripts/sonda-inbox-envio.mjs` (list/send/cleanup contra las rutas de producción con usuario QA efímero; nunca imprime secretos ni PII).
- `[fix]` **Composer del inbox: el canal Email exigía `html` (PR #308)**: con solo `message` GHL responde 422 `There is no message or attachments for this message. Skip sending.` — nueva `cuerpoEnvioGhl()` construye el body con `html` escapado solo para Email (SMS/WhatsApp/IG/FB siguen con `message` tal cual). 22 tests.
- `[mejora]` **Verificación en vivo del envío cerrada (2-oct)**: envío real al contacto controlado (canal email) por la ruta de producción con sesión QA → HTTP 200 `{ok:true, messageId}` y el mensaje confirmado DENTRO de la conversación como mensaje del equipo por read-back; usuario QA limpiado (0 residuos). Deployment production READY en el merge de #308. Pendiente: confirmación humana de la llegada física del correo a la bandeja del contacto.

- `[nuevo]` **Responder leads desde el inbox (GHL: IG, TikTok, Facebook, WhatsApp, SMS, email)**: el chat añade un composer (Enter envía, Shift+Enter salta línea) que envía por `POST /conversations/messages` de GHL al contacto de la conversación, con el tipo de mensaje elegido por su canal (`typeDe`: IG/FB/WhatsApp/Email/SMS). La conversación se resuelve contra el snapshot del tenant (nada del cliente se confía) y la burbuja aparece al instante al enviar; el error de GHL se muestra tal cual con reintentable. Sin contacto GHL, la bandeja lo explica en vez de fallar en silencio.
- `[nuevo]` **Embudo de DM en las tarjetas cross-plataforma**: cada tarjeta añade la cadena conversaciones → respondidas (el equipo contestó tras el último mensaje del lead) → con enlace de agenda (señal declarada, nunca cita) → con cita en CRM. El punto sin leer de la fila pasa a explicar lo que es: "último mensaje del lead sin responder". Métricas nuevas (`respondidas`, `conEnlaceAgenda`) calculadas en la fuente única `conversation-metrics.ts` compartida por Instagram y GHL.
- `[mejora]` **TikTok visible en la bandeja GHL**: el canal llega como `TYPE_TIKTOK` y ahora se etiqueta y filtra como "TikTok" (el mapeo genérico de `TYPE_*` ya lo traía; faltaba presentarlo). El hint de la tarjeta GHL lo declara.

- `[nuevo]` **Marcas de cita/venta verificada en el inbox de Conversaciones**: cada fila de la bandeja muestra los badges "Cita" y "Venta" cuando la conversación está enlazada a un contacto con cita o venta en el CRM — el mismo cálculo de hecho verificado que ya alimenta las tarjetas cross-plataforma (`porConversacion` de `/conversations/metrics`), sin una segunda definición ni llamadas nuevas. Sin contacto vinculado no hay marca (nunca se inventa), los badges distinguen canal de color (verde cita, marca venta) y funcionan en Instagram y GHL. Helper puro en `lib/setting-ai/inbox.ts` con tests.

- `[mejora]` **Bandeja de GHL preparada para +100 conversaciones ("Cargar más")**: la pestaña GHL de Conversaciones ya no se limita a las primeras filas — el listado se pide por páginas con el cursor oficial `startAfterDate` (doc 2021-07-28, sortBy last_message_date desc), acumulando en el snapshot sin duplicados y ordenado de más nuevo a más antiguo. El botón "Cargar más" del inbox pide la siguiente tanda (contador "125 de 530"), el cursor vive en servidor (un refresco o un corte no reinicia la bandeja ni duplica filas) y el deadline interno (20 s) devuelve lo leído con el cursor de continuación — nunca una lista vacía disfrazada.

- `[mejora]` **Avatar del inbox con la foto real del contacto (Setting AI › Conversaciones)**: la bandeja rediseñada muestra ahora la foto de perfil que trae GHL (`profilePhoto` del listado de conversaciones, mapeada a `contact_photo_url`) en la lista y en el chat, con fallback a iniciales y al icono del canal si el contacto no tiene foto o la URL caduca (onError). Nota: Instagram no expone foto en el pipeline actual — los participants de la Graph API solo traen username/name — así que la foto real llega solo vía GHL; el componente es genérico por si IG la añade.
- `[mejora]` **Bandeja de conversaciones rediseñada (Setting AI › Conversaciones)**: la pestaña pasa a un inbox de dos paneles. Lista escaneable con avatar, vista previa del último mensaje ("Tú: …"), tiempo relativo ("hace 12 min"), punto de no-leídos y badge de canal con icono (llamada, SMS, email…); la conversación abierta se lee como chat completo — separadores Hoy/Ayer, hora en cada burbuja, equipo a la derecha y lead a la izquierda, auto-scroll al final — con el análisis IA anclado a la cabecera y el perfil del CRM a un clic. Carga con skeleton con la forma de la bandeja y estado vacío con enlace directo a Integraciones.
- `[fix]` **Mapeo de la pestaña GHL ajustado a la API real (verificación en vivo)**: la sonda sobre la API v2 real destapó que `lastMessageDate` llega como epoch en milisegundos (se mostraba la fecha vacía) y que la llamada perdida llega como `TYPE_NO_SHOW` (se etiquetaba como canal "no_show" en vez de "llamada"). Ahora ambos campos se interpretan como la API los manda.
- `[nuevo]` **Aviso de credenciales indescifrables en Integraciones**: si un valor guardado (enc:v1:) no descifra con la CONFIG_ENC_KEY actual (rotación previa o dato corrupto), el panel lo señala — banner rojo arriba, badge "indescifrable — vuelve a pegarlo" en el campo en vez del verde "guardado" — en lugar de que la integración se comporte como "sin configurar" sin explicación. Detector en lib/config.ts (`esIndescifrable`), el GET sube `clavesIndescifrables`.

- `[nuevo]` **Búsqueda y filtro por canal en Conversaciones**: caja de búsqueda (nombre, texto del mensaje, email o teléfono — con matching de teléfonos aunque falte el prefijo) y selector de canal (Instagram, GHL, Facebook…) con contador "N de M" y estado vacío explícito; el filtrado es en cliente y cambiar de plataforma limpia el filtro. `normalizeText`/`phoneMatches` unificados en `lib/utils.ts` como fuente única.
- `[nuevo]` **GHL en el resumen cross-plataforma de Conversaciones**: la fila de tarjetas pasa a Instagram vs GHL (agregación compartida en `conversation-metrics.resumir`) — conversaciones de GHL con contacto vinculado, agenda verificada y venta verificada, recalculando la vinculación fresca con el matcher canónico (`ghl_contact_id` → email → teléfono) en lugar de confiar en la del snapshot. Las lecturas de citas/ventas son fail-loud: un error de BD invalida la tarjeta (500), nunca pinta una tasa en cero.
- `[nuevo]` **Conversaciones desde GHL conectadas a perfiles**: nueva pestaña "GHL" en Setting AI › Conversaciones — pull bajo demanda de `GET /conversations/search` + mensajes de la API v2 (2021-07-28) con deadline en todas las llamadas, snapshot stale en `integration_settings` (misma mecánica que Instagram) y vinculación de cada conversación con el perfil del CRM (`contacts`) por `ghl_contact_id` → email → teléfono (solo lectura; sin match se muestra "Sin perfil", nunca se fuerza). La bandeja unificada de GHL trae SMS, Facebook, Instagram, WhatsApp y email aunque los canales directos no estén conectados.

- `[fix]` **Presupuesto real del sync de pagos Stripe (PR #277)**: el deadline (30 s cron / 45 s manual) solo gobernaba la paginación — el bucle de fees (secuencial, hasta 20 s por llamada) y el upsert iban después sin presupuesto: con historial grande la función moría sin escribir la página leída y el reintento empezaba de cero (worst-case medido: 2.000 pagos ≈ 400 s solo de fees). Ahora el bucle de fees consulta el reloj antes de cada llamada, el dinero se persiste antes del corte, `truncated` + `fees_pendientes` se declaran, un fee fallido ya no pisa el fee bueno del espejo y los fees ya presentes no se re-piden (inmutables: 0 llamadas en el caso común).
- `[fix]` **Builds de Vercel desbloqueados (PR #280)**: 5 deployments production expiraron el 28-sep (`BUILD_EXCEEDED_MAXIMUM_TIME`) colgados en el typecheck — ESLint 9 (#262) + Tailwind 4 (#263) dispararon una carga de tipos que solo cabe en el runner de CI con 6 GB de heap; producción estuvo congelada desde las 06:26Z. La build de Vercel salta typecheck/eslint (`process.env.VERCEL` en `next.config.js`) y CI de GitHub sigue siendo el gate de cada SHA. Verificado: deployment READY en ~7 min.
- `[mejora]` **Limpieza de assets**: logo de la marca anterior en `public/brand/` (1,47 MB, 0 referencias en código) eliminado del repo y fuera de producción (404 verificado tras desplegar).

- `[fix]` **SeQura fail-closed (PR #273)**: un listado ilegible o truncado ya no da por recuperados a TODOS los morosos ausentes — lanza y el cron reintenta; `marcarRecuperados` extraída como función pura y los errores dejan de tragarse.
- `[fix]` **Segunda tanda P1 (PR #271, carril Claude Code)**: reprogramación de Calendly 500, cancelación+reprogramación de citas, webhook de onboarding, `audit_logs` en complete-reservation/sales/students/course-access/documents/override y checks del backfill de YouTube.
- `[fix]` **Tanda dinero (PR #269)**: el alta de venta consume el booleano de `recordCollection` (estado parcial, acceso bloqueado si el cobro falló, toast honesto); `repNetCash` solo resta refunds `processed`; `collections/record` fail-ruidoso si falla el count previo (no reenvía `venta.registrada`); `appointments/create` valida que el contacto es del tenant.
- `[fix]` **Efectos externos (PR #270)**: cron Reels con presupuesto real (45 s) y esqueletos persistidos antes del bucle; backfill de YouTube con claim atómico `pending→uploading` (fin de las re-publicaciones dobles).
- `[mejora]` **UX/estados (PR #272)**: home con error explícito y reintento, Setting-AI tolera storage caído, devoluciones/follow-ups sin loaders eternos, ContactForm resincroniza por valores, P&L/cohortes/proyección/gestoría declaran la fuente ilegible en vez de pintar sumas parciales.
- `[mejora]` `AGENTS.md`: nuevas reglas de código de la auditoría FASE A — helpers UTC de fechas solo-día, comprobación `{ error }` de supabase-js, claim atómico antes de efectos irreversibles, presupuesto de cron ≪ `maxDuration`, consumo de booleanos de helpers de escritura y estados de error honestos en UI.
- `[mejora]` Escalado de dependencias (carril Claude Code): ESLint 9 flat config (#262), Tailwind 4.3.3 (#263), recharts 3.10.1 (#261).
- `[mejora]` **Tests canónicos en CI (PR #274)**: los 3 ficheros de `tests/canonical/` no encajaban en los globs de `npm test` ni `test:metrics` (no se ejecutaban desde que se crearon); reubicados a `tests/` — suite 1089→1127 tests.

- `[mejora]` **Fiabilidad CI/ops (PR #214)**: el login E2E del global-setup reintenta una segunda vez y deja captura + errores de consola en `test-results/` si falla del todo (fin del flake del 25-sep que tumbó CI de `main`); el cron `calendly-ghl` baja su presupuesto de 35+25 s a 20+18 s para dejar colchón bajo el corte de 60 s de Vercel (504 `FUNCTION_INVOCATION_TIMEOUT` del 25-sep).
- `[mejora]` `AGENTS.md`: nuevas reglas aprendidas el 25-sep — suites solo por los scripts canónicos de `package.json` (los specs E2E no son `node:test`), prohibido fusionar linajes sin merge-base (caso PR #210), presupuestos de cron muy por debajo del `maxDuration` de Vercel, y la fila del tablero como contrato de relevo de trabajo sin commitear.

---

## 2026-09-11 — Limpieza a instancia propia + fixes de seguridad P0

- `[mejora]` Eliminado el stack legacy [tenant] / Lanzamiento / Cold Calling / Sorteo
  (Google Sheets + Postgres crudo) — queda solo el sistema Evergreen.
- `[fix]` RLS: cerrado el hueco por el que cualquier usuario autenticado podía leer
  todas las ventas/contactos/cobros de la empresa vía Supabase directo (política
  `collections_select_team` duplicada anulaba el scoping); `data_scope` ahora es
  `'own'` por defecto en vez de `'team'`.
- `[fix]` RLS habilitado en `positive_notes` (antes sin política, dependía solo de
  que la API no se saltara — ahora también protegido a nivel de base de datos).
- `[fix]` Añadida autenticación a `documents/state` (filtraba números de documento
  de identidad sin login), `documents/verify`, `vsl/videos` y `vsl/upload`.
- `[fix]` Enlace roto `/evergreen/retention` eliminado del menú.
- `[mejora]` Conectado a Supabase y Vercel propios (proyecto nuevo, sin datos de
  [tenant] / [tenant]).

---

## 2026-07-24 — Fix cash collected Sequra + WIP acumulada

- `[fix]` **Cash Collected de ventas Sequra**: el alta registraba las cuotas esperadas
  pero no el adelanto comisionable que recibimos de la financiera, así que la venta
  sumaba a facturación pero 0 € a Cash Collected hasta marcarla a mano. Ahora el
  adelanto se registra como cobro al instante (con comisionable explícito para no
  re-aplicar el ratio del plan). Regularizadas en producción las 2 ventas afectadas.
- `[nuevo]` **Reels del día**: bandeja diaria de borradores de reel minados de la
  competencia (cron + endpoints service-role) y vista en Contenido.
- `[nuevo]` **Setting-AI**: chat/crítico/mejora/simulación/autotrain para afinar prompts.
- `[nuevo]` **Plantillas de contrato en PDF** + validación de ID.
- `[mejora]` **VSL**: toggles de autoplay con sonido y reinicio al desmutear.
- `[mejora]` Ajustes varios en agendas, contratos, leads, integraciones y permisos.

---

## 2026-07-13 — Baseline + entorno de staging

- Estado inicial del repositorio con todo el trabajo acumulado (afiliados, contratos,
  carruseles, cualificación de contactos, onboarding, migraciones v37–v40, etc.).
- Repo privado en GitHub (`(repo anterior, reemplazado 2026-09-19)`) con ramas `main` y `staging`.
- **Entorno de staging montado y verificado**: `<proyecto>-staging.vercel.app` con BBDD Supabase
  aislada (`xryk…`, eu-central-1), esquema al día, roles sembrados y usuario admin de QA
  (`[tenant]`). Ver `docs/FLUJO-DEPLOY.md`.
- Punto de partida para el flujo staging → producción.
