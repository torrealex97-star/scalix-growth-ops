**Plegado clicable, ROAS del asistente y dependencias (31-dic, Buffy) — FUSIONADOS en `main`: PR #989 (merge `2429786b`), PR #992 (merge `d73241cc`), PR #990 (merge `0d2ea4bb`) y PR #993 (merge `2d9d5f52`).** PR #989: `Plegado` (`components/marketing/graficas.tsx`) pasa de `<details>/<summary>` a un botón propio con `aria-expanded`, `aria-controls` y panel `hidden`, para que un clic o toque siempre alterne; prueba nueva `tests/plegado-clic.test.mjs`. CI verde en su commit y mergeable limpio. PR #992: la definición de ROAS en `lib/ai/metrics/registry.ts` ya no dice «No usa lo facturado»; nombra la lectura facturada y aclara que el valor y el objetivo son con lo cobrado. CI completo verde (Smoke E2E incluido). PR #990: sube minimatch 11.0.23 → 11.0.31 y PR #993: js-yaml 4.3.2 → 4.3.3 (dependabot); CI verde en ambos. No quedan PR abiertos. NO VERIFIED en navegador ni en producción.

**ROAS con lo cobrado y lo facturado en Ads, Negocio, Marketing y Campañas (31-dic, Buffy) — FUSIONADO en `main`: PR #991, merge `a1405b73`; CI verde (format, lint, typecheck, dead code, unit tests, build, Smoke E2E y release gate); rama `feat/roas-cobrado-facturado` eliminada.** Las tarjetas de ROAS del embudo de Ads, el MER (Negocio) y el ROAS de Marketing (Unit Economics) muestran las dos lecturas (cobrado y facturado) sobre la inversión en anuncios de Meta; el objetivo de ROAS se compara solo con lo cobrado. Campañas muestra el retorno facturado debajo del cobrado en el resumen «Por cada euro, cuánto ha vuelto» y en la columna «Vuelve por cada €». `useCobradoAtribuido` expone `facturado` desde `summary.bookedRevenue` (null si la ruta no lo trae), `lib/marketing/retorno.ts` calcula `retornoFacturado` por campaña y `totalesMeta.facturado`; `docs/METRICS.md` §8 actualizado. Revisión con ojos nuevos (mismo PR): se reutiliza `fmtX` en las tarjetas de MER y ROAS, las pruebas de lo facturado se redujeron a una de cálculo por campaña y una de conexión de pantallas, y §8 aclara que las tablas de detalle (Atribución y por canal) siguen mostrando solo lo cobrado. TESTED: `format:check`, `lint`, `typecheck`, `npm run build` y CI completo en verde. NO VERIFIED en navegador ni en producción. Fuera del alcance: `lib/ai/metrics/registry.ts` mantiene «No usa lo facturado» en la definición del ROAS del asistente, y la tarjeta de eficiencia de marketing del Dashboard no cambia.

**Fase 9 · Rendimiento de Campañas y Embudo (30-dic, Buffy) — FUSIONADO en `main`: PR #988, merge `183fa079`; CI verde; rama `perf/campanas-embudo-carga-diferida` eliminada.** Campañas (`AdsFunnelPanel`, `DailyMetricsPanel`, `AdsTable`, `MetaAdsView`, `RevenueAttributionView`) y Embudo (`TrendChart`, `QualificationInsights`) pasan a `next/dynamic` con `ssr: false` y esqueleto de alto reservado. Test nuevo `tests/metrics/carga-diferida-paneles.test.mjs`. TESTED: `npm run quality` (4201 + 880). NO VERIFIED: no medí el tamaño de JS inicial; el objetivo de <300 kB (CB-8) queda por confirmar con la medición de Next/CI.

**Fase 8 · Clientes en Cohortes (30-dic, Buffy) — FUSIONADO en `main`: PR #987, merge `676a5096`; CI verde; rama `fix/cohortes-clientes-unicos` eliminada.** `lib/finance/cohortes.ts` ya contaba contactos únicos, pero `docs/METRICS.md` §7 seguía declarándolo como hallazgo sin corregir. Se actualiza §7 (Clientes = `contact_id` distintos con venta activa en el mes; una venta sin contacto suma a Contratado y no a Clientes; fuente `lib/finance/cohortes.ts`) y se añade a `tests/cohortes.test.mjs` la prueba de conexión (pantalla lee `contact_id` y usa `buildCohorts`). TESTED: `npm run quality` (4201 + 878). NO VERIFIED en navegador ni en producción.

**Fase 7 · Misma cifra en las cuatro pantallas (30-dic, Buffy) — FUSIONADO en `main`: PR #986, merge `5117b6f1`; CI verde; rama `fix/mismas-cifras-pantallas` eliminada.** Ventas › Cash Collected pasa a `canonicalCash` con `entradasCashDelPeriodo` (Stripe primario, dedup y devoluciones), igual que Dashboard y Unit Economics; Ranking excluye reprogramadas en las citas filtradas y pasa los cobros del periodo al ranking. Test nuevo `tests/metrics/cifras-mismas-pantallas.test.mjs`. TESTED: `npm run quality` (4200 + 878). NO VERIFIED en navegador ni en producción.

**Fase 6 · Abrir las etapas del embudo de Ads (30-dic, Buffy) — FUSIONADO en `main`: PR #985, merge `10ec39e5`; CI verde; rama `feat/embudo-etapas-clicables` eliminada.** En el embudo de Ads, Agendas, Asistencias y Cierres se abren y muestran sus contactos: `lib/ads/etapas-contactos.ts` cruza con la misma regla que la sincronización de Meta (`SHOW_STATUSES` ahora se exporta desde `lib/meta/sync.ts`), la ruta nueva `GET /api/[tenant]/evergreen/meta/campaign-contacts` valida sesión, rol, etapa y campañas, acota por subcuenta y devuelve la ficha mínima con tope de 500 filas, y `AdsFunnelPanel` pinta el diálogo con enlace a la ficha del contacto. Test nuevo `tests/metrics/embudo-etapas-contactos.test.mjs`. TESTED: `npm run quality` (4200 + 875), CI con Build. NO VERIFIED en navegador ni en producción.

**Fase 5 · Paso flojo en los embudos que no lo tenían (30-dic, Buffy) — FUSIONADO en `main`: PR #984, merge `f7a95c34`; CI verde; rama `fix/embudos-paso-flojo` eliminada.** La señal de paso flojo existía solo en `/funnels`. `lib/funnels/paso-flojo.ts` gana `pasoMasFlojo` genérico (mismo mínimo y muestra) y `pasoFlojoAds` / `pasoFlojoComercial`, con `pasoFlojo` usando la misma pieza. Avísan en pantalla el embudo de Ads (página o cierre), el embudo comercial (cierre) y el funnel dinámico de Unit Economics (página). Test nuevo `tests/metrics/paso-flojo-embudos.test.mjs`. TESTED: `npm run quality` (4200 + 869). NO VERIFIED en navegador ni en producción.

**Coste por cierre con nombre propio en el embudo de Ads (30-dic, Buffy) — FUSIONADO en `main`: PR #983, merge `ffd8542d`; CI verde; rama `fix/coste-por-cierre-embudo` eliminada.** En el embudo la cifra inversión / cierres no tenía tarjeta junto a ROAS y el objetivo de Campañas se llamaba «CAC de medios», pero el CAC canónico (gasto / clientes únicos del canal, `docs/METRICS.md` §6) vive en Unit Economics y no es esta cifra. Se añade la tarjeta «Coste por cierre» justo después de ROAS con el mismo objetivo (`target_cac`) y un texto que la distingue del CAC; el campo de Campañas pasa a «Coste por cierre objetivo»; `docs/METRICS.md` lo declara. Test nuevo `tests/metrics/coste-por-cierre.test.mjs` (cálculo, null sin cierres, tarjeta junto a ROAS, sin etiqueta «CAC», campo de Campañas y METRICS). TESTED: `npm run quality` (format, lint, typecheck, 4200 + 865 en verde). NO VERIFIED en navegador ni en producción.

**% de gasto sin campaña en el ámbito del embudo de Ads (30-dic, Buffy) — FUSIONADO en `main`: PR #982, merge `3c1e607e`; CI verde; rama `fix/gasto-sin-campana-ambito-embudo` eliminada.** `spend-range` acepta `account` y `campaigns` (validados contra las cuentas activas y UUID) y mide `spendTotal`/`spendSinCampana` solo sobre ese ámbito con el helper nuevo `totalesDeGastoSegunAmbito` (`lib/ads/spend-scope.ts`); antes sumaba el gasto global de todas las cuentas activas aunque el ROAS estuviera filtrado. La página de Campañas envía la cuenta (`accountFilter`) y las campañas seleccionadas (`selectedCampaignIds`) en sus dos llamadas a spend-range (carga y recarga tras sync). Prueba de regresión y de conexión en `tests/metrics/gasto-sin-campana-ambito.test.mjs`.

**% de ventas sin UTM o campaña sobre todas las ventas del periodo (30-dic, Buffy) — FUSIONADO en `main`: PR #981, merge `757fbfd0`; CI verde; rama `fix/ventas-periodo-sin-campana` eliminada.** Antes el denominador era solo la cohorte de agendas y dejaba fuera las ventas sin cita, que suelen ser las menos atribuidas. Ahora `buildRevenueAttribution` recibe `periodSales` (cargadas por `sale_date` en `from..to` en `revenue-attribution-load.ts`, con `contacts.campaign_id` y toque vigente para las ventas sin cita) y devuelve `coverage.salesPeriodo` y `coverage.salesPeriodoSinCampana`; `Sales`/`salesSinCampana` de la cohorte se mantienen para el resto de pantallas. Una venta del periodo sin cita enlazable se atribuye solo por el contacto (mismo resolver); si no resuelve campaña cuenta como sin campaña. `AdsFunnelPanel` y `useCobradoAtribuido` leen los campos nuevos (null → «—»). Prueba de regresión en `tests/metrics/cobertura-atribucion.test.mjs` (ventas sin cita, atribución por toque del contacto, y lectura del loader).

**Menú: Configuración, Socios y Automatizaciones (30-dic, Buffy) — FUSIONADO en `main`: PR #980, merge `e77cefa7`; CI verde; rama `feat/menu-configuracion-automatizaciones` eliminada.** Actividad y Sugerencias pasan a hijas de Configuración (salen del primer nivel de Sistema). Socios queda solo como hija de Analítica financiera (sale de Finanzas y de Configuración; la gestión `/settings/socios` se abre con «Gestionar socios» desde la propia pantalla, solo admin/director). Nueva pantalla `/automatizaciones` (primer nivel, roles LEAD y csm) que reúne por departamento las automatizaciones: Conversaciones (`/conversaciones?tab=automatizaciones`, admin/director) y Clientes (toques automáticos, `/students/toques`, que sale del menú de Producto). `lib/nav.ts`, `lib/auth/permissions.ts` (DEPARTMENT_ZONES.sistema, NAV_PAGES y csm), `app/[tenant]/finanzas/socios/page.tsx`, `app/[tenant]/automatizaciones/page.tsx`; test nuevo `tests/menu-configuracion-automatizaciones.test.mjs` y ajustado `tests/student-toques-automaticos.test.mjs`.

**Fase 4 · Embudos frente al periodo anterior (30-dic, Buffy) — FUSIONADO en `main`: PR #979, merge `36286967`; CI verde; rama `feat/embudos-vs-periodo-anterior` eliminada.** Compara cada etapa de la pantalla Funnels con la misma etapa del tramo anterior (mismo tamaño, justo antes): `lib/funnels/comparacion.ts` con `compararEtapas` (variación % o «sin datos antes» o «muestra corta» si el periodo anterior tiene menos de 30; nunca 0 % falso); la página pide el funnel del periodo anterior en paralelo y, si falla, la foto actual sigue viéndose sin comparación. Test nuevo `tests/metrics/embudo-vs-periodo-anterior.test.mjs`.

**Cobertura de atribución junto a ROAS y CAC (30-dic, Buffy) — FUSIONADO en `main`: PR #978, merge `2342d87d`; CI verde (format, lint, typecheck, dead code, unit tests, build, Smoke E2E y release gate); rama `feat/cobertura-atribucion-roas-cac` eliminada (local y remota).** Añade al embudo de Ads el % de gasto sin campaña y el % de ventas sin UTM o campaña junto a ROAS y coste por cierre (CAC): `coverage.salesSinCampana` en la atribución, `spendSinCampana`/`spendTotal` en `spend-range`, y dos KPIs en `AdsFunnelPanel`. Sin muestra (o «Todo el periodo» para el gasto) pinta «—», no 0. TESTED: `npm run quality`, `npm run build` y `npm run dead-code` en verde; test nuevo `tests/metrics/cobertura-atribucion.test.mjs`. NO VERIFIED en producción ni en navegador.

**Parte de visitas y eventos + embudo (27-dic, Buffy) — rama `fix/parte-visitas-eventos`, PR abierto contra `main`.** Commits `e86666dd` (visitas de pago del píxel propio y conciliación con Meta en el embudo pagado), `010ddb85` (% de caída entre etapas), `4022dad8` (visitas y leads conciliados con Meta y un solo emisor de conversiones) y `eaa4647e` (un Lead por contacto del CRM y prueba real sin duplicados con el píxel). El barrido de conversiones manda los leads del CRM (Typeform o contacto) con `event_id` determinista y un solo envío por contacto; con `CONVERSIONES_ACTIVAS` encendido la ingesta del píxel no manda Lead/Schedule a la CAPI y el píxel del navegador solo refleja `PageView`. Prueba de punta a punta en `tests/conversiones-meta-sin-duplicados.test.mjs` con un Meta local por HTTP: 2 contactos → 2 Lead y una cita → 1 Schedule, segunda pasada 0 envíos, píxel bloqueado por `emisor_unico_activo` para Lead y Schedule, tracker ejecutado en navegador simulado solo manda `PageView` al píxel y con `CONVERSIONES_CONSENTIMIENTO=asumir` el consentimiento desconocido no bloquea los envíos. Mensaje de conciliación de leads corregido: 482 en Meta frente a 124 del CRM dice 289 % más (unas 3,9 veces), no 389 %, y el párrafo ya no repite el 124 que muestra la etapa; revisado en navegador local con respuesta simulada del parte (escritorio y móvil). TESTED: `npm run quality` (format, lint, typecheck, `npm test` y `test:metrics` 812/812). NO VERIFIED en producción ni en navegador real. Pendiente decidir `CONVERSIONES_CONSENTIMIENTO=asumir` antes de encender `CONVERSIONES_ACTIVAS` (con `exigir` no saldría nada y el píxel tampoco manda negocio).

**Funnels configurables por subcuenta (26-dic, Buffy) — rama `feat/funnels-configurables`, PR #946.** Nueva pantalla `/funnels/config` (admin/dirección) y `GET/PUT /api/[tenant]/evergreen/funnels/config`: elige pasos por fuente (Meta, píxel, VSL de la propia app, CRM, GA4), su orden, el vídeo VSL de `vsl_videos` y campañas concretas. Se guarda en `integration_settings` key `FUNNELS_CONFIG` (sin migración). `lib/funnels/config.ts` (catálogo cerrado y validación); `queries.ts` acepta pasos, filtra Meta y CRM por campaña y cuenta `vsl_sessions` por vídeo (`vsl_app`); `compute.ts` acepta pasos y etiqueta; la API de funnels aplica la config. Por defecto, los pasos de siempre (los de los SOPs; ver `docs/superpowers/informes/sops-contra-pantallas.md`). TESTED: `npm run quality` (4053/4053), `npm run build`, `npm run test:metrics` (812/812). NO VERIFIED en pantalla ni en producción.

**Formación: admin y managers gestionan toda la subcuenta (26-dic, Buffy) — rama `feat/formacion-managers-rol-publico`.** `gestionFormacion` ya no limita al rol `manager` a los roles de su departamento: gestiona toda la formación y elige en cada curso qué roles la ven, igual que admin. El manager de cold calling sigue acotado a sus cold callers. Se retiró la lectura de `users.dept_overrides` para managers (`departamentosDe`). TESTED: `npm run quality` (format, lint, typecheck, 4047/4047), `npm run build` y `npm run test:metrics` (812/812). NO VERIFIED en pantalla ni en producción.

**P7-bis · Toques automáticos de clientes (27-dic, Buffy) — rama `feat/toques-automaticos-clientes`, PR contra `main`.** Secuencia de 3 correos por cliente desde la fecha de inicio de su formación: bienvenida el día 1 (fecha de inicio), mensaje humano el día 3 (inicio + 2) y recordatorio el día 7 (inicio + 6); si falta `start_date` se usa el día UTC de `created_at`. Plantillas editables `student_touch_day_1`, `student_touch_day_3` y `student_touch_day_7` en Configuración › Correos (con `{{formacion}}` y enlace al hub privado). Pantalla `/students/toques` (menú Clientes) con interruptor general y por cliente; API `GET/PUT /api/[tenant]/evergreen/students/auto-touches` con `requireTenant` + `autorizaAlumnos`. Se engancha al cron diario existente `cron/reminders` (sin cron nuevo), reclama cada envío en BD antes de mandarlo (`student_auto_touch_log`, unique por tenant/formación/toque), reintenta fallos hasta 3 veces y respeta el presupuesto de 45 s. **FUSIONADO en `main`: PR #955.** Migración `supabase/migrations/20261227140000_student_auto_touches.sql` (tablas `student_auto_touch_settings`, `student_auto_touch_log` y `student_auto_touch_optouts`: RLS RESTRICTIVE por subcuenta, sin grants a anon/authenticated, FK compuesta, default global apagado): **APLICADA Y REGISTRADA en producción el 28-dic** con `scripts/aplicar-migracion.mjs` (dry-run OK en `BEGIN … ROLLBACK` y prueba de comportamiento en transacción revertida: default `enabled=false`, `status=sending`/`attempts=1`, rechaza duplicado `(tenant_id, formation_id, touch_key)`, `touch_key` inválido, `attempts=4`, formación de otra subcuenta en log y optout, optout duplicado; trigger `updated_at`; 3 tablas con RLS activa y 1 política RESTRICTIVE cada una; anon y authenticated sin privilegios; reaplicar la DDL no falla). Verificado después en el catálogo: versión `20261227140000` registrada, 3 tablas con RLS y sus 3 políticas RESTRICTIVE. No se ejecutó el cron con la migración aplicada ni se probó un envío real con Resend. TESTED: `npm run quality` (format, lint, typecheck), `npm test` y `npm run build`. NO VERIFIED en navegador ni envío real con Resend; el cron no se ha ejecutado con la migración aplicada.

**P7-bis · KPIs de activación a 48 h y 7 días (27-dic, Buffy) — rama `feat/kpis-activacion-cohortes`, PR contra `main`.** Añade a `FilaCohorteKpi` y al CSV `con_base_48h`, `activados_48h`, `activacion_48h`, `con_base_7d`, `activados_7d` y `activacion_7d`. La ventana empieza en `start_date` (o `created_at` si falta) y la activación es la primera visita al hub o el primer hito del hub (`primera_conexion`, `primer_modulo`, `clase_asistida` o `primer_resultado`). Solo cuentan como base madura los clientes con acceso cuya formación empezó hace al menos 48 h o 7 días; sin base madura el valor es `null` («Sin datos» en pantalla, celda vacía en CSV). Revisión: `inicioFormacion` usa `parseFechaDia`, la base incluye también a quien tiene un hito aunque se le haya quitado el enlace, las definiciones separan «Han entrado» de «Activos 48 h/7 días» y el test cubre una activación del día 5 (fuera de 48 h, dentro de 7 días) y un hito sin enlace. NO VERIFIED en navegador. TESTED: test focal `tests/student-kpis-p6.test.mjs` (9/9), `npm run quality` y `npm run build`.

**P8 · Outbox de accesos con reintento y aviso rojo (27-dic, Buffy) — FUSIONADO en `main`: PR #951, merge `a83ae60e` (27-dic 22:45 UTC).** Los fallos reales del webhook de accesos (contrato firmado, conceder o revocar) se guardan en `student_access_outbox` con espera creciente (5, 30, 120 y 480 min) y el cron diario de recordatorios reintenta hasta 25 por pasada; al agotar 5 intentos quedan en `failed`. Administración, dirección, managers y CSM ven un aviso rojo fijo en todas las pantallas (`components/os/AvisosAccesos.tsx`, `GET/POST /api/[tenant]/evergreen/students/access-alerts`) con los clientes afectados, el error y «Reintentar ahora». Al confirmarse el envío se marcan `contracts.accesos_enviados_at` o `sales.course_access_granted_at/revoked_at` y se manda el correo de accesos si faltaba. **`20261227130000_student_access_outbox.sql` APLICADA Y REGISTRADA en producción el 27-dic** (dry-run OK, prueba de comportamiento en transacción revertida: guarda `contract.signed` pendiente con `last_error`, rechaza duplicado pendiente y evento inválido; verificado en producción: tabla, RLS RESTRICTIVE, sin grants a `anon/authenticated`, índices y trigger; inserción de fallo de acceso probada y revertida). Posibles: primer toque día 1/3/7, renovación 30/15/7, recorte de pantallas y pregunta tras resultado **no implementados**. NO VERIFIED en navegador. TESTED: `npm run quality` y `npm run build`. **Revisión con ojos nuevos (27-dic, Buffy):** los reintentos reclaman la fila con UPDATE condicional (`attempts` + `next_retry_at` como lease de 5 min) antes de enviar, para que cron y «Reintentar ahora» no dupliquen el webhook; el correo de accesos solo sale si el contrato aún no tenía `accesos_enviados_at` y un envío directo correcto cierra el aviso pendiente (`resolverFalloAcceso`) para que el cron no lo repita; se quitaron los fallbacks que convertían una tabla ausente en cero; el cron comparte un único presupuesto global de 8 s; el reintento manual procesa fallidos y pendientes vencidos (máx. 10, deadline 15 s, `maxDuration` 30). Probado en producción con transacción revertida: dos claims seguidos del mismo pendiente dejan 1 fila reclamada y 0 en el segundo, y un claim durante el lease devuelve 0.

**P7 · Clientes y plataforma de formación genérica (27-dic, Buffy) — rama `feat/clientes-onboarding-plataforma`, PR contra `main`.** Copy visible «Alumnos/Alumno» → «Clientes/Cliente» (sin tocar rutas `/students`, claves de BD como `audience='alumnos'` ni identificadores). Plataforma de formación genérica: `PLATAFORMAS` = GHL, Hotmart, HubSpot, Skool, Whop, propia u otra; webhook de accesos con claves `ONBOARDING_WEBHOOK_URL`/`ONBOARDING_WEBHOOK_SECRET` y respaldo en las de GHL. Avance automático del hub: al abrir un recurso o una clase se guarda el hito (`primer_modulo`/`clase_asistida`) vía `POST /api/public-hub/[token]/progreso`, y el hub devuelve `hitos` y `siguientePaso` (tarjeta «Tu siguiente paso»). Migración `supabase/migrations/20261227120000_student_plataformas_origen.sql` **APLICADA y registrada** en producción el 27-dic: dry-run y prueba de comportamiento en `BEGIN … ROLLBACK` (acepta Hotmart/HubSpot y rechaza plataforma inventada y prioridad 8); verificado después que guardar Hotmart y HubSpot en `student_formations` y `student_source_connectors` ya no falla por CHECK. No incluidos: reintentos de accesos, toques día 1/3/7, KPI de activación. NO VERIFIED en navegador. TESTED: `npm run quality` y `npm run build`.

**CB-5 · reparto de tiempo por turnos en los crons (26-dic, Buffy) — FUSIONADO en `main`: PR #942, merge `4ae6b358` (26-dic 21:54 UTC), CI verde (incluido Smoke E2E); rama `fix/crons-turno-por-integracion` eliminada (local y remota).** La migración `20261226120000_sync_runs_omitida.sql` está APLICADA y registrada en producción (versión `20261226120000`, nombre `sync_runs_omitida`; verificado el 28-dic: el CHECK de `status` incluye `omitida`). El despliegue de `main` y una pasada real de los crons quedan SIN VERIFICAR. Los 15 crons que recorrían todas las subcuentas activas reparten ahora el presupuesto solo entre quienes usan la integración, con mínimo útil y por turnos (`repartirTurno` en `lib/perf/presupuesto-cron.ts`; `ultimasEjecuciones` en `lib/integrations/sync-runs.ts` para los que registran historial; rotación diaria para los que no). Causa: 45 s / 6 subcuentas = 7,5 s cada una, por debajo de lo que necesita una sincronización (Instagram estuvo del 19 al 26-dic sin actualizar). Prueba de comportamiento en `tests/perf-presupuesto-cron.test.mjs` (1, 6 y 50 subcuentas: todas reciben turno). Revisión con ojos nuevos (mismo PR): `configsDeSubcuentas` en `lib/config.ts` lee la config explícita de cada subcuenta en paralelo; `partirPorClaves` y `ultimasEjecucionesSiHaceFalta` en `lib/integrations/sync-runs.ts` quitan el historial de turno cuando caben todas; `marcarOmitidas` y `MOTIVO_SIN_TIEMPO` en `lib/perf/presupuesto-cron.ts` declaran las omitidas sin tiempo; Instagram usa también `repartirTurno` y declara sus subcuentas sin configurar. `conversaciones-automatizaciones` corre a las 09:00 y 21:00 UTC: ese día las dos pasadas eligen a las mismas subcuentas (límite conocido, no deja a nadie fuera). TESTED: `format:check`, `lint`, `typecheck`, `npm test` (4041/4041) y `npm run test:metrics` (810/810). NO VERIFIED en producción: no se ha visto una pasada real de estos crons.

**CB-5 · Salud de datos avisa de lo que no ha corrido (26-dic, Buffy, misma rama y PR #942).** `saludDeConector` añade `atrasado` (más de 36 h desde la última pasada, con reloj inyectado) y `sin_filas` («ok» con cero filas dos días seguidos, leído con `historialPorJob`); la tabla pinta el `aviso` en ámbar. Las omisiones por falta de tiempo se registran en `integration_sync_runs` con estado `omitida` (`registrarOmitidasPorTiempo`, mejor esfuerzo; las lecturas de última pasada y de turno las ignoran). `20261226120000_sync_runs_omitida.sql` (CHECK de `status`) aplicada y registrada en producción (verificado el 28-dic): la omisión por tiempo ya puede registrarse en `integration_sync_runs`. TESTED: `npm run quality` (format, lint, typecheck, 4047/4047) y `npm run test:metrics` (812/812). NO VERIFIED en producción. CB-1 sigue bloqueado: la comprobación del permiso de Social Planner necesita el token real de la subcuenta.

**Relevo a Codebuff (26-dic, Claude Code).** Todo el trabajo está en `main`; no quedan ramas ni PR abiertos de otros agentes y las
migraciones del repositorio están aplicadas. Lo que queda, en orden y con criterios: `PENDIENTES.md`, «ENCARGO PARA CODEBUFF».
Cómo se usa la app: `docs/GUIA_DE_USO.md`.

**Conectar otra app por API o MCP (25-dic) — rama `claude/sweet-heisenberg-vb3mx2`; migración `20261225120000_conexiones_app` APLICADA en producción el 25-dic y registrada.** Pantalla en Configuración → Conectar otra app, `GET /api/conexiones/clientes` y `client_access` en el MCP, para cualquier subcuenta. Contrato en `docs/mcp-server.md`. Tipos generados con la tabla nueva. Falta: probar con una clave real.

**SEG-09 resuelto: revocado `EXECUTE` a las dos funciones trigger del journey (23-dic, Buffy) — EN `main` y aplicada.** `student_journey_asignar_paso_inicial` y `student_journey_mover_a_impagos` eran `SECURITY DEFINER` con `EXECUTE` de `PUBLIC`, `anon` y `authenticated`. Probado antes de tocar nada: llamada SQL directa como `anon` da `0A000: trigger functions can only be called as triggers` y `POST /rest/v1/rpc/<nombre>` con clave anon da 404 PGRST202 (no expuestas por PostgREST), así que no eran invocables; aun así el permiso sobraba. Migración `20261223010000` (dry-run OK, aplicada y registrada en `supabase_migrations.schema_migrations`): `REVOKE ALL … FROM PUBLIC, anon, authenticated`. Verificado en producción: `has_function_privilege` false para `anon`/`authenticated`, `service_role` conserva `EXECUTE`, los 2 triggers siguen vivos y un `UPDATE … SET status = status` sobre una cuota en mora dentro de `BEGIN … ROLLBACK` pasó sin error; advisors `anon_security_definer_function_executable` 3→1 (solo `public_tenant_branding`) y `authenticated_security_definer_function_executable` 21→19. Test nuevo en `tests/students-journey.test.mjs` (9/9 en verde).

**Seguimiento del code review por olas W0–W11 (23-dic, Buffy).** Medido contra `main`, advisors de Supabase en solo lectura, `gh run list` e `integration_sync_runs`; detalle y tabla por ola en `docs/CODEREVIEW_PLAN.md` §Seguimiento medido — 23-dic-2026. Cerradas W1, W3 (salvo residual), W4, W5, W6, W9 y W11; W0/W2/W8/W10 con bloqueos de Alex o de panel. Cambios de estado en `docs/AUDIT_LEDGER.md`: `OPS-01` resuelto (CI y workflows activos), `INT-01` resuelto (meta/meta-daily/meta-ads/instagram en ok los últimos 14 días), `REF-01` parcialmente resuelto (#667 corrige tope acumulado y clawback; falta clave de idempotencia), `W9-02` ya estaba probado en Chromium. Nuevos: `OPS-04` (el backup nocturno falla cada noche desde el 20-dic por faltar `BACKUP_DATABASE_URL` y `BACKUP_PASSPHRASE` en GitHub) y `SEG-09` (dos funciones trigger `SECURITY DEFINER` del journey aparecen ejecutables por `anon`). Sigue abierto: `OBS-01` (Sentry sin re-verificar), `W2-06`, `DEP-01`, `RUN-01`, `TRK-01`, `PERF-01` y un comentario obsoleto en `app/api/mcp/management/route.ts`.

# ✅ EN `main` desde el 29-nov (`6952fc9f`) — auditoría W0–W13 fusionada; debajo solo queda lo externo

**Code review post-merge (23-dic, Buffy) — PR #911.** Revisados los cambios fusionados hoy (#908, #907, #906, #905, #903, #883, #882, #881, #909, #910). Corregido: (1) la ficha del contacto tenía dos implementaciones duplicadas del setter (dos estados, dos efectos, dos handlers y dos fetch); ahora hay un único `puedeAsignarSetter` (`isLeadership`), una carga de setters y un `cambiarSetter` compartidos por la tarjeta de Atribución y la tabla de Agendas; (2) la ruta de facturas de comisiones leía DNI y dirección de `users` en vez de `user_private`; ahora usa `anexarPrivados` como el resto de lectores; (3) la invitación no abortaba si fallaba el código de tracking y podía crear la ficha de colaborador sin código: ahora responde 500 y borra la identidad nueva en `invite`; (4) `CommissionableMember.is_active` tipado sin cast. Tests actualizados/ampliados. TESTED en local: `npm run quality` (791 métricas), `npm run audit:production` y `npm run build` en verde.

**Prueba E2E de /students/kpis (23-dic, Buffy) — HECHA; PR #907 en `test/p6-kpis-e2e`.** Añade `tests/e2e/kpis-p6.spec.mjs` (aviso de webhook pendiente una sola vez por conector, reordenar conectores con PUT y sin GET del panel, restauración del orden, y CSV de todas y de la cohorte con NPS -100), amplía `scripts/e2e/setup-tenant.mjs` con la cohorte `E2E Mentoría · E2E Cohort` (venta real, NPS 2) y borra los secretos de webhook entrante del tenant QA; el teardown ya borra `student_formations` y `sales`. Fija además el reloj de `tests/cold-calling-reagenda.test.mjs` (`leerCitasDeContactos` acepta `ahora` opcional), que fallaba desde las 09:00Z del 23-dic por depender de la hora real. TESTED en local: `npm run quality` verde, `npm run build` OK y `npm run test:e2e -- tests/e2e/kpis-p6.spec.mjs` 3/3 con tenant temporal aislado `qa-e2e-p6-local` (borrado: 0 tenants, 0 usuarios). En CI: Quality, Build y Smoke E2E en verde con el spec nuevo (el bloqueo de `audit:production` por `domutils`/`es-toolkit` se cerró en el PR #908, que subió `resend` a 6.51.0 y `es-toolkit` a 1.54.0).

**QA visual P6 (22-dic, Buffy) — rama `fix/kpis-qa-visual`.** En navegador real, escritorio y móvil, con tenant temporal ya limpiado (0 filas, 0 usuarios): el webhook pendiente de GHL se muestra una sola vez y las descripciones de GHL/Whop ya no afirman que el webhook está activo; reordenar conectores actualiza sin pedir de nuevo el panel y conserva el scroll; el CSV de una cohorte y el de todas descarga con nombre y filas correctos. Corregido en móvil: los botones de subir/bajar ya no estrangulan el texto de cada conector; la pista de scroll horizontal de la tabla se ve también en escritorio. TESTED: tests P6 8/8, `npm run quality` (791) y `npm run build` en verde.

**Fathom: emparejador seguro y limpieza de la cola (22-dic, Buffy) — FUSIONADO Y DESPLEGADO.** Plan `docs/plan/10-fathom-cola-segura.md` completo: matcher con ventana fuerte de 15 min y amplia de 90 min, revisión humana ante dudas y nunca `no_show`; dominios internos por usuarios del tenant y omisión de reuniones sin invitado externo; limpieza en producción de **204 filas** como `descartada` con `resolved_by` y `resolved_at` (64 correo exacto de usuario, 125 mismo dominio sin usuario, 15 externas sin contacto), **0 citas modificadas** (huella md5 idéntica: 1.035 citas, 112 `no_show`, 438 `show`) y **5 externas lejanas justificadas y pendientes** (correo coincidente, única cita; negocio confirma reprogramación en Google Calendar y la hora de Fathom es la válida; 2 citas ya tienen otra reunión de Fathom); reintento actualiza candidatos, motivo y `resolved_by`; pantalla revisada visualmente sin preselección; cobertura mensual **201 de 984** citas pasadas con reunión de Fathom (**20 %**). PRs fusionados: #892 (tipos regenerados con las 4 tablas de formación y su registro RLS RESTRICTIVE), #890 (código Fathom, `874d651b`) y #891 (plan y relevo). CI de #892 y #890 en verde. Deployment de producción `dpl_FwQEMwz3oYfFjmbjCaZ5EddgZG7K`: `readyState: READY`, alias `app.scalixsystems.com`, SHA `874d651b` igual al HEAD de `main` al desplegar, `/` responde 200 (la herramienta MCP no expone `readySubstate`; el alias asignado confirma la promoción). Pendiente operativo: las 5 filas siguen pendientes para resolución manual.

**Búsqueda de colaboraciones (22-dic, Buffy) — FUSIONADA a `main`; tres migraciones pendientes de aplicar.** Pestaña nueva en Colaboraciones (`/marketing/afiliados/buscar`): buscador de influencers, empresas B2B, podcasts, canales, empleo, Google Maps y web con actores de Apify (configurables por subcuenta en Integraciones, con defaults), pipeline de prospectos con filtros (estado, plataforma, tipo, canal, país, con email, búsqueda y orden), contabilidad acumulada del embudo (contactados, respondidos, reuniones, altas y descartados; totales y por plataforma) con la RPC `colab_prospect_metricas`, ficha lateral de contacto (email, teléfono, WhatsApp, perfil/DM, mensaje editable y copiable, canal, notas, motivo de descarte), enlace o alta en CRM (`contacts_get_or_create`, deduplicado por email/teléfono normalizado) y alta estándar de colaborador (admin/director) desde la ficha; vista de tabla en escritorio y tarjetas en móvil. Migraciones `20261222100000_colaboraciones_busqueda.sql` (tablas `colab_search_jobs` y `colab_prospects`, RLS RESTRICTIVE, sin grants a anon/authenticated), `20261222110000_colaboraciones_pipeline.sql` (columnas de etapa/canal/enlaces, índices y RPC solo service_role) y `20261223000000_colaboraciones_apify_cuentas.sql` (tabla `colab_apify_accounts` con token cifrado `enc:v1:`, RLS RESTRICTIVE, `colab_search_jobs.apify_account_id` y el lease `procesando_desde`): **aplicadas y registradas en producción** (`colaboraciones_busqueda` 20261222100000, `colaboraciones_pipeline` 20261222110000 y `colaboraciones_apify_cuentas` 20261223000000); tipos y fixture sincronizados con las 3 tablas `colab_*`. La pantalla permite conectar varias cuentas de Apify por subcuenta (una por empleado, gratis o de pago): prueba el token contra Apify antes de guardar, rota por la activa con menos uso reciente y salta a la siguiente si falla o agota créditos; el webhook y la reconciliación usan la cuenta con la que se lanzó cada búsqueda. El `APIFY_API_TOKEN` de Integraciones queda como reserva si no hay cuentas conectadas. Solo admin/director/manager/marketing gestionan cuentas; el token nunca vuelve al navegador. UX: formulario de búsqueda plegable con filtros avanzados bajo «Más filtros», objetivos táctiles `min-h-10`/`min-h-9` y estado vacío con CTA. Sin cuenta activa la pantalla lo dice; no muestra ceros como si hubiera búsqueda. Verificado: tests locales y build; **no** se ha probado contra Apify real ni en navegador.

**Reconciliación de migraciones recientes y ajustes de cualificación (20-dic, Buffy).** `npm run auditar:drift`
quedó en **168 ficheros · 0 sin fila · 13 filas sin fichero** (las 13 históricas ya clasificadas). Se renumeraron en
`schema_migrations` 8 filas que se habían aplicado con la marca de tiempo del momento (mismo SQL que el fichero:
`20261215100000` mcp_reader, `20261215110000` mcp_writer, `20261215120000` mcp_roles_heredan_authenticated,
`20261216100000` guion_versiones, `20261218100000` conversaciones_analisis, `20261220100000` remitente_ghl,
`20261220140000` user_private, `20261220160000` meta_diccionario_entidades) y se fusionó la fila suelta del grant del
writer en `20261215120000` (mismo efecto). Sondas previas: `has_table_privilege` de `mcp_reader` en las 4 tablas, membresía
`authenticated` para reader y writer y `GRANT mcp_reader TO postgres WITH SET TRUE`. Se borraron 5 copias ` 2.sql`
sin seguimiento (idénticas a su original). Ajustes de cualificación: fusión que no borra datos con huecos o respuestas
mal formadas; el lead scoring usa la última respuesta legible (no la más alta) y no confunde importes con notas 1–10;
webhooks de Calendly y GHL no escriben la cualificación si la lectura previa falla; reparación de Typeform idempotente
por valor y sin retroceder; el auditor de deriva no reescribe el informe si solo cambia `_Medido:_`.

**✅ PRODUCCIÓN RECUPERADA (11-dic 11:15Z, Buffy).** El 10-dic a las 22:25:35Z Vercel bloqueó el equipo
por CPU de Fluid (`FAIR_USE_LIMITS_EXCEEDED`, `blockedDueToOverageType: fluidCpuDuration`) y todas las
rutas dieron `402 DEPLOYMENT_DISABLED` durante ~13 h. El deployment de `main` siempre estuvo `READY` +
`PROMOTED`: fallaba la cuenta, no el código. Alex pasó el equipo a **Pro**: `softBlock` es `null`, el
plan es `pro` y `/` responde 200. Detalle del incidente en `docs/FREE_TIER_OPERATIONS.md`.

**Recortes de CPU aplicados (11-dic, Buffy).** (1) **`pg_cron` 1 desprogramado** en producción:
llamaba a `cron/meta` cada 30 min y duplicaba el cron diario; medía **2.160 pasadas en 45 días
(48/día) y 7.698 s de función**. Verificado: `cron.job` queda con **0** trabajos y la última pasada
es la de las 10:00Z. El token que llevaba ese cron hay que **rotarlo** (vivía en el comando del
job). (2) **VSL**: latido 15→30 s, «viendo ahora» 30→60 s, ventana del contador 45→90 s y caché CDN
20→30 s. (3) **Investigación de Instagram**: sondeo 5→20 s. (4) **`loader.js` y `tracker.js`**: caché
de CDN de 5 min con `s-maxage` (sin él, cada visita ejecutaba una Function). Tests de VSL, `eslint` y
`tsc --noEmit` en verde. Va en el PR #826; los recortes entran en producción con ese deployment.

**Vigilante nuevo.** `.github/workflows/watchdog-produccion.yml` sondea `/` cada 15 min desde GitHub
Actions (no Vercel Cron, para no gastar la CPU que falta) y abre/cierra un issue según responda 200.
Ya está en `main`; no consume minutos de Vercel.

Regla: lo que esté listo y verde va a `main` sin preguntar. Aquí solo se listan cosas que **no** están en `main` o **no** están
aplicadas en producción, con lo que hace falta para subirlas. Al fusionarse una, se borra su fila.

**Dependencias (19-dic, Buffy) — PR #784 fusionada (`122a658b`) y desplegada.** Actualización de
`googleapis` a `^190.0.0` más los bumps de dependabot; conflictos de `package.json` y
`package-lock.json` resueltos y tipos de BD regenerados (`b17afeb8`). CI en verde y merge el 19-dic;
rama `dependabot/npm_and_yarn/minor-and-patch-164303d707` borrada (remota y local) y worktree
`/tmp/wt-dep784` eliminado. `main` local en `122a658b`; deployment `READY` con SHA
`122a658bfdda6b372850745c465fbfba1eb3deea`.

**QA manual aislado del CI (19-dic, Buffy) — PR #853 fusionada (`5d093f05`) y desplegada.** El smoke
E2E del CI ya no usa el tenant `qa-e2e`: usa su tenant propio `qa-e2e-ci` con usuarios propios
(`admin@qa-e2e-ci.test`, `colaborador@qa-e2e-ci.test`). `lib/e2e/tenant.ts` resuelve el slug y
rechaza los tenants de QA manual reservados (`qa-e2e` y `qa-manual`), así que ni el setup ni el
teardown pueden limpiar actividad ni rotar la contraseña de la QA manual. Verificado en la BD:
`qa-e2e` conserva sus usuarios y `qa-e2e-ci` existe como tenant aparte. CI completo en verde,
incluido el Smoke E2E; deployment `READY` con SHA `5d093f0560e67bff2a010180008ba95be756e2d1`.

**Estado (29-nov):** esta auditoría ya está en `main` — push directo `ab1ebae1..6952fc9f`, sin PR; Vercel construye
desde ese commit. Lo que sigue abierto abajo es solo lo que necesita acceso de Alex (`PASOS_ALEX.md` §6).

**Estado (6-dic) — Vercel vuelve a desplegar en cada push a `main`.** La Login Connection ya estaba puesta: el
`connect` respondió «already connected to your project» y no hubo que reconectar nada. Prueba con un merge real, el
#793 (`f171b984`): la integración Git creó sola el deployment `dpl_5rScsAV4eM6qwWoggGsRAp1nmBbC` (`source: git`,
`ref: main`, `githubCommitSha` = `f171b984`), con `readyState: READY`, `readySubstate: PROMOTED`, target `production`
y alias `app.scalixsystems.com`; el commit lleva status `Vercel` success y `https://app.scalixsystems.com/` respondió 200. Con eso queda cerrado el diagnóstico del 5-dic (0 deployments y 0 status para el merge #786): era la cuenta, no
el repo. El PR #788 ya está fusionado y **no** era la prueba — la prueba es el deployment del propio merge.

**Cómo se comprueba (y qué parece avería y no lo es).** `npx -y vercel@latest git connect
https://github.com/torrealex97-star/scalix-growth-ops -p growth-ops-app --scope app-b1af --yes` debe responder
«already connected»; el deployment automático se lee del v13 API (`readyState` + `readySubstate`), porque
`vercel inspect` no expone el substate. Dos cosas siguen apareciendo «apagadas» por diseño: `git.deploymentEnabled`
desactiva las ramas `dependabot/**`, `docs/**`, `feat/**`, `fix/**` y `chore/**` (por eso una rama de cierre no
genera preview), y el `ignoreCommand` salta los commits que solo tocan `docs/**`, `*.md`, `.agents/**` o
`.claude/skills/**` dejando el deployment `CANCELED` con «Canceled by Ignored Build Step» — es un salto, no un
fallo. **Medido con el propio PR #794** (merge `78eb456c`): se creó `dpl_7ErLXmnXvJzUuHmpZy5RWyeUaGgp` y quedó
`CANCELED` a las **15:22:15Z**, 6 s después de crearse; el alias de producción no se movió y siguió en
`dpl_5rScsAV4eM6qwWoggGsRAp1nmBbC`. El build **sí arranca**: la v13 da `buildingAt` `15:22:10.343Z`, porque el
`ignoreCommand` se evalúa dentro del build, tras clonar. **Los build logs** (`vercel inspect --logs`) dan la secuencia
completa, con dos muestras. El #797 (`dpl_8TdQrA7dCcQsxPRaqehFRrZsTkhW`) son 10 líneas: arranque a las 16:44:16.515Z,
clonado completado en 1,4 s, restauración de la caché de build del deployment anterior, `ignoreCommand` a las
16:44:22.069Z y cancelación 43 ms después con «The deployment was canceled because the Ignored Build Step command
returned exit code 0». El #798 (merge `8d352388`, `dpl_7yDsw9nSeHY7Zh84fGhypYaYDs38`) la repite: arranque 09:47:12.285Z,
clonado en 1,5 s, la misma caché de build (`5rScsAV4eM6qwWoggGsRAp1nmBbC`) y cancelación 135 ms después del
`ignoreCommand`. En ninguno de los dos registros hay un solo paso de instalación ni de compilación: lo que ahorra el
salto es instalar y construir, no arrancar el build ni clonar —clonado y caché sí se pagan, ~5,5 s por deployment—.
Ojo al medirlo: la v6 devuelve `buildingAt: null` para estos deployments y ese null **no** significa que el build no
haya empezado. **Regla: no repetir
`vercel git disconnect`**; sin la Login Connection el `connect` responde 400 y el
proyecto se queda sin vínculo, que fue exactamente la avería del 5–6 dic. Un commit que solo toca docs, además, no
demuestra que el despliegue funciona: la prueba tiene que tocar código.

**«También CSM» para quien vende y además hace seguimiento (10-dic, Buffy) — EN `main` (#812, merge `0da5abab`),
migración aplicada y registrada, y desplegado en producción.** El rol funcional es único (`users.role_id`), así que una
persona con rol de ventas que además lleva alumnos no cabía en el modelo: la pantalla Alumnos le salía vacía porque
`sales_select_scope` no la incluía. Ahora hay una capacidad por persona, `users.also_csm` (se marca en Ajustes →
Usuarios, «También Customer Success»): suma las pantallas de alumnos a su rol sin quitarle las de ventas —menú, Cmd+K,
el guard de pantalla (`requirePantalla`) y las tres rutas de seguimiento (`/students/journey`, `/students/course-access`,
`/sales/[id]`)—. La lectura la da la migración `20261209120000_csm_ve_alumnos.sql`: helper `is_student_staff()`
(SECURITY DEFINER, `(select …)` para InitPlan) y su rama en `sales_select_scope` y `contacts_select_scope` (solo
contactos con venta; el aislamiento entre subcuentas sigue en las políticas RESTRICTIVE). **Medido en producción** con
`BEGIN … ROLLBACK` y `set local role authenticated`: la closer de la subcuenta pasa de **2 ventas / 766 contactos** a
**57 / 771** (las mismas 57 que ve un admin); un afiliado de control sigue en **0 / 0** y el admin no cambia.
**Corregido en la revisión:** la rama reescribía la expresión entera de `contacts_select_scope` con una copia vieja y
perdía la rama `cold_caller_id` de las citas —quien se había ganado el contacto con una cita dejaba de verlo—;
restaurada y cubierta por `tests/csm-ve-alumnos.test.mjs`. Deployment del merge: `dpl_7BqgQ5mcdpmgkpqe34aWeRYcrnsb`
(`READY` + `PROMOTED`, alias `app.scalixsystems.com`, `/` 200). **NO verificado en navegador** (sin sesión de la
subcuenta). Nota de infraestructura: el preview de la rama `claude/**` murió por OOM del contenedor de build de Hobby
(`BUILD_UTILS_SPAWN_SIGKILL`), no por el código. Por eso `claude/**` pasa a `git.deploymentEnabled: false`, como
`feat/**` y `fix/**`: esos previews gastaban el único slot de build y no llegaban a `READY`. El gate de un PR sigue
siendo el job `Build` de GitHub.

**VSL: menos invocaciones por espectador (10-dic, Buffy) — EN `main` (#815, merge `7881172a`), desplegado.** Latido del
player 3 s → 15 s, sondeo de «viendo ahora» 10 s → 30 s y en pausa con la pestaña oculta, ventana del contador 15 s →
45 s y caché de CDN en el contador público (el 503 sigue en `no-store`). Cada espectador pasa de ~26 a ~6
invocaciones/minuto. **Medido en producción**: `curl -I` a `/api/vsl/live/<slug>?tenant=<subcuenta>` da
`x-vercel-cache: MISS` y luego **`HIT`**, así que el `dynamic = 'force-dynamic'` no impide la caché compartida;
`cache-control: public` (Vercel reescribe el `s-maxage` en su propia ventana). Deployment del merge
`dpl_GfSeNfrXfmaS2c4wT16iUnfxKVu4` (`READY` + `PROMOTED`, alias `app.scalixsystems.com`, `/` 200).

**Build de Vercel: tope de memoria para que producción despliegue (10-dic, Buffy) — configuración FUERA del repo.**
El 10-dic tres builds seguidos murieron por `BUILD_UTILS_SPAWN_SIGKILL` (OOM del contenedor de Hobby), incluido el del
merge `28262044`, y producción se quedó en `0da5abab`. Se añadió la variable de entorno **`NODE_OPTIONS` =
`--max-old-space-size=4096` solo en Production** (Vercel → Settings → Environment Variables; el CLI la guarda como
`Secret`). Con ella el mismo commit construyó `READY` + `PROMOTED` en ~4 min. No está en `vercel.json` porque Vercel no
lee entorno de build desde ahí: si se borra la variable, el OOM vuelve. Diagnóstico útil: los builds que morían tardaban
7–14 min en «Creating an optimized production build» (el que funciona, 2–4 min) y el reporte decía «At least one Out of
Memory event was detected».

Todo lo que depende de Alex, paso a paso: **[PASOS_ALEX.md](PASOS_ALEX.md)**.

**Journey del alumno (7-dic, Buffy) — EN `main` y desplegado (#800, merge `16e594da`); migraciones aplicadas y
registradas en producción.** La pantalla `/[tenant]/students` tiene ahora
pipeline real: catálogo de pasos por subcuenta (`student_journey_steps`), paso actual por venta
(`student_journey_progress`), vista de listado + kanban y filtros por journey, categoría y paso. Pasos sembrados en WDC
(8, con «Formación Finalizada» como cierre). Aplicadas y registradas `20261207120000` y `20261207120100` (esta segunda
devuelve `unindexed_foreign_keys` a 37, la cifra previa). INSPECTED: código y esquema vivo. TESTED: `npm run quality`
(format/lint/tsc/3035 tests + 791 de métricas en verde), `npm run build`, dry-run `BEGIN…ROLLBACK` con sonda de
comportamiento y `npm run auditar:drift` (153 ficheros registrados, 0 sin fila). VERIFIED: solo la API y el esquema por
REST/Postgres (anon recibe 42501 en las tablas nuevas, 8 pasos en WDC, sembrado idempotente). **NO verificado en
navegador**: el `next dev` local no arranca con el `.env.local` de esta máquina (`CONFIG_ENC_KEY debe tener al menos 32
bytes UTF-8`), así que el kanban no se ha visto pintado ni se ha arrastrado una tarjeta a mano.

**Catálogo editable (7-dic, misma rama, sin migración nueva).** Los pasos ya no dependen de la semilla: `POST` añade uno
(`app/api/[tenant]/evergreen/students/journey/steps/route.ts`), `PATCH` lo renombra o recibe el orden completo del
journey (`{ journey, order }`, un solo `UPSERT` por `id`), y todo se maneja desde el diálogo «Editar pasos» de la
franja de filtros (`components/students/StudentsJourneyStepsDialog.tsx`), visible para admin/director/manager. Renombrar
no recalcula el `slug` y no mueve a nadie de paso; los nombres repetidos en un journey se rechazan con 409. La semilla
queda como estado inicial de una subcuenta vacía. INSPECTED: esquema vivo de las dos tablas (`position`, `slug` único,
`CHECK` de longitud; `updated_at` sin trigger, así que la ruta lo escribe). TESTED: `npm run quality`
(`format:check` 0, `lint` 0/0, `tsc` 0, **3037/3037** tests y **791/791** de métricas) y `npm run build` con la ruta
`students/journey/steps` en la tabla de rutas. **NO verificado en navegador**: el diálogo no se ha abierto y no se ha
guardado un paso desde la UI —el `next dev` local sigue sin arrancar con el `.env.local` de esta máquina y no hay
sesión de la subcuenta—, así que el alta, el renombrado al salir del campo y el reordenar están probados solo por sus
helpers y por el `build`, no contra la BD.

**Punto de partida en «Inicio de llamada» (8-dic, Buffy).** Las alumnas ya no arrancan en «Sin paso»: la migración
`20261208120000_student_journey_inicio_llamada.sql` (aplicada y **registrada** el 8-dic) asigna a toda venta SIN progreso
el paso `roleplay_inicio_llamada` de su propia subcuenta, excluyendo reservas (`payment_plans.method = 'reserva'`), que
no son alumnas todavía. Es idempotente (`NOT EXISTS` + `ON CONFLICT DO NOTHING`), `moved_by` queda NULL porque no lo movió
una persona, y una alumna ya movida no vuelve atrás. Medido en producción (WDC): **50 filas**, todas en «Roleplay -
Inicio de llamada», 0 reservas tocadas. Además la pantalla Alumnos abre en **«Todo el periodo»** —heredaba el default
global `month` y en diciembre el kanban salía a cero porque las ventas eran de abr–nov— y los contadores del selector de
pasos se calculan sin el propio filtro de paso, para que elegir uno no ponga a cero las demás opciones. TESTED:
`npm run quality` (3037/3037 + 791/791, `EXIT=0`) y `npm run build` (`EXIT=0`). **NO verificado en navegador**: sin
sesión de la subcuenta no se ha visto el kanban pintado con las 50 tarjetas ni se ha arrastrado ninguna.

**Cierre (8-dic).** PR [#802](https://github.com/torrealex97-star/scalix-growth-ops/pull/802)
(`feat/journey-inicio-llamada`, commit `fd356379`) fusionado con merge `dfdc6165`; CI del PR entero en verde (`Format ·
Lint · Typecheck · Dead code · Unit tests` 2m54s, `Build` 4m03s, `Smoke E2E (Playwright)` 6m20s, `Release gate` y
`Secretos (gitleaks)`; `Supabase Preview` en `skipping`). Deployment `dpl_8BjnxrYGYXP6M2B83kFfWQNHEGvo`: `readyState:
READY`, `readySubstate: PROMOTED`, `source: git`, `githubCommitSha` = `dfdc6165` (el HEAD de `main`), alias
`app.scalixsystems.com` y `aliasError` nulo. En producción: `/` **200**, `/<subcuenta>/students` **307** al login y
`/api/<subcuenta>/evergreen/students/journey` **401** sin sesión.

**Paso inicial automático para matrículas nuevas (8-dic, Buffy).** Una venta nueva ya no nace en «Sin paso»: el trigger
`student_journey_paso_inicial` (`AFTER INSERT` en `public.sales` → `student_journey_asignar_paso_inicial()`, migración
`20261208140000_student_journey_paso_inicial_trigger.sql`, aplicada y **registrada** el 8-dic) escribe la fila de
`student_journey_progress` con el paso `roleplay_inicio_llamada` de la misma subcuenta. Se hizo en la base y no en el
alta porque una venta nace por cuatro vías y **solo una pasa por código compartido**: el alta manual
(`app/[tenant]/ventas/registro/nueva/page.tsx:790`, INSERT desde el navegador con RLS), la RPC
`resolve_payment_inbox` (`app/api/[tenant]/evergreen/sales/payment-inbox/resolve/route.ts`), el backfill de Stripe
(`app/api/[tenant]/evergreen/stripe-backfill/registrar/route.ts:250`) y el alta de la venta real de una reserva
completada (fila nueva con `converted_from_reservation_id`, mismo formulario de alta). El trigger es `SECURITY DEFINER`
porque el progreso solo es escribible por service-role (RLS RESTRICTIVE) y el alta manual entra con la sesión del
usuario; excluye reservas (`payment_plans.method = 'reserva'`), no pisa filas existentes (`ON CONFLICT DO NOTHING`),
`moved_by` queda NULL y **solo** actúa en INSERT: mover a alguien a «Sin paso» sigue siendo definitivo. INSPECTED: el
trigger existe y está enabled en producción (`tgenabled = 'O'`, `AFTER INSERT`, función `prosecdef = true`) y las
cuentas siguen en 57 ventas / 50 filas de progreso. TESTED: dry-run `BEGIN … ROLLBACK` con dos sondas clonadas —una
venta nueva acabó en «Roleplay - Inicio de llamada» y una reserva con 0 filas de progreso, sin dejar rastro—, y prueba
nueva en `tests/students-journey.test.mjs` que falla si el slug del trigger desaparece de `PASOS_SEMILLA`. **NO
verificado en navegador**: dar de alta una venta real y ver la tarjeta en la columna requiere sesión de la subcuenta.

**Cierre del paso inicial automático (8-dic).** PR
[#804](https://github.com/torrealex97-star/scalix-growth-ops/pull/804)
(`feat/journey-paso-inicial-automatico`, commit `b234b78e`) fusionado con merge `0663fcb7`; CI del PR entero en verde
(`Format · Lint · Typecheck · Dead code · Unit tests` 2m29s, `Build` 3m48s, `Smoke E2E (Playwright)` 6m18s, `Release
gate` y `Secretos`). Deployment `dpl_7vXzcKeexzUxvMT96C4aLErx9Rny`: `readyState: READY`, `readySubstate: PROMOTED`,
sha `0663fcb7`, alias `app.scalixsystems.com`, `aliasError` nulo. En producción: `/` **200** y `/<subcuenta>/students`
**307** al login. `npm run quality` en verde durante el gate (**3038/3038** tests y **791/791** métricas; el 3038 sale de
la prueba nueva del slug).

**Punto de partida en Onboarding, incidencias y ventas canceladas (8-dic, Buffy).** Tres cambios sobre el journey: (1)
una matrícula nueva entra en **Onboarding**, no en el roleplay — migración `20261208160100`, aplicada y registrada; el
trigger solo cambia el slug que asigna, no reasigna a nadie—; (2) categoría **Incidencias** con «Devoluciones» e
«Impagos» al final del pipeline (`20261208160000`, aplicada y registrada: se insertan en el catálogo de toda subcuenta
que YA tenía pasos, no solo en la semilla, porque la semilla únicamente siembra subcuentas vacías); y (3) la pantalla
Alumnos **excluye las ventas canceladas** además de las reservas: una matrícula anulada no es un alumno y era el origen
de las tarjetas repetidas — tres personas tenían una venta cancelada conviviendo con la buena, así que salían dos veces
en el kanban—. Mismo criterio que Ventas → Pagos, que tampoco las cuenta. INSPECTED: catálogo vivo con **10 pasos** en
orden 0–9 («Incidencias» 8 y 9, `is_terminal` sigue solo en «Formación Finalizada») y trigger con slug `onboarding`.
TESTED: dry-run `BEGIN … ROLLBACK` (venta clonada → «Onboarding»; reserva clonada → 0 filas; catálogo con los dos pasos
nuevos), `npm run quality` en verde (**3038/3038** y **791/791**) y `npm run build`. VERIFIED en la BD: la alumna con la
cuota 1 vencida y marcada en mora quedó en «Impagos» con su fila en `audit_logs` (`moved_by` NULL: la movió el agente,
no una persona). **NO verificado en navegador**: no hay sesión de la subcuenta en esta máquina.

**Cierre de Onboarding/Incidencias (8-dic).** PR
[#806](https://github.com/torrealex97-star/scalix-growth-ops/pull/806) fusionado con merge `98e330c4`; CI del PR entero
en verde (`Format · Lint · Typecheck · Dead code · Unit tests` 2m50s, `Build` 3m11s, `Smoke E2E (Playwright)` 4m55s,
`Release gate` y `Secretos`). Deployment `dpl_Dq3wtRfsQSkgffSeo9DE1g1sXTzw`: `readyState: READY`, `readySubstate:
PROMOTED`, sha `98e330c4`, alias `app.scalixsystems.com`, `aliasError` nulo. En producción: `/` **200** y
`/<subcuenta>/students` **307** al login.

**Impagos automáticos (8-dic, Buffy).** Quien tiene una cuota **vencida y marcada en mora** pasa solo a «Impagos» del
journey: migración `20261208180000`, aplicada y registrada. El disparador es la propia cuota, no un cron: un trigger
`AFTER INSERT OR UPDATE OF flagged_delinquent, status` en `sale_expected_installments` con `WHEN (flagged_delinquent AND
status = 'overdue')`. Hoy el flag solo lo escribe **marcar la cuota como morosa desde Finanzas → Morosidad**
(`PATCH /evergreen/payments/mark`, `action: 'delinquent'`); el cron de recordatorios pone `overdue` **sin** flag, así que
una cuota solo vencida no mueve a nadie. Excluye ventas canceladas y reservas, no reescribe nada si ya está en «Impagos»
y deja `audit_logs` con `origen: 'cuota_en_mora'` y `moved_by` NULL (así se distingue de un arrastre manual). Cobrar o
desmarcar la cuota **no** devuelve a nadie al paso anterior: no se guarda el paso de origen y esa vuelta la decide el
equipo. INSPECTED: trigger vivo (`tgenabled = 'O'`, `WHEN (new.flagged_delinquent AND new.status = 'overdue')`) y el
relleno de morosas ya existentes sin cambios (48 filas de progreso antes y después; 1 en «Impagos»). TESTED: dry-run
`BEGIN … ROLLBACK` —una alumna sacada de «Onboarding» y marcada en mora volvió a «Impagos» con 1 fila de auditoría, y
una venta cancelada quedó con 0 filas— y `npm run quality` en verde. **NO verificado en navegador** ni marcando una
cuota real desde Finanzas: no hay sesión de la subcuenta en esta máquina.

**Cierre de impagos (8-dic).** PR [#808](https://github.com/torrealex97-star/scalix-growth-ops/pull/808) fusionado con
merge `e3613678`; CI del PR entero en verde (`Format · Lint · Typecheck · Dead code · Unit tests` 2m43s, `Build` 2m56s,
`Smoke E2E (Playwright)` 4m49s, `Release gate` y `Secretos`). Deployment `dpl_EgbNPzUSctXzTiyiDy8bBLcdmemn`:
`readyState: READY`, `readySubstate: PROMOTED`, sha `e3613678`, alias `app.scalixsystems.com`, `aliasError` nulo.

**Ficha de la alumna (8-dic, Buffy).** El journey y los impagos se ven desde la propia ficha: en Alumnos el nombre y el
botón «Ficha» (tabla) y «Abrir ficha» (tarjeta del kanban) llevan a
`/<subcuenta>/crm/contactos/<contactId>?tab=alumno`. La ficha abre en la pestaña pedida (`?tab=`, leída de la URL en el
navegador para no exigir `Suspense`) y la pestaña «Alumno» es ahora el 360: contacto en la cabecera, engagement/NPS/
promesa/TTFV, **journey** por venta (paso y fecha), **pagos** por venta (cobrado / por cobrar / impago, próxima cuota y
cuotas marcadas en mora) y **feedback** (respuestas emparejadas con su contacto, las tres últimas). Todo va atado a sus
datos: cuotas y cobros por los `sale_id` de sus ventas (ya era así), journey por `sale_id`, feedback por `contact_id`.
La pestaña «Alumno» existe con solo tener una venta de alumna —antes exigía engagement/NPS/promesa puestos a mano, así
que una recién comprada no la tenía— y deja fuera canceladas y reservas, igual que Alumnos.

**Cierre de la ficha (8-dic).** PR [#810](https://github.com/torrealex97-star/scalix-growth-ops/pull/810) fusionado con
merge `30e6ab53`; CI del PR en verde (`Format · Lint · Typecheck · Dead code · Unit tests` 3m37s, `Build` 2m50s, `Smoke
E2E (Playwright)` 6m30s, `Release gate` y `Secretos`). Deployment `dpl_xoKCT5ufX9ssWvshr9RdbjaPMpJe`: `readyState:
READY`, `readySubstate: PROMOTED`, sha `30e6ab53`, alias `app.scalixsystems.com`, `aliasError` nulo; en producción `/`
**200** y `/<subcuenta>/students` **307**. Sin verificar visualmente la ficha: no hay sesión de la subcuenta aquí.

**Cierre del journey en `main` (7-dic).** PR [#800](https://github.com/torrealex97-star/scalix-growth-ops/pull/800)
(`feat/journey-alumnos-pipeline`, commits `7cd7c6ad` + `5033c87a`) fusionado con merge commit `16e594da`; rama borrada
en remoto y en local. CI del PR **entero en verde** (`Format · Lint · Typecheck · Dead code · Unit tests` 2m57s, `Build`
3m56s, `Smoke E2E (Playwright)` 5m56s, `Release gate` y `Secretos (gitleaks)`); `Supabase Preview` en `skipping`.
Deployment `dpl_HDdX3md7xjw7KdRXJbxMmeALV4YP`: `readyState: READY`, `readySubstate: PROMOTED`, `source: git`,
`githubCommitSha` = `16e594da` (el HEAD de `main`), alias `app.scalixsystems.com` asignado y `aliasError` nulo. En
producción: `/` responde **200**, `/api/<subcuenta>/evergreen/students/journey` y `…/journey/steps` responden **401** sin
sesión (la ruta nueva existe; una inexistente daría 404) y `/<subcuenta>/students` responde **307** al login, como
cualquier pantalla privada. Catálogo medido en la BD de producción: **8 pasos** en orden (posiciones 0–7, «Formación
Finalizada» con `is_terminal`) y `student_journey_progress` con **0 filas** —nadie movido todavía—. **NO verificado en
navegador**: sin sesión no se ha visto la pantalla pintada ni el diálogo «Editar pasos» en funcionamiento; lo verificado
es el deployment, las rutas y los datos.

**Aprendizajes del cierre de BD (29-nov):** las reglas para no repetir los errores de la
reconciliación están en `AGENTS.md` §«Reglas de migraciones, advisors y deriva» (registrar solo con
efecto verificado en catálogo, filas huérfanas clasificadas una a una, advisors contados por
identificador, cifras de informes generadas, pooler local, limpieza de `.next`). Dos más del turno de
cierre: **una fila registrada no prueba que el cuerpo corrió** (manda la sonda de efecto) y **un
`REVOKE` se decide contando políticas y se verifica por capacidad**, y **el informe de `auditar:drift` se
commitea crudo** y el generador no lo reescribe si solo cambia la marca `_Medido:_`, así que correrlo
dos veces deja el árbol limpio; y **las capturas de verificación visual van a `verificacion-visual-*/`
(ignorado)**. El porqué, en `docs/decisions/log.md` (cuatro entradas del 29-nov).

**Base de datos cerrada el 29-nov (medido contra el proyecto real vía MCP, no leído del repo).** Las dos versiones
pendientes ya están en `supabase_migrations.schema_migrations` (**127 filas**): `20260921110000` aplicada de verdad
—`fathom_match_review.contact_id` existe con `ON DELETE SET NULL`, índice parcial creado y **69 de 177** filas
vinculadas; las 108 restantes son correos de personas sin ficha, así que quedan a NULL por diseño— y `20260919231000`
registrada **sin** re-ejecutar su cuerpo (el índice HNSW y la híbrida ya estaban; su `CREATE OR REPLACE` habría revertido
la variante de 5 argumentos, hoy envoltorio de la de 6 con `p_types` y gate de subcuenta). Dry-run previo
`BEGIN … verify … ROLLBACK` en ambos casos. `npm run tipos:bd` regenerado y commiteado: `lib/types/database-generated.ts`
(147 relaciones) ya incluye `contact_id`, así que el upsert de Fathom deja de fallar con 42703. **Sigue abierto de BD:**
`W2-01` (**resuelto también el 29-nov**: 151/151 ficheros registrados y las 13 filas sin fichero
clasificadas con evidencia en `docs/AUDITORIA_DRIFT_MIGRACIONES.md`; se aplicaron `20261110110000_cold_calling`,
que estaba sin aplicar y dejaba sus 3 tablas inexistentes con 43 referencias en `lib/cold-calling/*`, y
`20261129120000_cold_calling_indices_fk.sql`, que cubre las 6 FKs que el advisor marcó y devuelve
`unindexed_foreign_keys` a 31. Los dos hallazgos conocidos de advisors siguen presentes y documentados:
`auth_leaked_password_protection` y `anon_security_definer_function_executable` en `public_tenant_branding`;
comparación completa en `docs/AUDIT_LEDGER.md` §«Advisors, hallazgo por hallazgo»). **`W2-04` cerrado el 29-nov
con `20261129134000_revoke_anon_write_grants.sql`:** `anon` se queda solo con `SELECT` (114 tablas) y
`authenticated` pierde `TRUNCATE` (0 de 122), con dry-run `BEGIN…ROLLBACK`, advisors contados antes y después
(security 6/3/1/18/1 sin cambios; `unindexed_foreign_keys` sigue en **31**) y `SELECT` público intacto
(`vsl_videos` y `public_tenant_branding` siguen legibles por `anon`). **Data repair `20261009200000` aplicado el
29-nov** con autorización del dueño: 9 ventas enlazadas en 1 tenant (7 filas de comisión con base afectada),
0 candidatas restantes y 0 enlaces inconsistentes. De BD solo queda `W2-06` (interruptor del panel de Auth).

# TABLERO — Reclamado: code review por secciones, olas W0–W11 (27-nov, Buffy)

**Reclamado (14-dic, Buffy): pull de Calendly — el teléfono sale también del formulario.** Causa medida en
producción (WDC, 90 días): 428 citas traían la respuesta «¿Cuál es tu número de teléfono?» y el pull solo leía
`invitee.text_reminder_number`, así que el contacto quedaba sin número. Un helper (`telefonoDeRespuestas` en
`lib/qualification.ts`) lee las respuestas para el pull y para el webhook. Rama `fix/calendly-telefono-formulario`;
ficheros: `lib/qualification.ts`, `lib/integrations/citas-sync.ts`,
`app/api/[tenant]/evergreen/webhooks/calendly/route.ts`, `tests/citas-sync-telefono-formulario.test.mjs`. Sin cambios
de datos: el histórico se rellena solo en la siguiente pasada que relea cada cita. Añade también la comprobación
`revisarFormulariosCalendly` (`lib/metrics/formulario-calendly.ts`, `tests/calendly-formulario-corto.test.mjs`):
aviso de calidad de dato en el brief cuando un calendario de Calendly trae menos respuestas que el formulario
habitual; `lib/metrics/consulta.ts` suma `external_source` a la lectura de citas.

| Agente                                                                                                                         | Qué                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Rama                                                                                                               | Ficheros / tablas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Fecha  |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Buffy                                                                                                                          | **Automatizaciones de conversaciones sobre GHL**: reglas por palabra clave, origen (comentario/seguidor/privado) y primer mensaje; acciones de mensaje, etiqueta, modo IA, estado y una espera con cola de salida; pantalla en Conversaciones › Automatizaciones; sin API directa de Meta (se podrá enchufar al mismo motor). Límites por subcuenta atómicos con RPC y candado; cancelación segura ante reintentos y carreras; revisión de idempotencia, límites y ventana de 24 h. **Estado 19-dic**: PR #850 fusionada en `main` (`40258998`); la migración `20261218120000` está **aplicada y registrada en producción** (`schema_migrations`, nombre `conversaciones_automatizaciones`). La rama sigue viva con la PR #851 abierta (UX móvil y estados de error). Dry-run `BEGIN…ROLLBACK` (18-dic) OK: aislamiento A/B, límites 200/200/1, restricciones y advisors sin cambios; corregido el grant de `authenticated` (solo SELECT, sin REFERENCES/TRIGGER). | `feat/conversaciones-automatizaciones-ghl`                                                                         | `supabase/migrations/20261218120000_conversaciones_automatizaciones.sql`, `lib/conversaciones/automatizaciones*.ts`, `lib/conversaciones/seguimientos.ts`, `app/api/[tenant]/evergreen/conversaciones/automatizaciones/route.ts`, `app/api/[tenant]/evergreen/cron/conversaciones-automatizaciones/route.ts`, `app/[tenant]/conversaciones/AutomatizacionesTab.tsx`, webhook `ghl-mensajes`, `eco.ts`, `docs/CONVERSACIONES.md`, `docs/ACTIVE_HANDOFF.md`, `tests/conversaciones-automatizaciones.test.mjs`, `tests/fixtures/tablas-con-subcuenta.json`, `tests/fixtures/supabase-memoria.mjs`, `vercel.json`, `lib/ops/sync-health.ts`                                                                         | 18-dic |
| Buffy                                                                                                                          | Code review por secciones según `docs/CODEREVIEW_PLAN.md` (v2): **W0/W1 cerradas; W2 auditada; W3, W4 y W5 implementadas; W6–W11 barridas** con los hallazgos corregidos y los bloqueos con ID                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `feat/formacion-pantallas-por-miembro`; los 8 de Instagram van en `fix/instagram-presupuesto-2026-11` (`592423bf`) | `lib/{auth,instagram,meta,testimonios*,carruseles,commissions,tenants,e2e,conversaciones}`, `app/[tenant]/{login,layout,settings/subcuentas,crm,conversaciones,tasks,students}`, auth API (callback/recover/set-password), `app/api/[tenant]/evergreen/{collections,refunds,sales,appointments,tasks,students,contacts,cron,ai,organic,webhooks}/**`, `app/api/{vsl,security}/**`, `components/os/QualificationInsights.tsx`, `components/vsl/VslPlayer.tsx`, `lib/funnels/queries.ts`, `tests/{auth-lecturas-fallidas,vsl-contador-hueco,comisiones-reconciliacion-fallos,dinero-lecturas-fallidas,agenda-lecturas-fallidas,crm-w4-fail-closed,tenant-readiness-hueco,cron-presupuesto-global}.test.mjs`, docs | 27-nov |
| Buffy                                                                                                                          | Auditoría del lote del tercer barrido: distinción error/ausencia y matriz de reversión; W9-02, STD-02 y la parte de repositorio de DB-02/W2-03                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `feat/formacion-pantallas-por-miembro`                                                                             | `tests/{fail-closed-distincion-w13,ui-contraste-subcuentas}.test.mjs`, `tests/fail-closed/*`, `lib/instagram/sync.ts`, `app/globals.css`, `app/[tenant]/settings/integraciones/page.tsx`, `supabase/migrations/20260921110000_f6_…sql`                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | 28-nov |
| **Atribución: colaboradora y ads (10-dic, Buffy) — EN `main` (#817, merge `b541ff82`) y desplegado.** Tres causas raíz medidas |
| sobre producción (WDC): (1) los enlaces de colaboradora llevan `?utm_content=CODIGO&ref=CODIGO`, pero                          |
| solo se resolvía `ref`; al perderse por el formulario, **16 de 18** toques con código de noviembre (y                          |
| **5 de 5** de diciembre) quedaban con `collaborator_id` NULL aunque la mitad tenía cita viva, así que                          |
| las pantallas los etiquetaban por su canal (tiktok/IG + medio orgánico = «Orgánico»); ahora                                    |
| `ref-signal` lee el código de `utm_content` (forma de código, no un nombre de anuncio) y el webhook de                         |
| Calendly lo resuelve también desde el toque, con el cutoff de agosto y sin atribuir cancelaciones.                             |
| (2) `source` es el origen de REGISTRO (typeform/calendly/ghl_import) y mandaba como canal: los leads                           |
| de Meta se agrupaban como «typeform»; ahora manda `utm_source` y el origen de registro se descarta.                            |
| (3) el `utm_source` de Meta es el ID de campaña (`120252786405750750`) y `isPaidSource` solo entendía                          |
| alias, así que todo el tráfico pagado quedaba fuera de «Solo tráfico pago»; ahora el ID numérico                               |
| (12+ dígitos) cuenta como pago. Además la tabla «Actividad por fuente/anuncio», sus KPIs y la                                  |
| cobertura de Atribución **nunca se llenaban**: `setFunnelInputs` no se llamaba con los datos ya                                |
| cargados, y las columnas first/last se mapeaban desde el toque vigente.                                                        |
| **Histórico reparado (10-dic, autorizado por el dueño):** se ejecutó el backfill existente                                     |
| `attribute_ghl_contacts_for_collaborator` para WDC (perfil Noelia Zazo, código `NU8BPREX`) y                                   |
| atribuyó **18** contactos, cada uno con su fila en `audit_logs` (`via=ghl_backfill_trigger`). Quedan                           |
| **14** sin atribuir **a propósito**: **10** con `collaborator_attribution_blocked` (un admin lo                                |
| bloqueó y el trigger lo respeta), **3** cuya única cita está `cancelled` (regla «solo agendaron») y                            |
| **1** con fecha real anterior al corte del 1-ago-2026. Las comisiones de ventas anteriores **no** se                           |
| recalculan solas: eso es un reconciliado de dinero aparte. Deployment del merge:                                               |
| `dpl_AF8rnNyPt9roDE84aYguv1yDCvr2` (`READY`, target `production`, alias `app.scalixsystems.com`);                              |
| `/` **200** y `/<subcuenta>/marketing/adquisicion/atribucion` **307** al login (la ruta existe).                               |
| CI del PR entero en verde (`Format · Lint · Typecheck · Dead code · Unit tests` 2m51s, `Build` 3m32s,                          |
| `Smoke E2E (Playwright)` 6m16s, `Release gate` y `Secretos`). Regresión en **#818** (`328479d0`),                              |
| sobre la propia pantalla: falla si `setFunnelInputs` deja de recibir los datos o si las barras vuelven                         |
| a pintar el origen de registro en vez del canal; control negativo medido (con cada caso roto a mano,                           |
| `pass 5 / fail 1`; restaurado, `6/6`). **Pendiente:** sin sesión de la subcuenta, la pantalla no se ha                         |
| visto pintada.                                                                                                                 |

### Orígenes de registro: lista medida en producción (10-dic, Buffy)

Medición sobre `contact_attributions` primarias de WDC (481 filas). `source` más frecuentes:
`ghl_import` 129 · `typeform` 115 · ID de campaña de Meta `120252786405750750` 51 · `ghl` 50 ·
`direct` 32 · `Direct traffic` 26 · `tiktok` 26 · `Referral` 10 · `IG` 8 · `instagram` 7 ·
`linktr.ee` 6 · `test` 4 · `admin_override` 3 · `chatgpt.com` 3 · `Social media` 3 · `Tk` 3 ·
`CRM UI` 2 · `google` 1 · `Organic Search` 1 · `meta_ads` 1 · host del formulario LeadConnector 1.
`utm_source` con más filas: nulo 209 · ID de Meta 120 · `direct` 42 · `Tk` 29 · `tiktok` 26 · `IG` 24.

Decisión (`lib/contacts/canal-alias.ts`): la lista de orígenes de registro queda SOLO con valores
medidos o escritos por el código — `ghl`, `ghl_import`, `typeform`, `calendly`, `manual`,
`admin_override`, `CRM UI`, `test` y el host del formulario. Se retiraron los inventados que nadie
escribe (`api`, `import`, `webhook`, `formularios`…). `Referral`, `Organic Search`, `Social media`,
`Direct traffic` y `meta_ads` NO se descartan: son tráfico real; se traducen en `etiquetaDeCanal`
(`Directo`, `Referido`, `Búsqueda orgánica`, `Social`, `Meta Ads`) para que sumen en una sola barra.

Repaso posterior (#820): la forma del ID de Meta vive solo en `esIdMetaEnFuente` (la usaban
`lib/ads/funnel.ts` y `lib/appointments/lead-origin.ts` con su propia copia de la regex), la etiqueta
del hueco es `SIN_ATRIBUCION` exportada por `lib/analytics.ts` (antes el page repetía el literal), y las
agendas del embudo se mapean al contacto canónico como ya hacían ventas y toques — sin eso, la cita
fusionada caía en «Directo / Sin atribuir».

**Cierre con commits (29-nov, rama `feat/formacion-pantallas-por-miembro`).** Lo que los cierres de
abajo describían como «en el árbol, sin commitear» ya está commiteado encima de `45d895e5`, en tres
tramos, y **no queda ninguna ruta segurada modificada** (`git status --porcelain -uno` vacío):

| Commit     | Qué contiene                                                                                                                                                                                                                                                                                                                                          |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `6d9f9542` | W9-02 medido en Chromium (`scripts/verificar-ui-subcuentas.mjs` + `npm run audit:ui` + `tests/ui-contraste-subcuentas.test.mjs`), guard `tests/migraciones-versiones-unicas.test.mjs`, las dos migraciones renombradas (**149 ficheros / 149 versiones únicas**), `app/globals.css` y los cuatro docs de la auditoría                                 |
| `d0ce92b1` | **118 rutas**: una lectura fallida deja de leerse como dato válido — webhooks que responden 500 en vez de 401/200, rutas con 500 en vez de lista vacía/403/404, guardas de dinero en comisiones/cobros/devoluciones, `lib/*` (Instagram, Meta, conversaciones, forms, YouTube, tracking, privacidad) y 9 pantallas con «fuente ilegible + reintentar» |
| `983df2db` | **22 ficheros**: 15 tests de regresión fail-closed (W3–W13: dinero, CRM, marketing, analítica, agenda, admin, lecturas por rol, presupuesto de cron) y 7 stubs deterministas (`tests/fail-closed/*`)                                                                                                                                                  |

Gates medidos sobre ese árbol exacto: `npm run quality` **EXIT=0** (`format:check` 0, `lint` 0/0,
`tsc` 0, `npm test` **2959/2959**, `test:metrics` **789/789**) y `npm run audit:ui` **EXIT=0**
(4,70:1 en claro, 6,76:1 en oscuro, anillo de foco de 4 px en ambos temas, con los modos de fallo
saliendo en 1/2 y no en verde). Ya en `main`: push directo `ab1ebae1..6952fc9f` el 29-nov, sin PR. Los «sin commitear» de los
cierres del 27–28-nov quedan superados por este bloque; lo que sigue abierto es lo externo, no código.

**Sin seguimiento y FUERA del commit (no borrar: no es de esta auditoría).**
`components/carruseles/{SlideDemo,SlideMenu,SlideTexto}.tsx`,
`hooks/{useSlideFondo,useSlideNavigation,useSlideTexto}.ts` y
`lib/carruseles/{theme,validaciones,zonaSegura}.ts` son **9 fuentes reales** del carril de carruseles
(fechadas 6-nov, ninguna importada fuera de ese racimo, nunca commiteadas): no son artefactos
generados, así que no se borran ni se commitean a ciegas — **decisión del dueño** integrarlas con su PR
o borrarlas. Las **3 capturas** `verificacion-visual-778/{azul-dashboard-oscuro,wdc-dashboard-oscuro,wdc-pagos-oscuro}.png`
son artefactos locales de una verificación visual y desde el 29-nov caen en `verificacion-visual-*/`
(`.gitignore`), así que ya no aparecen en `git status`.

**Lo que solo puede hacer Alex** está paso a paso en `docs/PASOS_ALEX.md` §6: aplicar y registrar las
dos versiones renombradas (y conciliar el historial de `W2-01`), más `OPS-01`, `OBS-01`, `INT-01`,
`REF-01`, `PERF-01`, `TRK-01(a)` y `W2-06`.

**Verificación final e independiente (29-nov).** Primero sobre `3e27065d` (rama) y repetida sobre `main` tras la fusión,
con estos recuentos medidos, no heredados:
`npm run quality` **EXIT=0** (`prettier` limpio, `lint` 0/0, `tsc` 0, `npm test` **2959/2959**, `test:metrics`
**789/789**) y `npm run audit:ui` **EXIT=0** (**4,7:1** en claro, **6,76:1** en oscuro, anillo de 4 px), con los modos
de fallo también re-medidos: `--fracaso=token` → 1, `--fracaso=foco` → 1, `--fracaso=errat` → 2, normal → 0.
Contrastado contra git: los tres hashes del bloque anterior existen y son ancestros de `HEAD`; `118`/`22`/`3` ficheros
por commit; `149` ficheros y `149` versiones de migración; `15` tests + `7` stubs; **0** rutas seguradas modificadas;
las **12** rutas sin seguimiento son exactamente las listadas arriba. (En ese momento aún no había push; hoy está en
`main` y desplegado, ver el párrafo de fusión y la revisión final.) Tres imprecisiones
corregidas en esta pasada, sin borrar histórico: el encabezado de `docs/PASOS_ALEX.md` decía «todo está en `main`»
antes de que la auditoría estuviera fusionada, las cifras de drift iban sin fecha de medición, y la fila `W2-04` daba solo el
`REVOKE` sin el `ALTER DEFAULT PRIVILEGES` ejecutable.

**Revisión final sobre `main` (29-nov, commit de código `6952fc9f`).** Medido en esta pasada sobre `main`:
`npm run quality` **EXIT=0** (`# tests 3026 / pass 3026 / fail 0`, `test:metrics` **791/791**, `tsc` 0, `lint` 0/0,
prettier limpio), `npm run audit:ui` **EXIT=0** (**4,7:1** claro, **6,76:1** oscuro, anillo 4 px) y `npm run build`
**EXIT=0** (compilado y 20/20 páginas). Producción: el deployment de `189abe85` (docs-only sobre el merge `a472ba20`) está **`READY` + `PROMOTED`** con alias
asignado en Vercel (proyecto `growth-ops-app`); los commits de docs posteriores los descarta el `ignoreCommand` con
`CANCELED` («Ignored Build Step»), así que el alias no se mueve a un build de solo markdown. Sin marcadores de conflicto en el árbol y una sola copia de cada lógica
fusionada (`reconcileSaleCommissions`: un `let deleted`, un `saleError`; YouTube: una llamada a `uploadReelToYoutube`
con packaging y deadline, y un solo `#Shorts`). **Rectificación de la misma pasada:** la frase «el repo no
mantiene tipos generados» era falsa —hay `npm run tipos:bd` (`scripts/generar-tipos-bd.mjs`), que regenera
`lib/types/database-generated.ts` desde el OpenAPI vivo y se commitea—; el §6 de `PASOS_ALEX.md` y las filas
`DB-02`/`W2-03` del ledger ya ordenan regenerarlo y commitearlo después de aplicar las migraciones.

**Fusión con `main` y recuentos vigentes (29-nov).** Antes de subir se fusionó `origin/main` (5 commits: #779/#780 de
comisiones, #781 de contenido y #782/#783 de crons en Vercel Cron) con tres conflictos reales, resueltos conservando
ambas verdades: en `reconcileSaleCommissions` quedan la guarda de lectura de la venta y el borrado diferido con
restauración de la rama, más el filtro `soloUsuarioId` y el retorno de atribución de `main`; en YouTube conviven el
packaging de `main` y el deadline de la rama (`paqueteShort` + presupuesto), y el `#shorts` no se duplica. Gates
re-medidos sobre la fusión: `npm run quality` **EXIT=0** con **`# tests 3026 / pass 3026 / fail 0`** y
`test:metrics` **791/791**; `npm run audit:ui` **EXIT=0** con 4,7:1 / 6,76:1 y anillo de 4 px. Los 2959/789 de arriba
son la medición **previa** a la fusión; los vigentes son 3026/791.

Estado W0–W11 (27-nov, cierre): plan v2 publicado y las once olas barridas. **Gates completos,
medidos de punta a punta**: `npm run quality` → **EXIT=0** (`tsc` 0 errores, `npm test`
**2882/2882**, `format:check` 0, `lint` 0/0, `test:metrics` 789/789); `npm run build` **EXIT=0**;
escáneres de escrituras ciegas **581 vigiladas / 0 ciegas** (1070 ficheros), queries de tenant
**710 revisadas / 0 candidatos** y columnas fantasma **tier1 0** (tier2 13: solo `DB-02` es real).
Los 8 ficheros de Instagram salieron del árbol a `fix/instagram-presupuesto-2026-11` (`592423bf`,
sobre `origin/main`, sin push): aquí ya no quedan modificados.
`DB-01` quedó aplicada y registrada en producción, con su `NOTIFY pgrst, 'reload schema'`.

**Los «cuelgues» no eran del código** (`OPS-02`): (a) las ejecuciones morían en el tope de la
herramienta, y (b) el árbol instalado tenía Sentry 11.10.0 frente a 11.14.0 del lockfile, y
`require('@sentry/node')` entraba en un require circular infinito (>180 s, 100 % CPU) que tumbaba
`tests/sentry-build-config`. Reparado con `npm ci` (árbol exacto del lock) y restaurando
`react-icons` (no declarado; lo usa el untracked del otro hilo). `package.json` y `package-lock.json`
**sin cambios**.

**Cierre del barrido manual de superficie admin (28-nov, sin commit, HEAD `45d895e5`):** leídas a mano
las 11 rutas de `app/api/[tenant]/evergreen/admin` y las 3 de `.../auth`. Dos defectos reales
corregidos: `ADM-01` (`backfill-stripe-sales`: seis lecturas que decidían sobre un hueco —usuario y
pertenencia, plan, venta y cobro existentes—, sin presupuesto global y sin validar el cuerpo) y
`ADM-02` (siete rutas admin respondían 403 «No autorizado» cuando fallaba la lectura de
`users.roles`). Regresión: `tests/admin-backfill-fail-closed.test.mjs` (5). Veredictos por ruta y
descartes con motivo en `docs/AUDIT_LEDGER.md` §Cierre del barrido manual y
`docs/DECISIONES-PENDIENTES-ALEX.md` §W1 · Superficie admin.

**Cierre del criterio de «hecho» (28-nov):** publicado el mapa **inventario → veredicto** en
`docs/CODEREVIEW_PLAN.md` §Inventario → veredicto. Comprobado que **43/43** rutas sin marcador de
auth (y las 8 sin ningún marcador textual: `ver-como/salir`, `auth/{callback,set-password}`,
`webhooks/{lanzamiento,typeform}`, `mcp`, `mcp/oauth/token`, `webhooks/apify`) tienen fila
`RT-01…RT-53`; `@ts-ignore` 0; `console.log` 6 (5 telemetría `evt:` descartada, 1 en la rama de
Instagram); `select('*')` 117/133 con **0 añadidas** por este trabajo; y el «83 TODO/FIXME» de la
línea base era **0 marcadores reales** (`STD-06`). Defecto nuevo corregido en el barrido: `LCH-02`
(`resolverContacto` del webhook de lanzamiento respondía 200 «no se identificó» ante un fallo de
lectura y GHL no reintentaba; ahora 500 con el centinela `'error'` de Typeform). Gates: `npm run
quality` **EXIT=0** (`npm test` **2927/2927**, `test:metrics` 789/789, `tsc` 0, `lint` 0/0,
`format:check` 0), escrituras ciegas **581 ok / 0**, tenant **710 / 0 candidatos** y columnas
fantasma **tier1 0**.

Correcciones de W1: fuera los `any` de Meta/Instagram/testimonios/carruseles/OS y del recuento E2E;
`console.log` de GHL e Instagram en formato `evt:`; `/api/vsl/live` devuelve 503 con
`code: 'contador_no_disponible'` y el player muestra «No se pudo leer el contador» + Reintentar;
`/api/vsl/identify` valida UUID, exige `Origin`/`Referer` autorizado (allowlist del pixel por
subcuenta, 403 sin origen) y devuelve 404 si la sesión no existe; y el
fail-closed de autorización (`SEG-02`): un fallo de lectura en `requireTenant`, `requirePantalla`,
login, callback o recover deja de ser 404/403 o un cierre de sesión y pasa a ser 500 (helper
`lib/auth/lectura-acceso.ts`, **16 tests de regresión**). Las 27 rutas sin guard por grep quedaron
clasificadas (tabla RT-01…RT-27 del ledger): todas tienen token, firma, rate limit o son públicas de
solo lectura. `W1-01` (`tenantsReadiness`) quedó resuelta con `null` + «s/d» y
`tests/tenant-readiness-hueco.test.mjs`.

**Cierre de W1 (turno 3, árbol de `2ddc1f4d`, sin commit nuevo):** seis huecos más de la MISMA clase
de `SEG-02` en la puerta de admin/MCP —`authorize` redirigía a un `/login` inexistente (bucle del
middleware), el layout llamaba «sin perfil» a un fallo de red, `reset-password` respondía «no
pertenece a esta subcuenta» a un fallo de lectura, `ver-como/estado` borraba el banner (única salida
de una sesión ajena) ante un error, `ver-como/entrar` podía abrir una sesión sin auditoría y
`regenerate-tracking-codes` devolvía 404—, todos con test en `tests/auth-lecturas-fallidas.test.mjs`
(16/16) y filas `W1-02…W1-07`/`OPS-03` en `docs/AUDIT_LEDGER.md`. Gates de cierre (27-nov, con `DB-01` ya aplicada): `npm run quality` **EXIT=0** y suite
**2879/2879**; `tsc` **0** (tras borrar 43 duplicados `* 2.ts` que iCloud había
dejado en `.next` y rompían el typecheck con TS2300), `lint` 0/0, `format:check` 0, `build`
**EXIT=0**, `test:metrics` 789/789, escrituras ciegas **0**, queries de tenant **0 candidatos**.
**NO está commiteado**: el checkout es compartido y hay trabajo de otra hebra sin commitear.
Bloqueos: facturación de GitHub (CI y 11 crons parados), DSN de Sentry sin verificar y sesión QA para los E2E.
(La migración de `DB-01` quedó **aplicada y verificada en producción el 27-nov**; ver la sección siguiente.)

### ✅ RESUELTO — `20261121100000_formacion_pantallas.sql` aplicada y verificada en producción (27-nov)

Aplicada el 27-nov con el contenido **íntegro** del fichero (md5 `037f59d41031ed9dda997241b626942b`, 2127 bytes, las
2 sentencias del fichero) y su registro `20261121100000 = formacion_pantallas` en `schema_migrations` en la **misma
transacción**; después `NOTIFY pgrst, 'reload schema';`. Verificado en el esquema vivo: columna
`training_lessons.panel_hrefs` (`text[]`), CHECK con la regex y la guarda `..`, las 3 lecciones existentes en `NULL`,
ninguna fila de prueba y ningún índice nuevo; el alta real de una lección con `/dashboard` + `/comisiones?tab=1` se
comprobó y se borró dentro de la transacción; sonda REST con `anon` → `401 42501` (permisos), no `42703` de columna
inexistente. Gates: suite **2879/2879**, `tsc` 0, escáner de columnas fantasma **tier1 0**. **Ya no bloquea el
merge.** Detalle y secuencia en `docs/AUDIT_LEDGER.md` (`DB-01`).

### W2–W11 (barrido del 27-nov, mismos gates)

Medido de punta a punta tras W6: `npm test` → **2873 tests, 2872 verdes**, EXIT=1 solo por
`DB-01`; `tsc --noEmit --incremental false` → **0 errores**; `lint` 0/0; `format:check` 0;
`test:metrics` 789/789; escrituras ciegas **0**; queries service-role sin tenant **0 candidatos**;
`knip` 10 ficheros/31 exports/8 tipos/3 devDeps sin usar (solo informa); `npm run build` **EXIT=0**.

**W3 · Dinero (implementación, 27-nov).** Diez hallazgos corregidos: `COM-01/02/03`, `MON-01…06`,
`CON-01`. Los siete nuevos (`COM-02/03`, `MON-03…06`, `CON-01`) cierran lecturas de dinero que
degradaban a «no hay nada»: pagos/cuotas, cobro existente, comisiones liquidadas, factura pagada,
venta/contrato previo, plantillas, reglas de comisión, perfil de empresa y atribución. La
reconciliación de comisiones ahora calcula todo antes de borrar y restaura si el INSERT falla.
Regresión: `tests/dinero-fail-closed-w3.test.mjs` (18 tests, unitario + estáticos). `REF-01` sigue
bloqueado por la decisión A/B/C; nada más de W3 queda pendiente.

**W4 · CRM, agenda y conversaciones (implementación, 27-nov).** Diez hallazgos: `AGD-01` (ya
cerrado) más `CRM-01` (PATCH de contacto borraba campos personalizados si fallaba la lectura),
`CRM-02` (versiones de formulario/orden de campos/actividades y validación de dirección y
duración), `TASK-01` (duplicados por email posterior al INSERT; zod; tablero vacío ante error),
`STU-01` (acceso al curso concedido sin webhook configurado/OK), `CONV-01` (configuración ilegible
pintada como default), `CONV-02` (borrador borrado al no poder releer el evento), `CONV-03`
(orquestador sin tope/historial/idempotencia si fallaba una lectura), `CONV-04` (conversación sin
`contact_id` y bandeja sin reintento) y `CRM-03` (ficha/notas/agendas/alumnos pintados como
vacío/cero). Regresión: `tests/crm-w4-fail-closed.test.mjs` (**13/13**); no sustituye a E2E.

**W5 · Marketing y captación (implementación, 27-nov).** Ocho hallazgos: `FRM-01` (loader público
fallaba a 404 y saltaba el tope), `FRM-02` (admin de formularios: counts/clon/slug/versión/publicación),
`FRM-03` (webhooks de formularios y topes), `FRM-04` (submit/sesión/feedback), `MKT-01` (orgánico
como vacío), `TST-01` (slug/orden de testimonios) y `LCH-01` (checklist/pieza/confirmación de
lanzamientos) y `AFI-01` (asignación de afiliados). Regresión: `tests/marketing-w5-fail-closed.test.mjs` (**9/9**).

**W6 · Analítica (implementación, 27-nov).** Cuatro hallazgos: `KPI-01` (KPI automático devolvía
ceros si fallaba una lectura y el panel del closer podía guardarlos; ahora 500 y sin upsert con
`auto` vacío, con error/Reintentar en la pantalla), `MET-01` (la cobertura de atribución del brief
pintaba «0 de 0» si fallaban los counts; ahora `null` + fuente con error) y `DH-01` (el historial
de syncs convertía cualquier error en «nunca ejecutada»; ahora solo la tabla ausente es `{}` y un
error real lanza) y `KPI-02` (plantillas KPI con esqueleto infinito si fallaba la lectura; ahora
error + Reintentar). Regresión: `tests/analytics-w6-fail-closed.test.mjs` (**7/7**). Las pantallas
de ranking/embudo/actividad ya consumían `error`/`truncated`; `test:metrics` sigue 789/789.

| ID        | Qué se corrigió                                                                                                                                                                                    | Regresión                                                                                            |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `W1-01`   | `tenantsReadiness`: contadores y lista de miembros viajan como `null` si la tabla no se pudo leer; la pantalla dice «s/d» y «no se pudo leer la lista»                                             | `tests/tenant-readiness-hueco.test.mjs`                                                              |
| `COM-01`  | `reconcileSaleCommissions` ya no borra comisiones si falla la lectura de `collections` ni duplica las liquidadas si falla la de `commissions`; `saleNeedsCommissionReview` no se salta la revisión | `tests/comisiones-reconciliacion-fallos.test.mjs`                                                    |
| `MON-01`  | `refunds/create`: errores consumidos y comisiones/cobros leídos ANTES del INSERT del refund (sin clawback a medias ni doble devolución)                                                            | `tests/dinero-lecturas-fallidas.test.mjs`                                                            |
| `MON-02`  | `sales/update`: el cobro de una reserva no se queda con el importe viejo en silencio; lectura acotada por `tenant_id`                                                                              | `tests/dinero-lecturas-fallidas.test.mjs`                                                            |
| `AGD-01`  | Siete rutas de agenda: lectura fallida = 500, no 404; `delete` se corta si no puede comprobar la venta enlazada                                                                                    | `tests/agenda-lecturas-fallidas.test.mjs`                                                            |
| `CRM-01`  | PATCH de contacto: campos personalizados/nombre se leen antes de mergear; sin borrado silencioso                                                                                                   | `tests/crm-w4-fail-closed.test.mjs`                                                                  |
| `CRM-02`  | Formularios, orden de campos y actividades: error 500 y validación de dirección/duración                                                                                                           | `tests/crm-w4-fail-closed.test.mjs`                                                                  |
| `TASK-01` | Tareas: zod, lecturas antes del INSERT, email best-effort, salida de IA validada y tablero con error/Reintentar                                                                                    | `tests/crm-w4-fail-closed.test.mjs`                                                                  |
| `STU-01`  | Acceso al curso fail-closed: 503 sin webhook, 502 si falla, `externalApplied` si GHL aplicó; la UI revierte la marca optimista                                                                     | `tests/crm-w4-fail-closed.test.mjs`                                                                  |
| `CONV-01` | Agente, respuestas rápidas y borradores: configuración ilegible = 500, no default; la bandeja avisa si no cargan las respuestas                                                                    | `tests/crm-w4-fail-closed.test.mjs`                                                                  |
| `CONV-02` | Envío/descarte de borradores: no se pisa `data` con `{}` ni se pierde el texto                                                                                                                     | `tests/crm-w4-fail-closed.test.mjs`                                                                  |
| `CONV-03` | Orquestador: configuración, historial, tope, idempotencia y contacto consumen `error`                                                                                                              | `tests/crm-w4-fail-closed.test.mjs`                                                                  |
| `CONV-04` | Persistencia con atribución y bandeja con error + Reintentar                                                                                                                                       | `tests/crm-w4-fail-closed.test.mjs`                                                                  |
| `CRM-03`  | Ficha, notas, agendas y alumnos distinguen error de vacío; no vacían lo visible                                                                                                                    | `tests/crm-w4-fail-closed.test.mjs`                                                                  |
| `FRM-01`  | Formulario público fail-closed: tenants/forms/versión/count fallidos = 500, sin saltar el tope                                                                                                     | `tests/marketing-w5-fail-closed.test.mjs`                                                            |
| `FRM-02`  | Admin de formularios: counts, clon, slug, versión, respuestas, analítica y publicación no inventan datos                                                                                           | `tests/marketing-w5-fail-closed.test.mjs`                                                            |
| `FRM-03`  | Webhooks de formularios: errores propagados, topes comprobados y sin entregas silenciadas                                                                                                          | `tests/marketing-w5-fail-closed.test.mjs`                                                            |
| `FRM-04`  | Submit/sesión/feedback: no se reprocesa, no se pierde monotonía y el vacío no oculta errores                                                                                                       | `tests/marketing-w5-fail-closed.test.mjs`                                                            |
| `MKT-01`  | Orgánico: lectura fallida = 500, no cuenta sin métricas                                                                                                                                            | `tests/marketing-w5-fail-closed.test.mjs`                                                            |
| `TST-01`  | Testimonios: slug/orden solo con lecturas fiables                                                                                                                                                  | `tests/marketing-w5-fail-closed.test.mjs`                                                            |
| `LCH-01`  | Lanzamientos: checklist/pieza/confirmación distinguen error de no encontrado                                                                                                                       | `tests/marketing-w5-fail-closed.test.mjs`                                                            |
| `AFI-01`  | Asignación de afiliados: sin la lista actual no se abre el modal ni se guarda a ciegas                                                                                                             | `tests/marketing-w5-fail-closed.test.mjs`                                                            |
| `KPI-01`  | KPI automático: error de lectura = 500; el panel no guarda un informe con `auto` vacío y muestra error/Reintentar                                                                                  | `tests/analytics-w6-fail-closed.test.mjs`                                                            |
| `MET-01`  | Brief: counts de atribución ilegibles viajan como `null` y como fuente con error, no «0 de 0»                                                                                                      | `tests/analytics-w6-fail-closed.test.mjs`                                                            |
| `DH-01`   | Data Health: `lastRunsByJob` solo devuelve `{}` si falta la tabla; un error real lanza en vez de pintar «nunca ejecutada»                                                                          | `tests/analytics-w6-fail-closed.test.mjs`                                                            |
| `KPI-02`  | Plantillas KPI: error de lectura apaga el esqueleto, muestra el mensaje y ofrece Reintentar                                                                                                        | `tests/analytics-w6-fail-closed.test.mjs`                                                            |
| `CRON-01` | Nueve crons multi-subcuenta con presupuesto global (`crearPresupuestoCron(45_000, …)`) y corte declarado `omitida`                                                                                 | `tests/cron-presupuesto-global.test.mjs`                                                             |
| `W10-01`  | Deadline en las 4 descargas de Drive de `ai/call` y en el count de VSL de `funnels/queries`                                                                                                        | gates + revisión del fuente                                                                          |
| `VSL-01`  | Contador público: 503 sin ceros y el player oculta el contador mientras es ilegible (no repite un valor viejo)                                                                                     | `tests/vsl-contador-hueco.test.mjs` (3)                                                              |
| `MCP-01`  | Registro OAuth público de MCP con rate limit 20/min por IP (429 + `Retry-After`)                                                                                                                   | `tests/mcp-registro-limite.test.mjs` (2)                                                             |
| `STD-03`  | Último `any` real (`SupabaseClient<any>` en `instagram/transcribe`) tipado; grep global = 0                                                                                                        | `tsc` 0                                                                                              |
| `W9-02`   | «s/d» con `aria-label`/`sr-only`, error `role="alert"` y botón Reintentar con foco visible                                                                                                         | `tests/subcuentas-estado-desconocido.test.mjs` (2); contraste en navegador **pendiente** (sesión QA) |

Auditoría de solo lectura al proyecto `growth-ops-app` vía MCP (W2 cerrada como auditoría): **0
tablas de `public` sin RLS** y **0 grants `anon`/`authenticated` sobre tablas sin RLS** (`W2-02`,
sin hallazgo); 423 policies, 0 con `auth.uid()` sin initplan. **Drift** (`W2-01`): 149 ficheros
(147 versiones) frente a **124 filas**, **62 versiones sin fila** y **39 filas sin fichero**; dos
versiones duplicadas en disco (`W2-03`: `20260919230000` y `20260921100000`; **renombradas el
28-nov** a `20260919231000` y `20260921110000`, hoy 151/151 únicas con `20261129120000` y `20261129134000`). **Grants** (`W2-04`, resuelto el 29-nov con `20261129134000`):
`anon` con `INSERT/UPDATE/DELETE/TRUNCATE` en **114 tablas**, `authenticated` con `TRUNCATE` en
**122**; sin exposición demostrada por RLS/PostgREST, pero privilegio excesivo (decisión 6).
**RLS sin policies** en `platform_settings`/`pgss_*` es intencional (service role, `W2-05`).
**Índices** (`W2-07`): 30 FKs sin índice, todas en tablas ≤236 filas; 0 duplicados, no se crea DDL.
**Auth** (`W2-06`): leaked-password protection desactivada (panel de Supabase). No se aplicó ninguna
migración ni se escribió en producción.

**Lo que NO se hizo en esta pasada** (no se declara verificado): revisión visual/contraste en
navegador (`W9-02`) y los 8 specs E2E (necesitan sesión QA). `knip` y `npm run build` sí se
ejecutaron (27-nov; el build termina con EXIT=0). `REF-01` sigue esperando la decisión A/B/C;
`DB-02`/`W2-01`/`W2-03`/`W2-06` y la protección de contraseñas filtradas necesitan el OK de Alex (`docs/DECISIONES-PENDIENTES-ALEX.md`).
`DB-01` **ya no**: su migración se aplicó y se registró el 27-nov. `DB-02`: la versión `20260921100000`
está registrada como `contacts_lifecycle`, así que la migración `f6_fathom_match_review_contact_id`
nunca se aplicó y el upsert de `lib/fathom/ingesta.ts:180` envía una columna inexistente (lanza).
Es DDL en producción: bloqueado por su propio OK.

# CERRADO — Aislamiento entre subcuentas (18-nov, #767 + #769)

En `main` y aplicado en producción. Causa de la pantalla de Usuarios que mostraba gente de otra subcuenta: listados de `users`
sin acotar (la tabla es global) y `is_super_admin()` global. La auditoría encontró además fugas REALES en BD: 9 tablas con
`tenant_id` abiertas a cualquier admin/director de cualquier subcuenta (`is_admin_or_director()` mira el rol funcional, no la
subcuenta), `resource_links`/`resource_link_divisions` sin subcuenta y `roles` modificable. Migración
`20261118100000_aislamiento_tenant_cierre.sql` aplicada (capa RESTRICTIVE `*_tenant_isolation`, enlaces por subcuenta con
`tenant_id NOT NULL`, `roles_modify` solo super-admin). Sondas tras el merge: 0 lecturas y 0 escrituras ajenas.

Guardas para que no vuelva: helper `tenantUsersQuery` (`lib/users.ts`) + `tests/aislamiento-listados-usuarios.test.mjs`,
registro de tablas `tests/fixtures/tablas-con-subcuenta.json` + `tests/aislamiento-cierre-tenant.test.mjs` y la sonda
`scripts/qa/sonda-aislamiento-rls.sql` (límite: solo ve fugas donde ya hay filas ajenas; completar con la query estructural).

Cerrado el 19-nov: los tokens de Google (`google_oauth_connections.refresh_token/access_token`) ya no se pueden leer ni escribir con
sesión (migración `20261119100000_google_oauth_tokens_solo_servidor.sql`, aplicada: `anon` sin permisos y `authenticated` solo
`SELECT` de columnas no sensibles). Antes solo los veían admin/director de la propia subcuenta, pero el permiso de tabla estaba abierto.

Sigue ABIERTO (no tocado): buckets públicos `carrusel-uploads` (16 archivos) e `ig-competitor-reels` (3); el código los sirve con
`getPublicUrl`, así que privatizarlos exige pasar a URLs firmadas y comprobar publicación en Instagram y transcripción.

CI: `audit:production` usa `scripts/auditar-dependencias.mjs` (bloquea avisos altos/críticos de producción, con excepciones
explícitas y caducables). Sin excepciones desde el 20-nov: la de `picomatch` se retiró al subir `@sentry/nextjs` (#770).

# PENDIENTE — Formación y alta estándar de colaboradora (17-nov)

En `main` y aplicado en producción: alta estándar de colaboradora (#760, preset de rol + ficha centralizada) y formación del equipo
(#763: `/formacion` universal, cursos por rol, vídeos enlazados, «Empieza aquí») y los SOPs (#765: varios enlaces por
lección y pestaña «SOPs» en Recursos › Biblioteca). Las migraciones `20261116120000_formacion_colaboradoras.sql` y
`20261117100000_formacion_sops.sql` están aplicadas (RLS restrictiva, sin permisos para `anon`/`authenticated`). El curso
«Empieza aquí» está cargado como DATO en la subcuenta de la marca, recortado a 3 lecciones con su SOP cada una (el contenido
de marca no va al repo). Las columnas antiguas `training_lessons.resource_url`/`resource_label` ya no se leen: se retirarán en
una migración aparte.

| Qué                                                                                                                                          | Estado / qué hace falta                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Render real de `/formacion` y de «Empieza aquí» con sesión de colaboradora y de otro rol                                                     | Solo TESTED (tests estáticos + CI e2e). Falta abrirlo con sesión real: el entorno de agentes no llega al preview ni a Loom                                                   |
| Colaboradoras existentes con `data_scope='team'` (4 filas; las nuevas ya nacen en `'own'`)                                                   | `UPDATE` de 4 filas, reversible. Requiere OK expreso de Alex                                                                                                                 |
| Vídeos de las lecciones 2 y 3 del curso de colaboradoras («Crea y publica tu contenido», «Agendamiento»), y cursos de closers / media buyers | Solo está el vídeo de bienvenida. Se añaden desde `/formacion` (lápiz de cada lección) o pasando los SOPs al agente. Los SOPs se adjuntan bajo cada vídeo (hasta 10 enlaces) |
| Columnas sensibles de `users` (sueldo, DNI, dirección, emails personales) siguen legibles                                                    | Fase `user_private`: tabla solo-admin/propia + lecturas por servidor + tests de aislamiento. Plan en `docs/plan`                                                             |
| Advisors de rendimiento: 5 «índice sin usar» en `training_*`                                                                                 | Esperado al estrenar. Revisar tras uso real, no antes                                                                                                                        |

# EN PR — Feedback de alumnos: el email no se guardaba ni encajaba con la alumna (12-nov, Buffy)

Causa raíz en las plantillas (`lib/forms/templates/index.ts`): la pregunta de email iba DESPUÉS de la
valoración y la regla «4+ estrellas / NPS 9+ → Trustpilot» terminaba el formulario en esa misma pregunta.
El camino feliz —el más frecuente— enviaba solo `profesor,estrellas`: `extractSemantic` no encontraba
`contact.email`, la respuesta se guardaba con `contact_id` nulo y el email no se preguntaba siquiera.
Comprobado ejecutando `evaluateSubmission` sobre las tres plantillas de alumnos.

Corregido: el email se pregunta antes del salto (se sigue valorando primero), es obligatorio y la regla
que lleva a la reseña sale de `email`, no de la valoración. Regresión en `tests/forms-alumnos.test.mjs`
(simula el envío de 5 estrellas y exige email en `answers`, `semantic.email` y final `resena`).

**No arregla por sí solo lo ya publicado**: cada formulario en producción tiene su `config` congelada en
`form_versions`. Hay que mover «Tu email» antes de la valoración en el constructor y republicar, o aplicar
un parche puntual sobre `forms.draft_config` / `form_versions.config` (pendiente de autorización de Alex).

# COMPLETADO — Escáner de escrituras ciegas + triage (11-nov, PR #752, Buffy)

`scripts/auditar-escrituras-ciegas.mjs` encuentra los `await` de escrituras Supabase (`.from(...)` con
`insert|update|upsert|delete`, y `.rpc` de mutación) cuyo `{ error }` se descarta, con clasificación
`critico` / `sin-error` / `no-consumido` / `ok` / `propagada` / `justificada`. `tests/escrituras-ciegas.test.mjs`
lo fija con 8 fixtures sintéticos y un barrido real del repo que exige 0 ciegas. Hallazgo `WRT-01` en
[AUDIT_LEDGER.md](AUDIT_LEDGER.md).

Triage: 25 escrituras corregidas. Dinero: el flag de revisión de comisión de `reservationRefundSync` (corta
la pasada; el reintento es idempotente) y su traza de auditoría. Estado: traspaso y borradores de
`lib/conversaciones/*`, entregas de webhooks de formularios, snapshots de GHL, sello de conexión de
Google/Fathom, registro de `email_messages`, enlace `raw_events.canonical_event_id` de Typeform, marcador
de fallo de social y estado de la conexión de Google Calendar.

Validación en el PR #752, CI completa en verde: `npm test` 2642/2642 (3 skipped de BD viva),
`test:metrics` 789/789, `tsc` 0 errores, lint 0/0, `format:check` limpio, `Build` y `Smoke E2E` en verde.

# PENDIENTE — Comisiones, facturas del colaborador y privacidad (3-nov)

En `main` y aplicado en producción: resumen «Mes a mes» de comisiones (venta nueva vs recurrencia, por persona y cliente, por
**mes de pago**) y dashboard del colaborador por meses (#718, #719); fee de Stripe en la moneda del cobro con los datos ya
corregidos (#720, `docs/MONEY.md` D4); factura del colaborador subida desde su dashboard, leída con la **misma IA que Gastos**
(`lib/ai/invoice-analysis`) y registrada en Gastos (#721); coherencia entre pantallas (#722: Colaboradores por fecha del
cobro, canceladas fuera del coste, test «un libro, varias pantallas»). Migraciones aplicadas a mano el 3-nov y versionadas:
Storage de `facturas` por carpeta y privacidad del colaborador en `users`/`collaborator_profiles`.

Panel de colaboradora v2 (#724-#726, 3-nov): **un solo selector de mes** (por defecto el mes vencido) que rige comisiones, factura y
embudo; historial con facturas y total desde el inicio; previsión aparte; «Clientes con pagos pendientes» con el estado en Stripe
(`commissions/impagos`); embudo desde las agendas; CRM/Seguimiento/Reservas/Registro/Pagos solo con lo atribuido; fuera del menú
Métricas/Embudo y Comisiones; código de referido sin distinguir mayúsculas. Aplica a **todas** las subcuentas (rol `affiliate` + perfil activo).

| Qué                                                                                                                          | Dónde está                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Qué falta                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Columnas sensibles de `users`** (sueldo base, DNI, dirección, emails personales, teléfono, objetivos) legibles             | La RLS filtra filas, no columnas. Tras el 3-nov un colaborador solo ve su fila y la del closer/setter de sus ventas                                                                                                                                                                                                                                                                                                                                                                                                               | Mover esas columnas a una tabla solo-admin (o leerlas por servidor) y quitar `select('*')` de `users` en pantallas no-admin (p. ej. Registro de ventas). Toca pantallas de admin: probar con tres sesiones. **Decisión de Alex: más adelante**                                                                                                    |
| Bucket `contratos`: cualquier miembro de la subcuenta puede leer, cambiar y borrar todos los contratos                       | Sin cambios: solo `facturas` pasó a política por carpeta                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Misma corrección por carpeta o por rol (finanzas/admin); revisar antes quién sube y quién lee contratos                                                                                                                                                                                                                                           |
| Subida de factura del colaborador con IA, de extremo a extremo                                                               | Código y tests verdes; la BD real aceptó la fila del gasto; sin probar con sesión real ni clave de IA                                                                                                                                                                                                                                                                                                                                                                                                                             | Subir una factura real como colaborador y comprobar Gastos y Facturas (importe, emisor, IBAN a revisar) y el caso con sueldo fijo (se adjunta al gasto `salary:`)                                                                                                                                                                                 |
| Ajustes por el fee de Stripe que estaba en USD (6 filas, 6,91 €, sin cobro, nota «Ajuste manual de comisión: fee…»)          | Ya `approved` en la liquidación de noviembre (comprobado el 9-nov; suman exactamente lo que faltaba a los 8 cobros ya liquidados)                                                                                                                                                                                                                                                                                                                                                                                                 | Solo liquidarlos con el pago de noviembre; no marcarlos como liquidados antes de pagar                                                                                                                                                                                                                                                            |
| Primer cobro nuevo con saldo de Stripe en USD                                                                                | Código corregido (`feeEnMonedaDelCobro`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Comprobar que `stripe_fee` y `processing_fee` quedan en EUR (≈ fee en USD ÷ tipo del cargo). Si no, repetir la corrección de datos (es idempotente)                                                                                                                                                                                               |
| Pantallas Colaboradores, P&L y dashboard tras #722                                                                           | Auditadas con datos reales y tests; no vistas con sesión                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Mirar Colaboradores (comisión del periodo por fecha del cobro) y P&L/Resumen en el navegador                                                                                                                                                                                                                                                      |
| Cuotas vencidas de colaboradoras (2 el 9-nov, sin cliente de Stripe vinculado)                                               | El panel casa por email y, si no puede confirmar, lo dice (#749); los 2 pagos del 2-nov ya están registrados                                                                                                                                                                                                                                                                                                                                                                                                                      | Vincular el cliente de Stripe a esos contactos para ver el estado real del cobro                                                                                                                                                                                                                                                                  |
| Comisión de closer `pending` (94,43 €, cobro del 5-nov, liquidación de diciembre)                                            | Sin aprobar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Revisar y aprobar                                                                                                                                                                                                                                                                                                                                 |
| **Contactos con atribución bloqueada** (9) y 2 de septiembre anteriores al corte de agosto                                   | No se tocaron a propósito (bloqueo o anteriores al corte)                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Decidir caso a caso si se atribuyen; los 7 recientes sin ventas ni cobros sí se atribuyeron (efecto económico nulo)                                                                                                                                                                                                                               |
| Arreglo de **datos** de atribución por mayúsculas: solo aplicado en una subcuenta                                            | El código (`resolverColaboradorPorCodigo` con `ilike`) vale para todas                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Auditar el resto de subcuentas: contactos con `ref` en cualquier mayúscula/minúscula sin atribuir y perfiles de colaborador sin `status='active'`                                                                                                                                                                                                 |
| **`page_overrides` / `dept_overrides`** de colaboradoras                                                                     | Mandan sobre el rol: no verán el menú nuevo (CRM, Pagos, Reservas) ni perderán Métricas si las tienen a mano                                                                                                                                                                                                                                                                                                                                                                                                                      | Revisar y quitar las que no hagan falta                                                                                                                                                                                                                                                                                                           |
| Rol `affiliate` **sin perfil activo** en `collaborator_profiles`                                                             | Ve el dashboard normal y, en Reservas, lista vacía (filtra por closer/setter); sin filtro por atribuidos más allá de la RLS                                                                                                                                                                                                                                                                                                                                                                                                       | Dar de alta el perfil o ajustar el rol                                                                                                                                                                                                                                                                                                            |
| Panel y páginas de colaboradora con **sesión real**                                                                          | Probado con piezas de ejemplo (escritorio/móvil) y tests; la ruta de Stripe solo por tipos y revisión                                                                                                                                                                                                                                                                                                                                                                                                                             | Recorrer Dashboard, Reservas, Registro y Seguimiento con la sesión de una colaboradora y comprobar impagos con una cuenta real de Stripe                                                                                                                                                                                                          |
| Versiones de las migraciones del 3-nov                                                                                       | Aplicadas con el MCP de Supabase: la versión que registra Supabase no es el nombre del fichero                                                                                                                                                                                                                                                                                                                                                                                                                                    | Nada; si se reaplican en otro entorno son idempotentes (`DROP POLICY IF EXISTS` / `CREATE OR REPLACE`)                                                                                                                                                                                                                                            |
| **Drift del registro de migraciones de producción** (~28 ficheros de disco sin fila y 7 filas sin fichero)                   | Re-auditoría 5-nov con conector Supabase (lista versiones + nombres, comparación por sufijo de nombre en `docs/CODEREVIEW_PLAN.md`): la fila anterior del 5-nov quedaba DESMENTIDA: `vsl_sessions`/`vsl_videos` sí están en disco (`restore_original_features`, `multi_tenant_domain_tables`, `fix_rls_p0_round2`) y `resource_links`/`resource_link_divisions` se crean DELIBERADAMENTE en runtime (`app/api/[tenant]/evergreen/admin/migrate-resource-links/route.ts`, DDL capturado concuerda — no escribir migración espejo). | Decisión de Alex: registrar en `schema_migrations` las ~28 aplicadas de facto (muestras verificadas: `stripe_payments`, `launch_*`, `email_*`, `is_monitoring`, `tenants.status`, política `tasks_select_team` con filtro affiliate) o validar caso a caso; los 3 `career_*` se autoanulan (`drop_empty_career_schema`). Nunca `supabase db push` |
| Grants por defecto a `anon`/`authenticated` en 115 tablas de `public` (incl. `contacts`, `sales`, `resource_links`, `vsl_*`) | Hallazgo 5-nov con conector (solo lectura): las políticas RLS los bloquean en la práctica (`forms_*`, `conversation*`, `launch*`, `tenants`, `pgss_*`, tracking VSL ya los revocaron); sin exposición real demostrada                                                                                                                                                                                                                                                                                                             | Decisión de Alex: revocar por lotes siguiendo el patrón `forms_hardening`/`conversaciones_solo_lectura`, con dry-run `BEGIN…ROLLBACK` + advisors antes del commit                                                                                                                                                                                 |

# PENDIENTE — Lo que queda tras la ola de Lanzamiento, historias y finanzas (2-nov)

En `main` y aplicado en producción: Lanzamiento (contenido, checklist, informe guardado, guion + «Generar con IA»), voz del
cliente, briefing del closer, diagnóstico GHL, carruseles con Gemini/OpenAI, historias de estilo nativo (solo imagen),
guardas anti-duplicado de finanzas, `OPENAI_BASE_URL` por subcuenta, `unpdf` 2. Revisión de código del 2-nov: corregidos
`maxDuration` de la ruta de contenido (la IA tardaba más que el tope por defecto) y la confirmación de cobro duplicado en
`finanzas/cobros/cobros/new` (la guarda devolvía 409 sin forma de confirmar).

| Qué                                                                                                              | Dónde está                                                                                                                                                                                                                                                                                                                                        | Qué falta para subirlo                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `postgres` 3→4 (PR de Dependabot abierto)                                                                        | Sin mergear                                                                                                                                                                                                                                                                                                                                       | Probar `lib/mcp/sql-executor.ts` (`set local role mcp_reader` + solo lectura dentro de `sql.begin`) contra una BD real: una escritura debe fallar                                                                                                                                                                                                                                                                                                                                               |
| PR #697 (carruseles + voz del cliente, antiguo)                                                                  | Abierto, obsoleto: lo sustituyen #696 y #703                                                                                                                                                                                                                                                                                                      | Cerrarlo y borrar su rama (el asistente no tiene permiso)                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `lib/types/database-generated.ts`                                                                                | Parcheado a mano (LaunchChecklist/Content/Reports, `guion_webinar`)                                                                                                                                                                                                                                                                               | `npm run tipos:bd` con credenciales reales y commitear el resultado                                                                                                                                                                                                                                                                                                                                                                                                                             |
| GHL: bandeja unificada, agente de setting, publicar historias/posts, verificación de firma `X-GHL-Signature`     | No iniciado                                                                                                                                                                                                                                                                                                                                       | Resultado de «Probar conexión» de GHL (permisos del token) y la clave pública de firma de GHL                                                                                                                                                                                                                                                                                                                                                                                                   |
| Analítica de lanzamiento: aperturas/clics de email, WhatsApp, asistencia real al directo, Meta/TikTok/Google Ads | `datosQueFaltan` ya lo declara en el informe                                                                                                                                                                                                                                                                                                      | Conectar cada fuente (ver `lib/launch/informe.ts`, `FuentesLanzamiento`)                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Historias en vídeo                                                                                               | No iniciado (solo imagen por decisión de Alex)                                                                                                                                                                                                                                                                                                    | Componer en el navegador (canvas + MediaRecorder, sin subir); etiquetar fotos con visión es opcional                                                                                                                                                                                                                                                                                                                                                                                            |
| Diseño Apple en el resto de la app                                                                               | Material `dashboard-card` aplicado a TODA la app: Conversaciones, CRM, Finanzas, Marketing, KPI, Recursos y el resto (Actividad, Analítica, Contratos, CSM, Instagram, Perfil, Settings, Students, Tasks, Ventas, Afiliados, 404). Fusionado en `main` con el PR #751; `npm run quality` 789/789 y CI (Build + Smoke E2E + Release gate) en verde | Solo falta la revisión visual con sesión real en navegador (no disponible en esta sesión); `tests/diseno-apple.test.mjs` cubre las garantías de accesibilidad y movimiento                                                                                                                                                                                                                                                                                                                      |
| Reasignar closer desde la agenda con sincronización a GHL/Calendly (PR de esta rama)                             | En revisión; sin probar contra los proveedores reales                                                                                                                                                                                                                                                                                             | Probar con una cita real de GHL (el token necesita escritura de calendarios) y otra futura de Calendly (el contacto recibe aviso de Calendly)                                                                                                                                                                                                                                                                                                                                                   |
| Historias por plantillas, estilos, marca y vídeos de fondo (PR de esta rama)                                     | En revisión; probado con tests y render local, no con IA ni fotos reales                                                                                                                                                                                                                                                                          | Con la app desplegada: subir una foto y un vídeo, generar una secuencia de 5, probar los 4 estilos y exportar. El bucket de subidas se crea solo en la primera subida. Pendiente: vídeo final con texto (solo se exporta el fotograma como PNG)                                                                                                                                                                                                                                                 |
| Historias y carruseles separados, ejemplos del tenant y material real (PRs de estas ramas)                       | En revisión; probado con tests y render local, no con IA, capturas ni fotos reales                                                                                                                                                                                                                                                                | Con la app desplegada: subir 4-6 capturas en «Mis ejemplos» y pulsar «Analizar»; generar una secuencia de 5 con una captura pedida y subirla; probar los estilos y exportar desde un Mac o iPhone (emojis de Apple). Pendiente: vista previa visual del hueco «Falta» y del render de vídeo final con texto. **Subida directa al almacén**: probar con una foto de móvil (>5 MB) y con un vídeo de 30-50 MB (no probado contra el almacén real; el formato sigue el de la librería de Supabase) |
| Visor editable y productividad de historias (PR de esta rama)                                                    | En revisión; code review hecho y corregido; probado con tests, sin ver el visor en el navegador ni probar variantes con IA real                                                                                                                                                                                                                   | Con la app desplegada: editar palabras, arrastrar el texto, soltar una foto sobre la historia, cambiar a TikTok y mirar las guías, pedir «3 ganchos», y pulsar «Crear historias con esta idea» en Marketing › Ideas. Los márgenes de TikTok/Instagram son aproximados                                                                                                                                                                                                                           |
| Alta manual de cobro: botón de confirmar duplicado                                                               | Corregido en esta revisión (`confirm()` y reintento)                                                                                                                                                                                                                                                                                              | Verificar a mano en la pantalla con una venta que ya tenga un cobro igual                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Pantallas nuevas de Lanzamiento sin ver renderizadas                                                             | Probadas con tests, no en el navegador                                                                                                                                                                                                                                                                                                            | Programar un lanzamiento de prueba y recorrer Contenido, Informe y checklist; probar «Generar con IA» con una clave real                                                                                                                                                                                                                                                                                                                                                                        |
| Tests que necesitan BD viva (tipos frescos, columnas fantasma, invariante multitenant)                           | Pasan en CI, fallan en local sin credenciales                                                                                                                                                                                                                                                                                                     | Nada, salvo correr `npm test` con credenciales para ver el resultado local                                                                                                                                                                                                                                                                                                                                                                                                                      |

# COMPLETADO — CodeReview por secciones con la skill `mattpocock/skills@code-review` (5-nov, Buffy; PR actual)

Recorrido completo de la app por las 8 secciones de [`docs/CODEREVIEW_PLAN.md`](CODEREVIEW_PLAN.md)
más una segunda pasada por ejes (bugs, seguridad, performance, arquitectura), con el eje
«Standards» de la skill como reglas de `AGENTS.md` + smells de Fowler. Solo una sección de
resultado consolidado; detalles por sección en el propio `CODEREVIEW_PLAN.md` y en la contraseña
del informe intermedio del 5-nov (rama vieja, supersedeada por este PR).

## Comprobaciones ejecutadas sobre `origin/main` (5-nov, todas VERDADERAS desde aquí)

- `npm test` → **2609/2609 pass, 0 skipped** (incluido `tests/esquema-tenant-invariante.test.mjs` contra el esquema vivo).
- `npm run test:metrics` → **789/789 pass**. `npm run typecheck` → **0 errores**.
- `npm run lint` → **0 errores** (9 warnings, backlog más abajo).
- `npm run format:check` → fallaba en LOCal para Prettier barre `.cloud-attachments/*.json` (transcripciones importadas de chats, artifacts local-only sin vía gitignore); **CORREGIDO en este PR** ignorando `.cloud-attachments/` y `.interface-design/` en `.gitignore` y `.prettierignore`. Re-verificado verde.
- `npm run build` / `npm run test:e2e` → no disponibles en esta sesión (arnes E2E/credenciales QA del entorno); no se reclaman.

## Seguridad (barrido completo)

- Las 26 rutas API con `SUPABASE_SERVICE_ROLE_KEY` sin `requireTenant`/`requirePantalla` se defienden todas: 14 crons (Bearer `CRON_SECRET`), 8 webhooks firma/secreto fail-closed + `timingSafeEqual` (stripe, calendly, fathom/Svix anti-replay 5 min, ghl, ghl-mensajes, contract, lanzamiento, onboarding), ver-como (ticket+OTP+auditoría), auth/recover y public-contracts (token).
- **Auditoría CSRF (cerrada, 5-nov)**: no hay envolvente CSRF explícita en las 160 rutas de mutación con `requireTenant`; las mitigaciones reales del repo: cookies de sesión de `@supabase/ssr` con su default `sameSite=lax` (un POST cross-site no las envía), ninguna cabecera CORS general en `app/api` (el único `Access-Control-Allow-Origin` es el endpoint público de ingestión del pixel `/api/track/[site]`, que no acepta cookies y valida origen + rate-limit por clave pública), y los endpoints bytes JSON rechazan `content-type/text/plain` de formularios cross-site. Riesgo residual documentado como vigilancia, no incidencia; capa explícita queda como decisión de arquitectura.
- 0 `DROP TABLE` en migraciones; 3 SECURITY DEFINER con `search_path` fijo; grants a `anon`/`authenticated` en 6 migraciones (muestreadas correctas, p. ej. carruseles tras su IDOR).

## Performance y arquitectura

- `select('*')` en ~51 ficheros valorado con ejemplos: mayormente deliberado/filas pequeñas (detalle en el plan); deuda de proyección en pantallas grandes, no urgente.
- N+1 grueso en `lib/` sin patrones; 18 crones con `maxDuration=60` y presupuesto interno documentado; `src/prompts/*` RESUELTO (5-nov): borrado tras verificar cero referencias en código/tests/scripts (artefacto del PR #71 sin consumidor; solo lo citaban 2 JSON de RAG, cuyo texto se apuntó al consumidor real `lib/ai/agent/tools.ts`); `worker/` legítimo pero sin documentar dónde corre su despliegue; CI tiene 15 workflows que disparan las rutas cron que no están en `vercel.json`.

## Relevo de la rama vieja y de la hebra paralela (importante para la próxima sesión)

- `fix/silent-writes-ola` es linaje viejo: su código ya está fusionado (ola #689, docs #695); NO fusionar la rama (borraría trabajo de `main`). Cerrada su utilidad con la PR #735: puede borrarse.
- El trabajo SIN commitear de la hebra paralela quedó preservado en 3 stash etiquetados: `hebra-otra: sin fusionar (conversaciones/calendly/atribucion/citas)` (5 ficheros), `hebra-otra: docs y test sin fusionar` (3 ficheros) y `hebra-otra: skill apple-design local distinta de la de main`. Recuperar con `git stash apply stash@{n}` desde una rama propia tras rebase.
- Los untracked de conversaciones/notas/replay/UTM eran IDENTICOS a lo ya fusionado en `main` (#687/#690) y se eliminaron como copias redundantes (cero pérdida).

## Cierre de los pendientes del code review (5-nov tarde — Buffy, PR en vuelo)

1. **31 warnings de ESLint → 0/0.** 11 `eslint-disable` SIN USO eliminados (directivas que ya no suprimían nada); 12 `exhaustive-deps` corregidos de raíz: 5 efectos añadierón `tenantId` a deps (corrige un bug latente: cargaban antes de que el selector resolviera la subcuenta), 5 `load` pasados a `useCallback` con deps correctas y los handlers reutilizan el mismo callback, el de campañas añadió `tenantId`, `daysInMonth` perdió deps sobrantes y `ColaboradorDashboard` usa un ref sincronizado por efecto para no relanzar Stripe por identidad del memo. 3 justificados con rationale inline: `BannerVerComo` (recarga FULL: el shim de “Ver como” solo se limpia así), los 2 pósteres de `VslPlayer` y la miniatura de `VslDashboard` (sin pipeline de next/image — coste de egress y tamaño involucrado). Re-verificado: `npm run lint` → 0 errores, 0 warnings.
2. **Backlog de untracked depurado por lotes**: los 90 ficheros con sufijo « 2» (incl. 10 migraciones y 30+ tests) resultaron byte-identicos a su original en disco (`filecmp`, shallow=False) y se borraron con cero pérdida. Solo queda untracked `docs/CODEREVIEW_PLAN.md` (entra con esta PR). Riesgo de `git add -A` evitado y cerrado.
3. **Estados de segmento (hallazgo, backlog)**: en `app/` hay 1 `error.tsx` + 1 `loading.tsx` (a nivel global) + `global-error.tsx` y **0 `not-found.tsx`** — los 404 caen en el not-found por defecto de Next. No es una incidencia operacional (los segmentos que la revisión recorrió pintan sus propios estados de carga/ilegibilidad con reintentar), pero el 404 personalizado y loading/error por segmento en las pantallas críticas quedan en backlog con decisión de presentación.
4. **Revisión manual del módulo Formularios**: BLOQUEADA por credenciales — requiere sesión real de subcuenta QA en producción (envío, envío repetido, revisión de respuestas) que no está disponible en este entorno; la suite de tests del módulo (incl. `tests/forms-*`) corre verde en local.
5. **CSRF**: auditoría cerrada en la sección Seguridad (arriba); capa explícita queda como decisión de arquitectura, no como deuda del review.
6. **Migración de las 4 tablas y los 3 stash etiquetados** siguen BLOQUEADOS por acceso externo (SQL/pg_catalog; contexto de la hebra paralela, no se reintentan sin él) — están como fila del tablero y en la sección «Relevo» de arriba.

# COMPLETADO — Adopción de AIS-OS: log de decisiones + ledger de auditoría (31-oct, Buffy)

Tras evaluar <https://github.com/nateherkai/AIS-OS> (kit de "AI Operating System", MIT), se adopta
SOLO la mecánica aprovechable, sin tocar código productivo:

1. **`docs/decisions/log.md`** (nuevo, append-only): registro único de decisiones no triviales con
   formato Decisión / Por qué / Alternativas / Owner. Dos entradas sembradas (la adopción misma y
   la práctica de auditorías). Enlazado desde `AGENTS.md` (sección Documentos).
2. **`docs/AUDIT_LEDGER.md`** (nuevo): ledger con IDs estables (`PERF-01`, `TRK-01`, `INT-01`,
   `DEP-01`, `REF-01`, `RUN-01`) sembrado desde `ACTIVE_HANDOFF`, `PENDIENTES`, `FASE1-MATRIZ` y
   `S0-*`, con su nivel de evidencia honesto (`TESTED`/`INSPECTED` + fechas) y estado
   (abierto/resuelto/reabierto/no re-chequeado). Incluye el protocolo de evidencia para auditorías
   futuras (evidencia con fecha, defecto confirmado ≠ por verificar, no inventar hallazgos, «hueco
   no es cero»). Los hallazgos nuevos de auditorías futuras van ahí, no en docs ad hoc.
3. **No se construye ningún panel nuevo de Fuentes/conectores**: su equivalente YA existe en la app
   (`integration_sync_runs` + página de Integraciones + Data Health + `lib/ops/sync-health.ts`) y el
   registro de conexiones es `docs/FASE1-MATRIZ-INTEGRACIONES.md`; el ledger los referencia.
4. **No se adoptan las marcas ni la estructura de carpetas del kit** («Three Ms»/«Four Cs» son
   marcas de Nate Herk; `docs/plan/` ya es la hoja de ruta canónica).

Rama `docs/ais-os-adopciones` (worktree), solo 4 ficheros de docs. Validación aplicable a docs:
prettier OK. Sin cambios de código, sin tests, sin migraciones.

# COMPLETADO — Ficha de colaborador: desglose de comisión completa por mes del cash (31-oct)

Petición directa al mirar `marketing/afiliados/afiliados` como colaboradora: se ve la comisión
completa pero no cuánta viene de cash collected de ESTE MES vs MESES ANTERIORES.

- La partición no inventa fórmulas: viaja por el enlace canónico del motor
  `commissions.collection_id → collections.collected_at` (cada fila del ledger nace de un cobro;
  UNIQUE `(collection_id, user_id, participant_type)`). El mes natural en curso sale del rango
  canónico `getPeriodRange('month')`, no de aritmética a mano.
- Buckets: cash de este mes / cash de meses anteriores / **sin cash vinculado** (cuotas futuras aún
  sin cobrar, clawback por devolución y ajustes manuales — bucket propio, «un hueco no es un cero»:
  no se cuelgan de un mes que no se puede saber). Los signos del ledger se consumen
  `(direction === 'negative' ? -1 : 1)` y las `cancelled` quedan fuera, igual que ya hacía la ficha.
- UI: en `FichaColaborador` (la ve el propio colaborador —sin barra de periodo— y el admin en el
  detalle) la antigua KPI «Comisiones» pasa a «Comisiones del periodo» con su etiqueta de periodo
  explícita, y se añaden 3 KPIs: «Comisión completa (ledger)», «Comisiones de cash de este mes» y
  «Comisiones de cash de meses anteriores»; el bucket sin cash se declara en la descripción solo si
  no es cero.
- No dump ni cambio de queries completas: solo se añadieron 2 columnas a selects ya existentes
  (`collections.id` para mapear collected_at, `commissions.collection_id`).
- Validación: `tests/afiliados-desglose-comisiones.test.mjs` (nuevo) + `npm run quality` completo y
  `npm run build` en la rama (detalle abajo). Rama `feat/comisiones-desglose-cash`, worktree
  `.freebuff/worktrees/comisiones-desglose`.

| Qué                                                                                            | Dónde está                                                                         | Qué falta para subirlo                                                                                 |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Backfill de citas Calendly históricas sin UTM (rellenarlas desde la atribución de su contacto) | Diseñado en la corrección fusionada (PR #690); sin correr                          | Decisión de Alex: es escritura en producción; propuesta: run registrado en history-sync para auditoría |
| SDK `@anthropic-ai/sdk` 1.x                                                                    | No migrado (Dependabot ya lo ignora; #649 cerrado)                                 | Migrar a mano: el SDK 1.x quita `temperature` de `messages.create` y rompe `lib/ai/provider.ts`        |
| Copia de seguridad de la rama vieja `rescate/linaje-viejo-20260913`                            | Rama local borrada; copia en `~/rescate-linaje-viejo-20260913.bundle` (verificada) | Nada; recuperable con `git fetch <bundle> rescate/linaje-viejo-20260913`                               |

# COMPLETADO — Pregunta 1 de captación con opciones + iconos (v4 publicada, 30-oct tarde — Buffy)

La pregunta «¿De dónde nos has conocido?» de los 2 formularios de captación (`nuevo-formulario` /
`nuevo-formulario-2`) pasó de texto libre a **singleChoice con iconos**, publicado como **v4**
(sobre la v3 que ya llevaba la pregunta email reparada). La lógica de cualificación se mantuvo
intacta de propósito.

## Qué cambió

1. **Opciones con `value` estable + `icon`**: `anuncios-meta` (Megaphone), `anuncios-google`
   (Search), `referido` (Users), `redes` (Video), `email` (Mail), más `allowOther: true` (campo
   «Otro»). Todo con `semantic: qualification.origen_contacto` intacto.
2. **Motor público ahora renderiza `icon` en las opciones** (`components/forms/engine/Field.tsx`):
   allowlist local de iconos lucide, import dinámico memoizado y fallback a render texto si el
   icono no está en la allowlist.
3. **Cualificación sin cambios de diseño**: `lib/forms/cualificacion.ts` resuelve la **etiqueta
   legible** de la opción y la persiste bajo la clave estable `origen_contacto` (array
   `respuestas`, `origen`, `formulario_id`). El `value` corto vive solo en
   `form_responses.answers`; lo visible/explotable es la etiqueta + la clave estable, como ya se
   decidió el 29-oct.
4. **Test nuevo** (`tests/forms-origen-cualificacion.test.mjs`, 6 casos en verde): pregunta
   singleChoice + iconos permitidos + «Otro» vacío vs relleno + semantic estable + etiqueta
   legible como valor guardado.
5. **Publicados como v4** por el flujo canónico (validación zod real + `validateConfig` 0
   problemas, INSERT `form_versions`, UPDATE `status='published'` + puntero, relectura
   VERIFICADA). GET público de ambos slugs devuelve v4 con iconos y sin placeholders.

## QA en vivo (dev server local :3002 contra producción, PID retirado tras la prueba)

- **Envíos 2/2 OK** con opción con icono elegida + email QA (`qaforms-icon-a@example.test` /
  `...-b@example.test`): response `200 completed` con el ending «¡Gracias por escribirnos!».
- **Verificado en BD punta a punta**: `form_responses` sobre v4 con la respuesta del `value`
  corto (`anuncios-meta` / `referido`); contacto creado con
  `lead_channel = 'formulario - sondeo corto'` / `'formulario - ¿hablamos de tu proyecto?'`;
  `contact_attributions` (source=formulario, is_primary, utm_source/medium/campaign/content
  llenos); `contacts.qualification.origen_contacto` guardado como **etiqueta legible**
  («Anuncios en Instagram / Meta» y «Me recomendaron») con `respuestas` (pregunta + respuesta),
  `origen='formulario'` y formulario_id — la cualificación se comportó por diseño, sin tocar su
  lógica.
- **Limpieza verificada:** 0 filas restantes en form_responses / contactos /
  contact_attributions para las 2 submissions QA. Dev server parado (sin listener).

## Verificación

- `tsc --noEmit` 0 errores; ESLint Field.tsx limpio; prettier OK (test formateado).
- `tests/forms-origen-cualificacion.test.mjs` 6/6 pass (con arnés canónico
  `--import ./tests/register.mjs`).
- `npm run quality` NO pasada: la suite completa está en rojo por
  `tests/esquema-tenant-invariante.test.mjs` (`ConversationNotes` falta en el fixture de esquema
  producción) — es de la hebra paralela de conversaciones/notas, no de esta unidad
  (formularios); el foco de formularios pasó en verde de forma aislada (ver arriba).
- `npm run test:e2e` no corrió: falta `next build` previo (error de webServer, no de código).

## NOTA de entorno

`.env.local` sigue con `CONFIG_ENC_KEY` truncada (misma nota de la prueba del 30-oct mañana):
para el dev server se usó la clave placeholder del arnés CI exportada en entorno; nada de esta
unidad tocó secretos cifrados.

# COMPLETADO — Barrido «await sin comprobar { error }»: ola final de conversaciones (30-oct tarde — Buffy, PR #689)

9 escritos ciegos del módulo Conversaciones reaccionan ahora al `{ error }` en lugar de
tragárselo (`persistir.ts`, `envio.ts`, `asignar.ts`, `memoria-bd.ts`, `orquestador.ts` y las
rutas `[id]`, `agente`, `respuestas-rapidas`): los fallos de bitácora/auditoría van a log con
contexto y, donde la respuesta depende del dato, la petición falla honestamente en vez de
responder como si se hubiera guardado.

Validación: `npm run quality` exit 0 y `npm run build` exit 0 sobre worktree; PR con CI
íntegramente verde antes del merge (hubo una repetición del job «Smoke E2E» tras la colisión
documentada del grupo global `e2e-tenant-qa`, no un fallo del código). Queda pendiente el
escáner estático para la siguiente ola (fila en el tablero).

# COMPLETADO — Citas Calendly heredan las UTMs capturadas de su contacto (30-oct tarde — Buffy, PR #690)

Las UTMs del Typeform sí se capturaban en `contact_attributions`, pero las dos vías por las que
nace una cita (webhook y sync por pull) solo miraban el `payload` de la reserva; 543 citas
entraron con las cinco columnas a null. Ahora rellenan los huecos desde el bloque vigente del
contacto vía los helpers canónicos `utmDeReservaConContacto` / `leerUtmContacto`
([lib/contacts/atribucion.ts](../lib/contacts/atribucion.ts)): la reserva manda por clave, no se
mezclan `first_*` con el bloque vigente, el spread no escribe nulls que borren columnas en
re-syncs, la re-entrega del webhook también rellena y un fallo de lectura queda registrado en log
sin tumbar la sync (la cita vale más que su procedencia).

Validación: test nuevo `tests/utm-cita-herencia.test.mjs` (7 casos de contrato + 2 de cableado),
suites de atribución existentes y `npm run quality` + `npm run build` exit 0 sobre worktree; CI
verde antes del merge. Limitaciones pendientes: backfill de las citas históricas (fila en el
tablero, decisión de Alex) y la vía GHL, que hoy tampoco hereda el origen del contacto.

# RELEVO (24-oct, tarde — Buffy) — estado del repo e hilos candidatos para el próximo agente

**Code review VSL 27-oct, FUSIONADO en `main` como `be9f7df0` (PR #664, Buffy):** revisión profunda de la superficie VSL con la
metodología de la skill security-audit (los agentes revisores externos no están disponibles en este
entorno). Cuatro fixes aplicados y testados con regresiones en `tests/vsl-live-tenant.test.mjs`:
(1) `syncContactWatchPct` filtraba `contacts` SOLO por email — un email compartido entre subcuentas
recibía el % visto de la sesión del otro tenant (corrección: `tenant_id` obligatorio, y `track`
devuelva `tenant_id` en su RETURNING); (2) el `viewer_id` del playback guardaba el anonId crudo en
vez del saneado, rompiendo el enlace identify→contacto; (3) `identify` era la única ruta pública VSL
sin rate limit; (4) `as any` del POST de vídeos sustituido por el helper tipado `jsonVsl`. CI del
SHA: Quality Gate + Build + Smoke E2E en verde (dos runs, con y sin el commit de docs); local:
`quality` (789 tests) + `build` verdes. **VERIFICADO EN PRODUCCIÓN (27-oct ~11:00Z):** Vercel
construyó el SHA fusionado (deploy `DUabPuZ7` Ready contra `app.scalixsystems.com`); smoke
controlado (sesión + 2 latidos + ended + ended repetido) devolvió 200 y en BD la sesión reunió los
51 segundos únicos, reached_end, el viewer_id saneado y el evento repetido idempotente; los
intervalos del heatmap escribieron (batch de 2 tramos a distinta velocidad) y el tráfico REAL
del player ya escribia batches de 11–12 tramos. Traza de humo borrada de la BD (sesión, playback,
eventos e intervalos `dbg-`/`freebuff-`); los batch reales son UUID y no se tocaron. El `identify`
respondió 200 con lead_email/lead_name escritos. **Único hueco pendiente:** el % visto en Leads
(`contacts.vsl_watch_pct`) está a 0 filas — no ha habido aún NINGÚN lead identificado en producción
desde que existe la función ( emails sintéticos por diseño no tocan contactos reales); el UPDATE
por subcuenta está cubierto por tests de regresión y se llenará con el primer lead real. **HUECO
CERRADO (27-oct ~14:10Z, Buffy):** la vía completa se verificó EN PRODUCCIÓN con un contacto
sintético marcado (`e2e-vsl-pct-…` del tenant del vídeo): `session` → `identify` → beats 200, y el
sync escribió `contacts.vsl_watch_pct = 60` (pos 54/90) que subió monótono a `73` tras un latido
posterior (66/90; `GREATEST` no baja), con `vsl_watched_at` marcado, `vsl_viewer_identities`
enlazado (contacto↔viewer), evento `video_viewer_identified` y 2 intervalos del heatmap a distinta
velocidad. Mismo flujo completo funciona hoy. Toda la traza (contacto incluido) se retiró: residuo
0 en `vsl_sessions`, `vsl_playback_sessions`, `vsl_tracking_events`, `vsl_watch_intervals`,
`vsl_viewer_identities` y `contacts`. Queda a 0 filas para leads REALES porque la primera
identificación real aún no ha ocurrido — ya no es un gap de código sino de tráfico. Los
intervalos de prueba con `start`/`end` separados más de 5 s los rechaza el sanitizador
(`lib/vsl/tracking.ts`, que es lo que manda el player real) y no son error. Hallazgos revisados y
descartados: rate limit en `vsl/live` (GET de
solo-lectura; lo pondera el backlog), DELETE sin feedback en el dashboard y métricas de `vsl_sync`
(falsos positivos de knip). Los hallazgos mayores del player ya se corrigieron en el #661 del
26-oct: no hizo falta re-fixes.

**Nota operativa — comprobaciones de despliegues (27-oct, Buffy):** el MCP de Vercel conectado a
Freebuff **no puede leer `growth-ops-app`**: `VERCEL_GET_DEPLOYMENTS`/`_GET_PROJECTS`/`_GET_TEAMS`
devuelven 403 (la cuenta integrada no tiene acceso al equipo del proyecto; `_GET_PROJECTS`
además lista 0 proyectos). Sustituto verificado: la **CLI de Vercel autenticada del checkout**
(`.vercel/project.json` apunta al proyecto correcto). Con ella:
`vercel ls --prod` (lista de production deployments y su estado), `vercel inspect <url>`
(alias de dominio y estado Ready/Building/Canceled), `vercel logs <url>` para runtime. Semántica
recordada al leer la lista: un `Canceled` de 9–14 s es la concurrencia de Hobby saltándose
intermedios (nada perdido, el último construye; gemelo de los runs de CI cancelados), y el
ignoreCommand de docs-only de `vercel.json` también puede devolver CANCELED — diagnosticar SIEMPRE
con `vercel inspect`/events, nunca solo por el color de la lista.

**Comparativa semanal A/B VSL EN EL PANEL (26-oct tarde, Buffy):** PR #650 fusionado (`b0a86266`):
el bloque desplegable «Comparativa de hitos entre vídeos» del panel VSL lee en cada visita la ruta
autenticada `vsl/ab-comparativa` (hitos 25/50/95 + play rate + % medio por vídeo del tenant; label
«experimento» para `vsl-ab-`), y el runbook deja de pedir SQL a mano. Verificado con `quality`
(789 tests) y `build` en verde; la ruta usa el mismo patrón de auth RLS-bypass que `vsl/metrics`
(INSPECTED + TESTED local; no se probó contra BD real — requiere login de subcuenta). El bloqueo
del experimento sigue siendo el mismo: pegar el snippet en vibepreview (fila 0 de «PENDIENTES DEL
DUEÑO»), sin cargas reales aún.

**Campaña A/B del segmento dinámico VSL LANZADA (26-oct tarde, Buffy):** PR #646 fusionado
(`d6ab3e23`), deploy producción Ready y probado con 32 cargas: el reparto 50/50 (`?ab=slugA,slugB`
en el embed) sirve ambas variantes y el control sin `ab` sigue sirviendo la v1. Variantes en BD:
`vsl-ab-a-oct26` (bucle 25 s) y `vsl-ab-b-oct26` (bucle 0 s), byte-iguales a la v1 salvo el inicio
del bucle. Fallo del dueño que arranca el reloj: pegar el snippet de [docs/VSL_AB_OCT26.md](VSL_AB_OCT26.md)
en vibepreview (fila 0 de «PENDIENTES DEL DUEÑO»). La comparación semanal 25/50/95% va en ese doc.
Precisión de fusión: se necesitó squash-admin tras 4 rebases seguidos — los nºcarriles paralelos
(#630–#632, #644, #647) fusionaban `main` cada pocos minutos y la exigencia «rama al día» hacía
perder la ventana; el contenido fusionado ES el rebaseado y los checks estaban en verde sobre el
SHA empujado.

**Estado verificado esta pasada:** `main` en `361b37c2` (25-oct: PR #640 VSL UI + PR #642 fix del
500 de `/api/vsl/session`), locales limpios. **Fix #642 verificado END-TO-END en producción**:
deploy `growth-ops-c8ijthcwu` Ready, dos POST sucesivos a `/api/vsl/session` devuelven 200 con el
mismo `sessionId` (upsert por vídeo+anon, playback nuevo por POST como diseño) y en BD una
`vsl_sessions` con `tenant_id` del vídeo + 2 playbacks + 2 `player_impression`; filas QA
(`qa-smoke-*`) retiradas tras la prueba, residuo 0. El tracking VSL (sesiones, heatmaps, sync
del % visto a contactos) vuelve a escribir desde este deploy — estuvo roto desde el 11-sep
(migración `20260911150000` impuso `tenant_id NOT NULL` sin trigger y el INSERT no lo pasaba).
Nota de repo: se limpiaron ficheros duplicados sufijo « 2» (1937 en `.next` + typeform/tests/
test-results, todos byte-idénticos al original); persisten inertes copias dentro de `.git`
(`index 2`, `AUTO_MERGE 2`…) — sugerido revisar la herramienta de sync que los genera.
Estado previo de la pasada (24-oct tarde): PRs #635 RLS InitPlan aplicada en producción,
#636 whitelist de branding, #637/#638 docs/e2e-cleanup, PR de docs/el acta incluidos. Producción
`app.scalixsystems.com` **verificada por smoke** (home/login/tracker/loader 200,
`x-vercel-cache: HIT`): sirve `770c87c7` y el último push `2e1102bd` es solo docs — el código
servido es equivalente. La migración del whitelist de branding está en `main` (PR #636) y
registrada en `schema_migrations`. Worktrees basura de `.freebuff/` eliminados; las ramas
`cf-custom-fields-pr`, `docs/handoff-clarity`, `fix/f1-raw-events-unique-total` y
`docs/consolidacion-y-relevo` se conservan en refs (commits sin fusionar, sin relevo activo).

**Hilos candidatos (por orden sugerido):**

1. **Dependabot abierto:** #630 (grupo minor y patch, checks en verde), #631 y #632 (bumps
   mayores, revisar CI antes de fusionar). Fusionar por familias, no en lote.
2. **Bucle EXPLAIN del cierre de la migración RLS (#635): CERRADO el 27-oct** — ver la sección
   «Efecto medido del InitPlan RLS (#635)» más abajo. Sigue en `PENDIENTES.md` el hallazgo de
   arquitectura del patrón de acceso a `appointments` (seq scan con quals OR).
3. **identify visitante→contacto sin escribir (23-oct):** causa raíz documentada en el bloque
   «DIAGNÓSTICO» — la landing no carga `loader.js` ni el player; la parte (b) opcional en código
   (que `loader.js` emita `window.gop('lead', …)` al identificar) es el hilo de código pendiente.
4. **Bloqueos del dueño** que frenan el resto: secretos del backup, migraciones pendientes de
   aplicar (`20261023100000_lanzamientos.sql`, las dos de forms si siguen sin aplicar),
   suscripción de webhook de Calendly, activación CAPI/Pixel y Meta CAPI. La lista completa está
   más abajo en «PENDIENTES DEL DUEÑO».

# COMPLETADO — Aplicar y verificar la migración 20261006090000 (RLS InitPlan + índices FK) en producción (24-oct, Freebuff)

Circunstancia al reclamar: la migración estaba **solo fusionada en `main`**, no aplicada en
producción. Medido en la propia BD:

- Mitad de índices sí aplicada (creados con exactamente las características de la migración y
  `idx_cfa_campaign` ya retirado); **mitad RLS InitPlan pendiente**: las 5 policies del advisor
  seguían evaluando `auth.uid()` por fila (el advisor `auth_rls_initplan` las seguía señalando).
- `supabase_migrations.schema_migrations` estaba **vacío** (0 filas): el proyecto se ha llevado por
  Dashboard/SQL sin registrar historial (y ahí quedó: 90+ versiones no registradas — problema
  aparte, fuera del alcance de esta reclamación).

Ejecutado y verificado en producción:

1. Dry-run `BEGIN…ROLLBACK` en la misma BD con **aserciones de equivalencia** dentro de la
   transacción (cada qual/with_check post = literal, cual-a-cual, `auth.uid()`/`auth.role()`/
   `auth.jwt()` → `(select auth.…)`), checks `permissive`/`cmd` intactos y prueba de
   comportamiento del role `authenticated` (RLS sigue filtrando sin sesión: 0 filas, sin error).
   Una aserción destapó el caso `activities.activities_select`: ya estaba en forma SubLink
   `( SELECT auth.uid() AS uid)` (render del deparse); la regex la enviolvería inútilmente — dadas
   simántica, se detalla en la migración y queda como caso de capas anidadas sin efecto.
2. Sondas JWT pre/post con un usuario real: contactos 911, citas 786, ventas 53, calendarios 0,
   actividades 10 — **idénticas antes y después** → la migración no abre ni cierra nada.
3. Aplicación real (transacción con aserciones post armadas, impide `COMMIT` indeseado). El advisor
   `auth_rls_initplan` quedó limpio; se cayó el coste de evaluar los helpers de Auth por fila.
4. Registro en `supabase_migrations.schema_migrations` como `20261006090000 /
optimize_rls_and_foreign_key_indexes` con los statements reales. El INSERT dupó contra una convención
   existente: un agente anterior ya llevaba el registro pasivo de esa versión con el nombre correcto;
   la línea se mantiene único con `version` como PKey, así que el historial queda coherente.

Rama `perf/rls-initplan-verificado`, PR de docs con el estado completado. **Bucle cerrado el
27-oct-2026**: ver la sección «Efecto medido del InitPlan RLS (#635)» más abajo; el historial vacío
del resto de migraciones queda documentado pero sin resolver.

# COMPLETADO — Efecto medido del InitPlan RLS (#635) sobre las lecturas de la agenda (27-oct, Freebuff)

Bucle abierto del 24-oct (SCALABILITY_AUDIT PR-2), **cerrado con medición en la BD de producción**.
Lo verificado, lo medido y lo que NO se puede medir:

- **VERIFIED — forma InitPlan en plan real** (EXPLAIN ANALYZE en la BD de producción, sonda en
  transacción con `ROLLBACK` y rol/JWT reales). Un listado de agenda ejecutado bajo
  `SET LOCAL ROLE authenticated` muestra los helpers de Auth resueltos UNA vez por statement:
  `auth.uid()`/`auth.role()` como `InitPlan … (never executed)` (se resuelven en la fase InitPlan,
  no por fila) y el match de tenant como `hashed SubPlan` (materializado una vez, lookup O(1) por
  fila: `ANY (tenant_id = (hashed SubPlan 1).col1)`). En la variante filtrada por
  `status IN ('scheduled','confirmed')` el barrido se apoya en `appointments_contact_id_status_idx`
  (index scan) y descarta por filtro 63 filas antes del LIMIT.
- **VERIFIED — advisor limpio y pg_policies en forma post-migración.** El conteo sobre
  `pg_policies` de policies cuyo `qual`/`with_check` referencian `auth.uid()`/`auth.role()`/
  `auth.jwt()` SIN estar envueltos en `( select auth.… )` devuelve **0**; el advisor
  `auth_rls_initplan` ya no señala nada (el 24-oct marcaba 5 policies).
- **MEDIDO — pg_stat_statements actual** (ventana desde el último reset; sin comparación
  temporal posible, ver abajo): las lecturas que mencionan `appointments` concentran el **28,15 %
  del tiempo de ejecución acumulado de la BD** (1203 s de 4273 s). Desglose del top:
  - Listados PostgREST `WITH pgrst_source … LEFT JOIN LATERAL (contacts)` de la agenda:
    12.718 llamadas × 16,8 ms y 12.805 llamadas × 10,7 ms.
  - Detalles pesados (`appointments.*` con `raw_payload` + `row_to_json` de
    contacts/setter/closer): ~90–551 llamadas × 212–572 ms de media.
  - Accesos intermedos: 91–328 ms de media con 90–627 llamadas cada uno.
- **INSPECTED — límite honesto de la comparación pre/post.** `pg_stat_statements` no conserva un
  snapshot previo al 24-oct, así que no existe medida por ventana del mismo shape antes/después.
  Intentar simular la forma antigua (helper inline sin envolver) en una consulta normal resultó
  inválida: el planificador hoistea `auth.uid()` inline también (200 000 evaluaciones: 94 ms básico
  vs 96 ms envueltas). La diferencia real solo existe en el qual de una policy RLS, donde el
  planificador no puede hoistearlo y lo evaluaba por fila; reproducirlo exigiría reaplicar la
  migración inversa en producción — descartado. Por tanto el beneficio del InitPlan se afirma a
  nivel de **forma de plan** (una evaluación por statement en vez de una por fila en cada listado
  de ~800 filas), no como porcentaje de ms ahorrados.
- **Hallazgo nuevo (EXPLAIN + stats):** el coste restante de las lecturas de `appointments` ya no
  está en los helpers de Auth, sino en el **patrón de acceso**: cada listado hace seq scan
  completo (~3.700 buffer hits compartidos, medido con RLS activo) porque los quals con OR
  (`is_admin_or_director() OR … OR setter_id = … OR closer_id = …`) impiden un índice para
  `ORDER BY appointment_datetime DESC LIMIT 25` combinado con la policy. Hoy cuesta 10–17 ms
  (tabla pequeña, ~800 filas / 7,7 MB) y es saludable; el riesgo es su crecimiento lineal con el
  volumen. No se propuso índice: el remedio real pasa por rediseñar el shape de la policy o de la
  consulta (decisión de arquitectura, no un índice nuevo).

Estado final del bucle: InitPlan/índices verificados en plan real, advisor limpio y share medido;
el trabajo restante (patrón de acceso y su crecimiento con volumen) queda en [PENDIENTES.md](../PENDIENTES.md)
para decidir cuando escale.

# COMPLETADO — Snapshot manual de pg_stat_statements (27-oct, Freebuff)

Necesidad: tras cerrar el bucle del InitPlan (#635) se quedó abierto el de tener línea base
para la PRÓXIMA medición — no había forma de comparar una ventana con otra (stats acumuladas
desde el 10-sep sin snapshot previo). Añadido como migración reproducible
[supabase/migrations/20261027120000_pgss_baseline_snapshots.sql](../supabase/migrations/20261027120000_pgss_baseline_snapshots.sql):

- `pgss_snapshots` + `pgss_snapshot_statements` (una fila por statement con queryid/calls/
  total_ms/mean_ms/query_left) y función `pgss_take_snapshot(note)` SECURITY DEFINER. RLS sin
  políticas y REVOKE a PUBLIC/anon/authenticated: solo SQL (postgres/servicio), espejo del
  patrón `platform_settings`. Ambas tablas añadidas a `EXCEPCIONES_SIN_TENANT` con motivo
  (datos globales de plataforma, no de una subcuenta).
- Dry-run obligatorio respetado: `BEGIN…ROLLBACK` con aserciones de comportamiento (n de filas,
  sin duplicados por (snapshot, queryid), RLS en ambas) — y el dry-run CAZÓ un bug real: la
  vista `pg_stat_statements_info` vive en el esquema `extensions` y con
  `search_path=pg_catalog, public` la función no la veía; se corrigió con nombres cualificados
  ANTES de tocar producción. La reversión quedó verificada (to_regclass null en las 3 piezas).
- Aplicado y registrado en `schema_migrations` (20261027120000 / pgss_baseline_snapshots, con
  rollback declarado). Primer snapshot REAL (baseline): id `9e8a1f2f-ae37-4462-aa54-0d51f4f22100`
  (4.852 statements, ~1,4 MB) — ancla el futuro índice compuesto `(tenant_id, status,
appointment_datetime DESC)` del diseño de agenda y cualquier otro cambio de rendimiento.
- Protocolo completo (incluye las reglas: mismo reset en ambos snapshots; delta = intervalo;
  desalojo de cache no es delta negativo) en [FREE_TIER_OPERATIONS.md, sección «Snapshots pg_stat»](FREE_TIER_OPERATIONS.md).
- Manual, NO cron a propósito: sin tarea programada que avalar en Vercel/Supabase free
  (presupuesto permanente); el valor es anclar decisiones concretas.

Auditoría pedida tras lo de la migración RLS: ¿qué ve `anon` por la RPC `public_tenant_branding`?
Estado real medido en producción:

- La RPC era SECURITY DEFINER devolviendo `settings -> 'branding'` **entero**: solo era "branding"
  por convención, no por restricción. Una clave propagada a `settings.branding` (la UI hace
  `{ ...currentBranding, logo_url }`) viajaba publicada a todo el mundo.
- Sin vías alternas: `tenants` sin ACL para anon (REVOQUE del 19-sep intacto), cero policies
  TO anon sobre tenants, cero vistas, y la única función con EXECUTE anon que toca tenants es la
  propia RPC. La exposición era EL channel de datos públicos por subcuenta.
- Hoja de ruta de cierre: proyección WHITELIST del' sólo las tres claves que pinta el consumidor
  (`name`, `accent`, `logo_url`), con `logo_url` NULL cuando no hay; semántica de filas intacta
  (0 filas = slug desconocido/inactivo; 1 fila con NULL = activo sin marca propia).

Aplicado con dry-run previo (BEGIN…ROLLBACK con `SET LOCAL ROLE anon` y aserciones) y verificado
post-apply como anon: scalix devuelve `{name, accent, logo_url}` exacto, qa-e2e una fila con
NULL, slug desconocido 0 filas; ACL reiterada (anon + authenticated). Registrado en
`supabase_migrations.schema_migrations` como `20261024120000/public_tenant_branding_whitelist` y el
fichero
[supabase/migrations/20261024120000_public_tenant_branding_whitelist.sql](../supabase/migrations/20261024120000_public_tenant_branding_whitelist.sql)
está fusionado en `main` (PR #636).

Regla que queda escrita: **lo público de tenants es EXACTAMENTE la proyección de la RPC; ninguna
nueva clave de branding sale por accidente** — si pintara algo más, hay que añadirlo a mano en la
whitelist. Ojo SCALABILITY no aplica; código app ni lecturas cambian.

# COMPLETADO — Cuenta Vercel compartida con Closer IA Ops: decisión «separa si el plan lo permite» (24-oct, Freebuff)

Pregunta del usuario: Closer IA Ops (proyecto propio, ajeno a Growth Ops) compartía equipo de Vercel
con producción de Growth Ops; ¿separa a otro team si el plan lo permite o si conviene? Evaluación:
en Hobby **no cabe un segundo equipo en la misma cuenta** (docs de Vercel: cada cuenta admite un
solo equipo Hobby); transferencia de proyecto con cero downtime solo está soportada hacia/desde
Pro (con owner en origen y miembro en destino). Decisión del propietario asumida en la conversación:
**dejarlo como está y solo documentar** — decisión de coste que es suya. Documentado en
[FREE_TIER_OPERATIONS.md](FREE_TIER_OPERATIONS.md): consecuencias compartidas (misma bolsa de CPU,
mismo slot de build), disparadores para reabrir la separación y las dos vías (cuenta nueva Hobby +
reimport, o Pro + Transfer). Sin cambios de código ni de Vercel.

# COMPLETADO — Atribuciones, agendas y ventas de colaboradoras visibles en las métricas (24-oct)

Las tablas de métricas por FUENTE («Actividad por fuente» del Dashboard y embudo por fuente de
Atribución) leían a cada contacto su canal crudo (`labelSource`: instagram, ficha…): un contacto
con atribución estructurada de colaboradora aparecía escondido tras el canal del enlace, y sus
atribuciones, agendas y ventas no decían quién las trajo. Los rankings por persona ya la nombraban
(TeamRanking tab Colaboradores para ventas, AgendasPorPersona tab Colaboradores para agendas con su
%M de show); la tabla por fuente era el hueco.

- `lib/analytics.ts`: nueva `etiquetaDeFuente(row, { nombresColaboradora })` — si la row lleva
  `collaborator_id`, la etiqueta es `Colaboradora: <nombre>`; sin nombre legible queda
  «Colaboradora» (la relación es cierta, el nombre no se inventa). Opt-in en
  `attributionBySource()` y `funnelBySource()` (param `nombresColaboradora`); sin el param nada
  cambia. Los modelos fraccionados (`funnelMultiToque`) no cambian: no conocen colaborador.
- `app/[tenant]/dashboard/page.tsx`: pasa `nombresColaboradora` desde los profiles ya cargados
  (collabProfiles) a la tabla de actividad por fuente.
- `app/[tenant]/marketing/adquisicion/atribucion/page.tsx`: añade `collaborator_id` al select de
  `contact_attributions` y una lectura de `collaborator_profiles` (id, name, status=active); en el
  embudo por fuente (modelos primer/último) los leads/ventas de colaboradoras salen con su nombre.
- Regen: `tests/atribucion-modelos.test.mjs` — 6/6 con regresiones nuevas (grupo exacto
  `Colaboradora: Ana` con su leads/ventas separados del canal crudo, «Colaboradora» sin nombre,
  contactos sin colaborador intactos, y compat sin opts). `npm run quality` completo: 789 unit +
  métricas, exit 0.

# COMPLETADO — Desglose por estado de resolución en el resolver de Meta y en las notas de cobertura (24-oct)

Tras el «resolver no resuelve y la acotación por campaña puede fallar en silencio», el builder
(llamando a `resolveMetaAttribution`) ya DECLARA la causa del hueco en vez de colapsarlo en
`resolved: false`:

- `lib/meta/ad-attribution.ts`: tipos `MetaCampaignEstado` (identidad / nombre / organica /
  sin_campaign / ambigua / sin_senas) y `MetaAdEstado` (toque / nombre / ambigua / sin_anuncio /
  sin_senas) expuestos en `resolveMetaAttribution()`, y `lib/meta/revenue-attribution.ts` agrega
  `coverage.estados` (contados sobre la MISMA resolución que llena filas y cobertura: el desglose
  explica el hueco, no lo replica — `booked − atribuido` cierra con los contadores).
- Notas con causas en Anuncios (`AdsTable`) y Análisis Meta (`RevenueAttributionView`): «X sin señal
  de anuncio en el toque, Y con nombre sin match en el catálogo, Z por nombres duplicados en Meta»;
  sin desglose (respuesta vieja) caen a la redacción base y nunca a mute.
- Regen: `tests/meta-revenue-attribution.test.mjs` (8/8, fixture de 4 escenarios),
  `tests/analisis-meta-cobertura.test.mjs` (4/4, notas de agenda→anuncio que consumen
  `coverage.estados`), `tests/ads-columnas-crm.test.mjs` (9/9). `npm run quality`: exit 0.

# COMPLETADO (veredicto NO) — Investigar si el ad_id del fbclid «fb.1.» sirve como señal del resolver (24-oct, Freebuff/producto)

Objetivo: los únicos toques con señal de anuncio son `contact_attributions.utm_content` con
«fb.1.» (click ID nuevo de Meta) o con el nombre del anuncio (ambiguo por placements duplicadas).
Se investigó si el blob «fb.1.» contiene el `adid` decodificable y verificable contra
`campaign_ads`. **Resultado: NO es decodificable a un id de anuncio real → no se añade al
resolver** (regla: no inventar señales; solo ids exactos).

Hallazgos sobre producción (sonda efímera, ya borrada del repo):

- 41 toques «fb.1.» en `contact_attributions`, todos de la campaña `120252786405750750`, cuyos
  anuncios SÍ están en el catálogo (campaign_ads), así que la verificación estadística era posible.
- Estructura empírica: quitar los 2 primeros carácteres del blob y decodificar base64url deja ver
  un TLV con claves ASCII (`extn`, `aem`, un byte-estado de 1 byte que varía entre filas, `pdof`, `adid`,
  `srtc`, `app_id` con su valor como dígitos ASCII, y un blob final de alta entropía) — el
  framing es estable en las 41 filas.
- El valor tras `adid` NO es el id del anuncio: barrido exhaustivo de todas las ventanas de 5–8
  bytes del payload entero (big y little endian) contra el catálogo real (ads + campañas) dio
  0 coincidencias en 41/41 filas; los runs de dígitos ASCII tampoco. El blob final es de alta
  entropía (cifrado), y la investigación de terceros ya defendía que «adid» del formato W no es
  el id del anuncio ni va en claro.
- Consecuencia: el resolver sigue con sus señas actuales (ad_id de toques con fbclid real +
  nombre de utm_content exacto y acotado por campaña) y queda como estaba, sin cambios.

# DIAGNÓSTICO — Por qué el identify visitante→contacto nunca ha escrito (23-oct)

**Causa raíz (probado sobre producción): el mecanismo está completo, pero sus dos entradas nunca
ocurren en el funnel real.** Ni un bug de escritura ni RLS: es wiring que falta en la landing.

1. **`analytics_visitors.contact_id = 0` (1.212 visitantes):** el stitching (`aplicarVinculo`,
   idempotente y auditado en `identity_matches`) SOLO se dispara con eventos de identidad del
   pixel (`lead`/`form_submit`/`appointment_booked`/`purchase` con `properties.email|phone`). En
   producción el pixel ha recibido 1.512 raws: 1.510 `page_view` y 2 `cta_click` — CERO eventos de
   identidad. La captura de leads es un widget de Typeform (home) y Calendly (agenda), servicios
   externos cuyos envíos nunca pasan por `tracker.js`; el tracker expone `window.gop('lead',
{email})` pero nadie lo llama. Los leads entran por webhook de GHL/Calendly sin `anonymous_id`,
   así que no hay visitante que enlazar.
2. **`vsl_viewer_identities` vacía y `vsl_sessions = 0`:** la ruta `/vsl` de la landing (392
   page_view recientes) NO incrusta nuestro player: no hay iframe `embed/vsl/*` ni
   `embed/loader.js`; el vídeo es un embed de **YouTube** (`fUT4Y02N-KQ`) con referencias Wistia.
   Sin iframe no hay `/api/vsl/session` (0 filas) y sin sesión no hay nada que identificar: el
   identify (`tccVSL.identify` + auto-captura por URL) vive en loader.js, que tampoco está.
   El vídeo `vsl-principal` (Bunny) está configurado en `vsl_videos` y `/embed/vsl/vsl-principal`
   y `/embed/loader.js` responden 200 en producción — las piezas están, la página no las carga.

**Arreglo propuesto (requiere editar el funnel de GHL, acción del dueño; nada de código bloquea):**
(a) sustituir el embed de YouTube por `<iframe src="https://app.scalixsystems.com/embed/vsl/vsl-principal">`
y añadir `<script src="https://app.scalixsystems.com/embed/loader.js">` en `/vsl`; (b) opcional en
código, listo para implementar: que loader.js, al identificar, emita también el evento pixel
`window.gop('lead', {email})` para que el MISMO email escriba `analytics_visitors.contact_id` vía el
stitching existente; (c) con loader.js en la página, los enlaces Calendly se decoran solos con
`salesforce_uuid=anonId` + UTMs y el puente de agendas sin optin pasa a funcionar. Hasta que la
landing cargue estas piezas, cualquier código nuevo de identidad no escribiría nada.

# COMPLETADO — Backfill de campaign_id aplicado en producción: hueco de ads cerrado (23-oct, PR #627)

Corredor `scripts/backfill-campaign-id.mjs` que invoca el backfill canónico
(`lib/contacts/backfill-campaign-id.ts`: idempotente, solo matches directas, guard
`campaign_id IS NULL`, orgánicas/ambiguas/sin-match nunca se escriben) por subcuenta, con medición
del hueco antes/después. **Aplicado en producción (verificado con relectura):** en
`women-digital-closer`, 32 contactos con UTMs de ads sin `campaign_id` quedaron asignados — todos a
`🟢 AGENDA | VSL | MUJER 20-50 AUDIENCE` (51 de la cohorte con UTM la llevan ahora). Quedan 63 sin
campaña que NO son hueco de ads: 55 orgánicas (tiktok_organic, etc.) y 8 UTMs sin match en el
catálogo (test-camp, dominio de GHL) — cola honesta, nada inventado. El corredor es idempotente:
segunda pasada `directas=0`. Validado: `npm run quality` (2.209 tests) y CI en verde para
`628ad06d`; fusionado en `main` (`718cd5ed`). Efecto en pantallas: la cohorte por campaña y el
embudo de atribución ya distinguen la campaña de origen de estos 32 contactos.

# COMPLETADO — Vista de Anuncios: columnas CRM por anuncio (23-oct, PR #625)

La pestaña Anuncios de Campañas une las filas de anuncios de `revenue-attribution` (la atribución
canónica, mismo orden de toques que «Análisis Meta») por `external_id` y añade las columnas
**Agendas / Asistencias / Cierres** con el MISMO rango de la barra global. Reglas: las columnas solo
aparecen si existe atribución a anuncio con contenido; un anuncio sin fila de atribución pinta «—»
(hueco ≠ cero); si la lectura del CRM falla, aviso amarillo con reintentar y la tabla Meta queda
intacta; se declara cuántas agendas del periodo quedan sin atribución a anuncio en vez de repartirlas.
Ficheros: `components/os/AdsTable.tsx`, `tests/ads-columnas-crm.test.mjs` (7 pruebas). Sin cambios de
rutas ni de lógica de atribución. Validado: `npm run quality` (2.209 tests) y CI en verde (Quality,
Build, Smoke E2E, gitleaks, Release gate) para `66e9464a`; fusionado en `main` (`6c69fc52`).

# COMPLETADO — Diagnóstico «solo la VSL concentra la atribución Meta» + sonda de solo-lectura (23-oct, PR #623)

**Resultado:** la concentración NO es un bug del panel — es cómo llega el tráfico. Medido sobre
producción con la sonda `scripts/sonda-atribucion-meta.mjs` (PR #623 fusionado; solo lectura, sin
PII en el log):

1. **Catálogo Meta = 10 campañas; solo `AGENDA|VSL|CLOSER` tiene delivery al funnel trackeado:**
   es la única con gasto relevante en el periodo del embudo (~1.4k €), 818 leads Meta y 51 leads
   del embudo. `TRAFICO|*` (~4.5k €) y `VISUALIZACION|*` (~400 €) marcan ~12 y ~26 leads Meta con
   **0 leads de embudo**: no apuntan a la landing trackeada, y sin clic al funnel no hay UTMs que
   capturar. `COLD AUDIENCE - Copia` no gastó nada.
2. **Los UTMs capturados son 100% de la VSL:** 51 contactos (37 LOOKALIKE + 14 COPIA), 53 agendas
   y ~1.0k eventos de pixel (929 sesiones, 879 anónimos, 15–23 oct) llevan
   `utm_source=120252786405750750` (id de la campaña VSL). Los `utm_campaign` con textos distintos
   («COLD LOOKALIKE», etc.) son etiquetas viejas de una plantilla reutilizada: el `utm_id`/id y los
   adsets `AD n | VSL | CLOSER` confirman la misma campaña. No hay ni un UTM de otra campaña en
   ninguna fuente medida (contact_attributions, appointments, raw_events, canonical_events).
3. **¿UTMs históricos de otras campañas recuperables?** En la BD, no: no existen. En GHL no se ha
   podido verificar localmente (el token está cifrado con la CONFIG_ENC_KEY de producción y la
   clave local falla con «unable to authenticate data»): la vía es la rama de atribución GHL que
   corre en el servidor (enriquecimiento/backfill), pendiente de deploy.
4. **Huecos reales de recuperación detectados (no son UTMs de otras campañas):** (a) 51 contactos
   con UTMs de ads en `contact_attributions` pero solo 19 con `contacts.campaign_id` — falta pasar
   el backfill de `campaign_id`; (b) `analytics_visitors` con 0 `contact_id` y
   `vsl_viewer_identities` vacía: el paso identify visitante→contacto nunca ha escrito (~879
   anónimos de la VSL son atribuibles si se enlaza); (c) compradores: 51 ventas, 47 sin ningún UTM
   (columnas y blobs vacíos) — solo recuperable leyendo fichas históricas de GHL, no desde la BD.

**Estado:** `probado` (SELECTs y sonda sobre producción); `no verificado` en GHL (credencial no
descifrable con la clave local). Ninguna fila fue modificada.

# COMPLETADO — Cron de Meta cada 30 min retirado: solo queda el schedule previsto (23-oct)

Causa del «corre cada 30 minutos»: el botón «Auto 30 min» de Campañas (`POST
/api/[tenant]/evergreen/admin/setup-meta-cron`) programaba en Supabase pg_cron un job
`meta-sync-30min-<tenant>` con `*/30 * * * *` (vía pg_net) que DUPLICABA la cadencia prevista
(GitHub Actions `cron-meta.yml`, diario 03:00 UTC; vercel.json solo tiene meta-ads 02:00 y
reminders 07:00). Cambios: la ruta pasa a DELETE-only (desprograma cualquier job
`meta-sync-30min-*`, mismo auth), el POST responde 405, el botón se retiró de la UI y hay prueba
de regresión (`tests/cron-meta-schedule-unico.test.mjs`) que impide cadencia sub-diaria de Meta en
workflows, vercel.json, la ruta y la página. Validado: `npm run quality` (2202 tests) y
`npm run build` en verde.
**Pendiente de producción (dueño, SQL Editor de Supabase):** `select jobname, schedule, active
from cron.job where jobname like 'meta-sync-30min-%';` para ver los jobs vivos y
`select cron.unschedule(jobname) from cron.job where jobname like 'meta-sync-30min-%';` para
retirarlos (o llamar al DELETE de la ruta con Bearer CRON_SECRET tras el despliegue).

# COMPLETADO — Portabilidad multitenant: L1 Lanzamientos fusionado en main (23-oct, PR #618)

Módulo completo en `main` (`95904341`): migración `20261023100000_lanzamientos.sql` (launches +
contact_launches, RLS RESTRICTIVE, SIN APLICAR aún en producción), núcleo puro de calidad de lead
(`lib/launch/calidad.ts`), calendario con apertura atómica (`lib/launch/lanzamientos.ts`), webhook
GHL de alta/encuesta/confirmación (secreto por subcuenta `LANZAMIENTO_WEBHOOK_SECRET`, sobres en
`raw_events`, deduplicado por SHA-256 del cuerpo), API del panel y pantalla `/lanzamiento` + menú.
Plan completo en `docs/PORTABILIDAD_MODULOS.md`.
Validado: `npm run quality` (format + lint + typecheck + 789 tests) y `npm run build` en local, y
CI en verde para `4bd22ffb` (Quality, Build, Smoke E2E 17m51s, gitleaks, Release gate, deploy de
preview); main recibe ese mismo árbol por fast-forward. El tablero debe mostrar «error controlado»
en `/lanzamiento` hasta aplicar la migración.
**Pendiente de producción (requiere credenciales del dueño):**

1. Aplicar `20261023100000_lanzamientos.sql` — antes, dry-run de comportamiento: que las uniques de
   `contact_launches` rechacen lo que deben y que el claim de apertura no conceda dos aperturas.
2. Registrar la versión en `supabase_migrations.schema_migrations` (misma que el fichero).
3. Conectar los 3 Custom Webhooks de GHL con la cabecera `x-ghl-secret` y
   `?evento=alta|encuesta|confirmacion`; guardar el secreto en Integraciones por subcuenta.

# COMPLETADO — Atribución Meta: seguidores, agendas y ventas por campaña/anuncio (23-oct)

Tres causas raíz, diagnosticadas con SELECTs de solo lectura sobre producción:

1. **Seguidores a 0 en todas las campañas/anuncios:** el cliente de Meta solo leía `actions[]`
   buscando un action_type de tipo follow; pero Meta reporta los seguidores de captación como CAMPO
   de insights (`instagram_profile_follow`, como `inline_link_clicks`), nunca dentro de `actions`.
   Ahora se pide en campaña y anuncio y gana el máximo de las dos lecturas.
2. **El resolver de atribución ignoraba los UTMs de los toques:** las columnas de la cita
   (`utm_source/utm_campaign/utm_content`) están vacías en la mayoría de filas, pero los blobs
   (`attribution_booking` sobre todo) SÍ los llevan — y se miraban solo ad_id/ad_name. Ahora
   `evidence()` cae a los UTMs del toque cuando la columna viene vacía, y usa `utm_content`
   ({{ad.name}} de Meta) para nombrar el anuncio acotado a la campaña, con las mismas reglas
   anti-ambigüedad de `resolver-anuncio.ts`.
3. **El embudo por cohorte no leía la atribución del contacto:** la ruta `/meta/revenue-attribution`
   ahora lee `contact_attributions` por lote y adjunta el toque vigente como ÚLTIMO recurso del
   resolver (la evidencia de la cita manda sobre la del contacto).

Ficheros: `lib/meta/client.ts`, `lib/meta/ad-attribution.ts`,
`app/api/[tenant]/evergreen/meta/revenue-attribution/route.ts`, tests de regresión en
`tests/meta-ad-attribution.test.mjs` y `tests/meta-revenue-attribution.test.mjs`. Validado:
`npm run quality` y `npm run build` en verde (typecheck local limpio tras retirar 4 copias
`*.d 2.ts` regenerables de `.next/types/` que envenenaban el tsc local; artefactos, no código).

**DESPLIEGUE Y SYNC VERIFICADOS en producción (23-oct, #619):** PR #619 mergeado con CI verde
(E2E incluido), deploy `dpl_x4Vt9m6…` READY con alias `app.scalixsystems.com`, y crons
re-lanzados vía GitHub Actions (`cron-meta.yml` y el nuevo `cron-meta-ads-manual.yml`, ambos
workflow_dispatch). Resultado medido en BD: campañas 9 sincronizadas con **1.811 followers totales**
(antes 0), funnel de la campaña de agenda 51 leads / 54 agendas / 7 shows; anuncios 249 sincronizados,
87 con followers (1.450 en ventana 90d).

**HUECO REAL QUE QUEDA (no es de código):** las 51 ventas cerradas siguen sin atribuir a campaña
porque los COMPRADORES no llevan atribución Meta en NINGUNA fuente de la app — verificada su fila de
`contact_attributions` (25 vacías, 7 organic/direct/IG/google, 0 con ID de campaña Meta) y los blobs
de su cita (6 con blob, ninguno con ID Meta). Los 51 contactos que SÍ están atribuidos a la campaña
de agenda no tienen ventas. La pista es el webhook de compra (Hotmart/Whop/Stripe): si el payload del
proveedor lleva las UTMs del comprador, hay que extraerlas en `toqueDesdePayload` y registrarlas;
si GHL las tiene, sincronizarlas. Sin esos datos capturados, ninguna corrección de código puede
atribuir la venta — y las campañas nuevas necesitan UTMs completos en el enlace.

# COMPLETADO — MCP: «autenticación correcta, descubrimiento fallido» (22-oct)

Causa: `validarAccessToken` buscaba el token en BD por el `jti` en crudo, pero se guarda `token_hash = SHA-256(token)`. Todo
Bearer válido daba 401 y `initialize`/`tools/list` nunca respondían. Ahora se busca por el hash y se comprueba que el `sub`
del JWT coincida con el usuario de la fila. **Tras desplegar, reconectar** (los tokens ya emitidos sirven: están bien en BD).

# COMPLETADO — Fix «Bad Request» al conectar el MCP a ChatGPT/Claude (22-oct)

Causa: el POST del consentimiento redirigía con 307 y el navegador reenviaba el POST al callback del cliente (en BD:
4 códigos emitidos, 0 canjeados). Ahora 303; además se acepta `client_secret_basic`, se admite http solo en loopback y la
pantalla de consentimiento indica el alcance (super admin = todas las subcuentas; resto = su subcuenta y su rol). Ver
`docs/mcp-server.md`. **Tras desplegar: reconectar ChatGPT/Claude** (crean un cliente nuevo).

# COMPLETADO — Conversaciones y Setting AI fundidos en una pantalla (22-oct)

`/conversaciones?tab=bandeja|plataformas|agente|entrenamiento|metricas`. Rutas antiguas redirigen; «Setting AI» sale del menú.

# COMPLETADO — Conversaciones: reparto, memoria y borrado de personas (22-oct)

- **Round-robin** entre setters activos (casilla en la config del agente, apagada por defecto), sin pisar asignaciones humanas.
- **Memoria por contacto**: resumen en `conversations.summary` + resúmenes de otras conversaciones de la misma persona.
- **`erase_person`** borra las conversaciones (por `contact_id` y por id de GHL). Mapa PII actualizado.
- **PENDIENTE (bloqueado por el sistema, no por código):** las 2 migraciones de Forms
  (`20261020120000_forms_csm_solo_alumnos.sql`, `20261020130000_forms_hardening.sql`) siguen SIN aplicar en producción: la
  herramienta de BD rechazó `apply_migration` otra vez. Hay que pegarlas en el SQL Editor de Supabase o autorizarlas.

# COMPLETADO — Conversaciones y agente de IA de setting (22-oct) · #603–#609

Bandeja de conversaciones (GHL → Instagram/Facebook) y agente de IA APAGADO por defecto. Detalle en
`docs/CONVERSACIONES.md`. Migración `20261022100000_conversaciones.sql` APLICADA en producción (3 tablas, RLS restrictiva,
solo SELECT para authenticated; se retiraron TRUNCATE/REFERENCES/TRIGGER). Tipos añadidos a `database-generated.ts`.

- **Núcleo puro** (ventana, estados, ingesta idempotente, decisión del agente, traspaso por reglas, redactor + validación).
- **Webhook** `/webhooks/ghl-mensajes` + guía de conexión en el catálogo; **pantalla** Conversaciones; acciones por rol;
  **responder**, **borradores** (aprobar/descartar) y **configuración** del agente (solo admin/director); **métricas**.
- Tests: ~100 nuevos, con el flujo completo (IA y envío simulados) y base en memoria.

## PENDIENTE (dueño)

1. **Conectar el webhook de mensajes en GHL** (workflows «Customer Replied» y «Message sent» con Custom Webhook y la
   cabecera `x-ghl-secret`; la guía sale en Integraciones › GoHighLevel).
2. **Verificar con la cuenta real:** escopes de lectura del token de GHL, que el cuerpo del webhook lleve los campos
   esperados y si GHL permite enviar por IG fuera de 24 h. Hasta entonces, empezar en modo BORRADOR.
3. Activar el agente solo cuando haya guion y enlace de agenda; probar con UNA conversación.
4. TikTok: no hay API de mensajería en España (EEE); solo lectura vía GHL.

## PENDIENTE (técnico)

- Incluir `conversations`/`conversation_messages` en el plan de borrado de personas (`lib/privacidad/*`) y en el mapa de PII.
- Memoria por contacto (resumen persistente), asignación round-robin, respuestas rápidas y etiquetas desde la pantalla.
- Sincronización de respaldo (hoy solo webhook) reutilizando `lib/ghl/conversaciones.ts`.

# UNIFICACIÓN COMPLETA DE RAMAS (22-oct) — todo en `main`, remoto limpio

Estado: el remoto solo tiene `main`. No hay PR abiertos. Las 6 ramas que dejaron otras sesiones (#594–#599) ya
estaban fusionadas y solo se borraron. Ramas locales superadas borradas (fases de Formularios, integraciones,
`backup/main-local-perf` = #551, `codex/skeleton-emptystate-adopcion`: 38 de 40 ficheros ya estaban adoptados).
Se conserva `rescate/linaje-viejo-20260913` (copia de rescate de 106 commits del 13-sep) hasta que el dueño decida.

Fusionado en esta pasada:

- **#600** un solo `Skeleton` compartido: 40 huecos de carga sueltos en 28 ficheros + test que impide volver a escribirlos.
- **#601** los leads del módulo de Formularios ahora se ATRIBUYEN (utm_*, `ref` de colaboradora) y su cualificación
  llega al contacto y a sus agendas, con código compartido con Typeform (`lib/contacts/origen-y-cualificacion.ts`).
  Hueco encontrado al revisar Formularios: antes `contact_attributions` no se escribía desde los formularios.
  Revisión de Formularios (lectura): envío público con idempotencia, límite de ritmo, honeypot, tope de tamaño;
  webhooks con HMAC, SSRF léxico y por DNS; CSV con protección de fórmulas; config pública sin pesos de scoring. Sin
  hallazgos graves. Matiz: el feedback de alumnos es anónimo (basta conocer un email) y el límite de ritmo es en memoria
  por instancia (aceptable en este plan).

## Pendiente de aplicar (lo bloquea el permiso, no el código)

Las 2 migraciones de Formularios NO están aplicadas (comprobado en BD el 22-oct): el sistema impidió aplicarlas desde
la sesión. Pegar en el SQL Editor de Supabase `supabase/migrations/20261020120000_forms_csm_solo_alumnos.sql` y
después `20261020130000_forms_hardening.sql`. Solo endurecen políticas RLS.

# CENTRALIZACIÓN DE RAMAS Y PENDIENTES (21-oct) — qué está en `main`, qué falta y quién lo hace

**Regla desde hoy:** el trabajo se centraliza aquí. Varias sesiones empujaban a la vez y el E2E de CI (grupo
`e2e-tenant-qa`) se cancelaba entre ellas, dejando el Release gate en rojo sin fallo real. Arreglado en #589
(`cancel-in-progress: false`). Para varias ramas dependientes: **una rama de integración, un solo CI, merge commit**
(así se hizo con #588 y #591). Trabajar en un `git worktree` propio, no en la carpeta compartida.

## Fusionado en esta centralización

- **#588** atribución, tracking y Meta (integra #567 campaña/anuncio exactos, #568 multi-touch, #569 stitching de
  identidad, #570 funnel por eventos, #573 tráfico web, #575 generador UTM, #576 reproceso, #577 CAPI inerte,
  #582 Pixel opt-in `_fbc/_fbp`, #583 despacho Lead/Schedule a la CAPI). **La CAPI sigue APAGADA**: exige Pixel ID
  numérico + token + `META_CAPI_ENABLED='true'`.
- **#591** módulo de Formularios completo (integra #572, #574, #578–#581, #585). Tablas `form*` ya aplicadas en BD.
- **#571** plantillas de email con React Email · **#584** Anuncios solo de cuentas seleccionadas · **#589** CI sin
  cancelaciones del E2E · **#592** correcciones de la revisión de código (otra sesión).
- Cerrados por estar dentro de los anteriores: #576, #582, #583, #572, #574, #578–#581, #585, #552. Ramas borradas.

## Ramas y PR que quedan

- **#590 Dependabot** (27 actualizaciones): falla lint/tests. No fusionar tal cual; cerrar y pedir grupos pequeños,
  o actualizar a mano por familias (empezar por `@typescript-eslint`).
- **Ramas SOLO locales sin PR** (decisión del dueño antes de borrarlas): `backup/main-local-perf` (1 commit, 16-oct),
  `codex/skeleton-emptystate-adopcion` (13 commits, 2-oct; comprobar si `components/ui/skeleton|empty-state` ya
  cubren lo suyo), `rescate/linaje-viejo-20260913` (106 commits, copia de rescate). No se han tocado.

## PENDIENTES DEL DUEÑO (por orden de impacto)

0. **Pegar el snippet A/B en vibepreview** ([docs/VSL_AB_OCT26.md](VSL_AB_OCT26.md)): sustituir el
   iframe del VSL por el que lleva `   &ab=vsl-ab-a-oct26,vsl-ab-b-oct26` (26-oct tarde: el snippet NO está pegado y el player ya
   no está incrustado en ninguna página real — verificado navegando; 0 sesiones del experimento).
   La comparativa semanal ya se apunta en el panel VSL; el
   experimento arranca cuando el snippet esté servido y recibiendo tráfico real; crítico el 2-nov.
1. **Aplicar 2 migraciones de Formularios** (solo endurecen RLS; el código no depende de ellas):
   `supabase/migrations/20261020120000_forms_csm_solo_alumnos.sql` (csm solo ve feedback de alumnos) y
   `20261020130000_forms_hardening.sql` (borrar solo admin/director; respuestas solo revisión). SQL Editor de Supabase.
2. **Calendly**: nunca ha entregado un webhook real (entrada del 19-oct): falta crear la suscripción por API
   (`POST /webhook_subscriptions`). Hasta entonces las citas entran solo con el cron diario (04:20 UTC).
3. **Secretos del backup** `BACKUP_DATABASE_URL` y `BACKUP_PASSPHRASE` (el backup nocturno falla cada noche sin ellos).
4. **Typeform**: añadir a la URL del formulario los campos ocultos `utm_source`, `utm_medium`, `utm_campaign`, `ref`
   (hoy 0 respuestas llegan atribuidas); formularios de feedback con `purpose=feedback`.
5. **Meta CAPI/Pixel**: decidir si se activa (Pixel ID + token con `ads_management` + `META_CAPI_ENABLED`) y el
   Pixel opt-in del tracker; `META_APP_SECRET` y `RESEND_API_KEY` por volver a pegar.
6. Google Analytics Admin API + propiedad GA4; cada closer conecta Fathom y Google Calendar; 48 asistencias por
   marcar; «Firmado fuera» (contrato) de la persona pendiente; orígenes del píxel; Cloudflare rate limiting;
   protección de contraseñas filtradas en Supabase.
7. Probar tras desplegar: un email real desde Configuración › Correos (plantillas nuevas), un cobro con otro correo
   (bandeja → «Es esta persona»), un formulario público de Formularios, y Contactos/Agendas como closer.
8. Decidir: textos «Academia» y «Winner» fijos en los correos de alumnos de todas las subcuentas (hacerlos configurables).

## PRÓXIMOS PASOS TÉCNICOS (míos)

- Recaptura completa del fixture de esquema (`esquema-produccion-20260923.json`) cuando haya conectividad al pooler.
- TanStack Query en pantallas pesadas y round-robin/enrutamiento (ideas de Cal.diy): opcionales.
- ~~Normalizar alias de canal («ig»/«instagram»)~~ HECHO: `lib/contacts/canal-alias.ts` aplicado en `labelSource` (analytics).
- Revisar con calma el módulo de Formularios en producción (se fusionó con CI verde y tests, sin revisión manual).

# COMPLETADO — barrido de errores: drift del artefacto de tipos BD (20-oct, Buffy) · `fix/platform-settings-invariante` (PR #586, squash `509c0405`)

`npm run quality` en rojo por dos tests del invariante de esquema. Aclaración de alcance del squash: el commit
trae SOLO la regeneración de `lib/types/database-generated.ts` (`npm run tipos:bd`; faltaban 8 tablas del catálogo
vivo: `Forms`, `FormResponses`, `FormSessions`, `FormVersions`, `FormWebhookDeliveries`, `FormWebhooks`,
`PlatformSettings`, `UserFathomConnections`). La excepción cerrada `platform_settings` en
`EXCEPCIONES_SIN_TENANT` y los espejos del invariante (`tests/invariante-tenant-negativo.test.mjs`, fixture
`esquema-produccion-20260923.json`) ya habían entrado en `main` por otra rama durante el rebase, así que el
commit fusionado quedó reducido al drift — el mensaje del squash menciona lo completo de la unidad anterior.
La fila del tablero se retiró al rebasear (resuelta, no es deuda). Deducción: las tablas `forms*`/`user_fathom_connections`
SÍ tienen uso en `main` actual (#525/#556), no eran legacy como parecía contra el `main` viejo.
Validación: `npm run quality` local PASS tras el rebase, Release gate de CI SUCCESS (el primer intento de E2E
fue colisión del grupo `e2e-tenant-qa` contra el PR `feat/forms-fase7-calidad` — resuelto con rerun del job,
según la regla del 14-oct). Pendiente declarado: el fixture del esquema sigue siendo la instantánea del 23-sep;
sin ruta IPv6 ni pooler desde esta red de desarrollo, la recaptura completa queda para cuando haya conectividad.

# FIX — Calendly nunca entregó un webhook real: solo el cron diario (19-oct, Claude Code)

Continuación del mismo reporte: Alex confirmó que más de uno de los leads de Typeform de hoy
**ya había agendado**, pero ninguno aparecía en el CRM. Diagnóstico con datos reales: las 749 citas
de los últimos 10 días se crean SIEMPRE en una ventana de segundos/minutos, una vez al día, que
coincide exactamente con las ejecuciones de `.github/workflows/cron-calendly-ghl.yml` (`20 4 * * *`
UTC, con el retraso habitual de GitHub Actions). **Cero citas se crearon fuera de esas ventanas en
10 días** — el webhook en tiempo real de Calendly (`app/[tenant]/evergreen/webhooks/calendly/route.ts`,
código listo, `CALENDLY_WEBHOOK_SECRET` guardado desde el 28-sep) nunca ha recibido una entrega real.

Causa: no existe en el repo ninguna llamada a la API de Calendly para crear la suscripción del
webhook (`POST /webhook_subscriptions`) — el secreto se guardó para verificar firmas, pero nadie
creó nunca la suscripción del lado de Calendly. No es autoservicio desde su panel; se crea por API.

**Fix:** `ensureWebhookSubscription()` en `lib/calendly.ts` — idempotente: si ya hay una suscripción
activa con nuestra URL exacta, no hace nada; si existe pero Calendly la desactivó (lo hace tras
fallos repetidos de entrega), la borra y crea una nueva. Si Calendly devuelve una `signing_key`
distinta a la que ya teníamos guardada, la persiste automáticamente (si no, las firmas de las
entregas reales nunca verificarían). Expuesto como botón «Activar tiempo real» en Configuración →
Integraciones → Calendly (`provider: 'calendly-webhook'` en el history-sync existente, mismo patrón
que el backfill de campos de GHL). Confirmado plan de pago de Calendly (Standard/Teams/Enterprise)
con el usuario — los webhooks no existen en el plan gratuito.

**Validado:** typecheck limpio, lint limpio, formato aplicado, 70/70 tests existentes de
calendly/integraciones en verde. **No pude probar la llamada real a la API de Calendly desde este
entorno** (el proxy de salida de este sandbox no permite llegar a `api.calendly.com`) — hay que
pulsar el botón en producción una vez y confirmar que las citas de hoy entran sin esperar al cron
de las 04:20 UTC. Si Calendly devuelve un error de validación inesperado (p.ej. rechaza el campo
`signing_key` en la creación), saldrá tal cual en el toast de error — reportarlo para ajustar la
llamada contra la respuesta real, no he podido verificarla contra la API en vivo.

# FIX — «Todo el equipo» en Agendas sin citas de Claudia para una closer (19-oct, Claude Code)

Reporte: una closer (Daniele) no veía sus agendas al elegir «Todo el equipo» en el calendario de
`app/[tenant]/crm/agendas/page.tsx`. Diagnóstico con datos reales (no supuesto): el selector
«Todo el equipo» existe para closer/setter con `data_scope='team'` desde antes del hallazgo F01 —
pensado para coordinar el calendario del equipo completo y no pisarse citas, NO para ver ventas o
cobros. La migración de seguridad del F01 (`20261003120000`, hace dos semanas) cerró el bypass de
`data_scope='team'` a solo liderazgo (admin/director/manager) en seis tablas a la vez, appointments
y contacts incluidas, sin distinguir que esas dos tenían un uso operativo legítimo para closer/
setter distinto del financiero.

**Verificado en producción antes del fix:** Daniele (closer, `data_scope='team'`) veía 22 citas
(solo las suyas) en vez de las 748/749 del equipo; Claudia (admin) es closer_id/setter_id en 726 de
esas 749 — es quien de hecho lleva el calendario. De sus 726, solo 3 resolvían el contacto embebido
para Daniele (el resto habría aparecido con el nombre en blanco, igual de inútil que no verlas).

**Migración `20261019200000`:** `is_team_scheduling_scope_allowed()` — mismo patrón que
`is_team_scope_allowed()` pero con la lista de roles ampliada a admin/director/manager/closer/setter
(afiliado sigue fuera). Aplicada SOLO a `appointments_select_scope` y `contacts_select_scope`; el
resto de tablas del F01 (sales, collections, contact_attributions, activities, stripe_payments)
sin cambios — ahí sí aplica el hallazgo original (afiliado viendo ventas/cobros ajenos).

**Verificado tras el fix:** Daniele pasa a ver 748/749 citas con los 748 contactos resueltos. Control
con un afiliado (mismo `data_scope='team'`, rol excluido a propósito): 0 filas ganadas, ni en
appointments ni en contacts — el hallazgo F01 original sigue cerrado para afiliados.

El segundo punto del reporte («no veo que traigan las preguntas de Typeform») resultó NO ser un bug:
el webhook (PR #556, en producción desde esta misma mañana) escribe `contacts.qualification` y la
copia a agendas existentes correctamente — verificado con los 7 envíos reales de hoy, cero huecos en
los 749 appointments del histórico. Solo 1 de esos 7 leads ya tenía cita (Ingrid Quevedo) y su cita
llevó las 10 respuestas sin problema. El resto simplemente no ha agendado todavía.

# COMPLETADO — Ola 1 del plan «copiar de otras apps» (20 oct) · #563 y #564

Al comprobar cada idea contra el código se descartó lo que ya existía o no aportaba:

- **cmdk (paleta ⌘K): descartado.** `components/os/GlobalSearch.tsx` ya es una paleta ⌘K (pantallas, contactos y agendas).
- **dnd-kit en el kanban de Seguimiento: descartado.** Cada tarjeta ya trae un selector «mover a etapa» que sirve en
  táctil; no compensa tocar tanto código.
- **Atomic CRM (línea de tiempo del contacto): ya existe** (`lib/contact-timeline.ts`).
  Hecho:
- **#563 búsquedas seguras:** `lib/search/like.ts` (`patronContiene`). «Gómez, Laura» rompía el `or()` de PostgREST y
  `_`/`%` eran comodines; aplicado a ⌘K, cobros, Typeform, reservas, nueva venta, nuevo cobro, nueva agenda,
  historial de emails y herramientas del agente de IA. Un test impide volver a montar el patrón a mano.
- **#564 filtros en la URL:** `lib/hooks/useParamUrl.ts` (sin dependencia nueva) en Agendas y Registro de ventas.
  El texto buscado NO va a la URL (nombres y emails).
  Pendiente opcional (valor menor o esfuerzo alto): TanStack Query en pantallas pesadas, react-email para las
  plantillas de email, ideas de enrutamiento y round-robin de Cal.diy.

# COMPLETADO — plan «aprender de apps open source» (19 oct) · #553 y #559

Licencias verificadas en los repos; se estudiaron los MIT (Umami, PostHog, Chatwoot, Mixpost, Ghost, Payload) y no se
copió código (solo ideas, sin avisos de licencia necesarios). Resultado por idea:

- **Adoptada — embudo por sesión (Umami):** visitas del píxel por sesión y conciliación con Meta solo de anuncios (#553).
- **Adoptada — modelos de atribución (Umami):** selector «Primer toque / Último toque» en el embudo por fuente de
  Atribución (#559, `funnelBySource(..., modelo)`; sin último toque se usa el primero).
- **Descartada — estados de contenido (Mixpost):** Contenido ya tiene un pipeline editorial más rico (idea →
  guionizado → grabado → editando → editado → publicado).
- **Descartada — «aplazada» (Chatwoot):** Seguimiento ya tiene `pendiente_recontacto` y las demás etapas; una etapa
  nueva exigiría migración (CHECK de `followup_stage`) para un beneficio marginal.
- **Sin resolver — Numok:** no se localizó su repo oficial, así que no se confirmó licencia.

# COMPLETADO — colaboradoras, devoluciones, revisión y limpieza (16-17 oct) · PRs #545–#554

- **Colaboradoras**: tareas propias (crean solo para sí; RLS de lectura acotada, migración `20261016100000` aplicada),
  embudo sencillo (agendaron/asistieron/cerraron) y registro de pagos simplificado con su origen («Colaboradora · X»).
- **Devoluciones**: marca «Devuelto» en Agendas para todo el equipo (venta `refunded` o pago devuelto en Stripe por
  email; no marca a quien recompró). Caso: pago del 14-oct devuelto el 15-oct sin venta en la app.
- **Revisión (#554)**: reserva abierta no cuenta como cierre en el embudo sencillo (D8); la bandeja de pagos no se
  monta para colaboradoras; `.in()` por email sustituido por cruce en memoria; mes de «Mi día» en zona del negocio.
- **Embudo**: visitas del píxel por SESIÓN y conciliación con Meta solo de anuncios (#553); cohorte solo-ads (#546).
- Ramas: solo `main` y un PR de Dependabot (#552, conflicto de peer deps de `@typescript-eslint`; que Dependabot lo
  rebase o cerrarlo). `backup: nocturno` falla cada noche hasta que existan los secretos (esperado).

Próximos pasos MÍOS: mejorar el recuento de sesiones del píxel con una función SQL (hoy descarga filas; vale hasta
decenas de miles); modelos de atribución primer/último clic (idea Umami, MIT); estado «aplazada» en seguimiento
(idea Chatwoot); `/login` sin subcuenta debería llevar al selector en vez de «subcuenta no existe»; revisar #552.
Próximos pasos TUYOS: secretos `BACKUP_DATABASE_URL` y `BACKUP_PASSPHRASE`; Google Analytics Admin API + propiedad
GA4; closers conectan Fathom/Calendar; 48 asistencias por marcar; «Firmado fuera» en Noelia; orígenes del píxel;
Cloudflare rate limiting; protección de contraseñas filtradas en Supabase; `META_APP_SECRET`/`RESEND_API_KEY`;
probar la app como colaboradora, closer y setter y decir qué chirría.

# COMPLETADO — embudo: visitas del píxel por SESIÓN y conciliación con Meta solo de anuncios (17 oct)

- El píxel ya funciona tras #534 (15–17 oct: 59 → 132 sesiones/día). Las visitas del embudo contaban FILAS de evento
  (161 eventos para 132 sesiones el 16-oct); ahora cuentan sesiones distintas (`lib/tracking/sesiones.ts`, idea del
  embudo por sesión de Umami, MIT).
- La conciliación compara `landing_page_view` de Meta con las sesiones del píxel que llegaron DE ANUNCIO (`fbclid` o
  utm de pago en la URL), que es lo comparable; si no se puede separar, usa el total.
- Medido el 17-oct (3 días): ~222 sesiones de anuncio del píxel frente a ~256 de Meta.
- Atribución primer/último clic (Umami) y estado «aplazada» (Chatwoot) quedan como ideas, sin implementar.

# COMPLETADO — píxel, embudo, GA4, «Mi día», contratos y backup (14-15 oct) · PRs #534–#543 (merged)

- **#534 píxel**: el tracker v1.2.0 envía `text/plain` en `sendBeacon`/`fetch` (evita el preflight CORS que
  perdía ~91 % de visitas en iOS/WebKit). Confirmar en 2–3 días que el píxel se acerca a las visitas de Meta.
- **Conciliación píxel vs Meta** (`lib/tracking/conciliacion.ts`): ok ≥0,7 · revisar 0,4–0,7 o >1,3 · crítico <0,4.
- **#536 GA4**: el selector de propiedades distingue 403 (API Admin sin activar) y permite ID manual.
- **#537 «Mi día»** por rol y `/dashboard` siempre accesible para setter/closer/afiliado; **#543** añade show/cierre
  personales (hueco, no cero) y marcar asistencia con un clic.
- **#538 contratos**: un contrato sin firmar de hace más de 7 días ya no bloquea; «Firmado fuera» para liderazgo.
- **#539 scroll**: `<main className="relative">` contiene los `.sr-only` absolutos (adiós al scroll vacío).
- **#540/#541 embudo**: coste por etapa solo sobre base de anuncios (`ads` / `todo CRM`); dos tramos
  (tráfico/personas) y marca de «mayor fuga».
- **#542 backup**: `backup-nocturno.yml` (pg_dump cifrado, artifact 30 d). PENDIENTE del dueño: secretos
  `BACKUP_DATABASE_URL` y `BACKUP_PASSPHRASE`; después lanzarlo a mano una vez.

Pendiente de mi lado: comisión del mes en «Mi día», cohorte de anuncios en etapas bajas del embudo, etiqueta ORG.

# COMPLETADO — barrido «error de carga ≠ cero»: DataHealthPanel dedupe (14-oct, Buffy) · `fix/barrido-error-carga` (PR #509, merged)

Continuación del barrido de PR #505 sobre el resto de `fetch→json` del cliente. Las pantallas de decisión
(subcuentas, fathom-revision, fin de subcuentas, registro de afiliados) ya declaraban el fallo; el único hueco real
era el dedupe de DataHealthPanel: la sección «Duplicados detectados»
solo se pintaba si había grupos, así que una fuente ilegible (500 o cuerpo roto) y «cero duplicados» eran
indistinguibles — la sección desaparecía en silencio. Arreglo: estado `dedupeError` con aviso visible
«fuente ilegible + Reintentar» en la sección, interpretación de contrato al estilo de `commissions/future`, y test de
regresión `tests/data-health-dedupe-error.test.mjs`. Validación: `npm run quality` PASS en local; CI VERDE del SHA
fusionado `91ab033f` (Release gate SUCCESS, 5 checks); deployment de producción de Vercel **READY** para ese SHA exacto.

Incidente menor documentado como regla nueva: el job **Smoke E2E** de CI usa un grupo de concurrencia GLOBAL
`e2e-tenant-qa` con `cancel-in-progress: true` sin scope por rama, de modo que otro PR en vuelo cancela el E2E del
corriente (y al revés). Un run del Release gate en `E2E_RESULT=cancelled` es COLISIÓN, no fallo del código: esperar a
que el otro run termine y rerun del job ≥ tocar el workflow (no se scopeó el grupo a propósito — existe para
serializar la QA contra la misma BD de tenant).

# VALIDADO EN RAMA — Onboarding de conexión MCP (14-oct-2026, Codex) · rama `codex/mcp-connection-onboarding`

- **Entregado:** Configuración → Conexiones IA (MCP) es ahora un flujo accionable con URL
  copiable, pasos por cliente, diagnóstico de servidor, explicación OAuth/sin token manual y
  gestión de conexiones ya autorizadas.
- **Compatibilidad:** la metadata OAuth anuncia `read offline_access`; la autorización exige
  `read`, rechaza scopes desconocidos y conserva la rotación de refresh tokens existente.
- **Ficheros:** `components/settings/McpConexionesPanel.tsx`,
  `app/api/mcp/management/route.ts`, metadata OAuth MCP, `tests/mcp-server.test.mjs`,
  `docs/mcp-server.md` y este handoff. Sin DDL ni cambios financieros.
- **Validación:** focal MCP 14/14, `npm run quality` OK, `npm run build` OK. Los warnings del build
  son preexistentes y no afectan a los ficheros modificados.
- **Pendiente de cierre:** PR, merge y comprobación visual/funcional en producción.

# VALIDADO EN RAMA — Centro global de Super Admin (14-oct-2026, Codex) · rama `codex/superadmin-platform-menu`

- **Entregado:** entrada global desde el perfil del superadministrador, centro de plataforma,
  accesos explícitos a Subcuentas y Conexiones IA (MCP), distinción visual entre alcance global y
  tenant actual, y guard visual para que el centro solo se pinte a un Super Admin. MCP conserva su
  modelo correcto: conexiones globales por usuario y acceso únicamente a sus tenants autorizados.
- **Ficheros:** `components/os/Header.tsx`, `app/[tenant]/settings/page.tsx`,
  `app/[tenant]/settings/platform/page.tsx`, `tests/profile-entrypoint.test.mjs`,
  `tests/tenant-provisioning.test.mjs` y este handoff. Sin cambios de API, base de datos, RLS ni
  lógica financiera.
- **Verificación:** `npm run quality` PASS (1.697 pruebas de app + 789 de métricas, 0 fallos),
  `npm run build` PASS, pruebas focales 23/23, `git diff --check` PASS y `npm run dead-code` PASS
  informativo (solo deuda preexistente).

# COMPLETADO — error de carga ≠ cero en proyección de comisiones futuras (14-oct, Buffy) · `fix/futuras-error-de-carga` (PR #505, merged)

Bug S1 §6.8 «un error de carga no es un estado vacío» (variante de cliente), confirmado con captura:
los tres consumidores de `GET /api/[tenant]/evergreen/commissions/future` (página de comisiones,
dashboard de equipo y ColaboradorDashboard) hacían `d?.rows ?? []`: el 500 llega por el MISMO
`r.json()`, su cuerpo `{ error }` no lleva `rows` y el `.catch` devolvía `[]` — así «no se pudo leer
la fuente» se pintaba como «no hay comisiones por cobrar» y las cifras de proyección, impagos y
cobros del próximo mes eran 0 EUR con look de certeza. Arreglo: contrato dividido canónico en
[lib/commissions/future-response.ts](../lib/commissions/future-response.ts)
(`interpretarRespuestaFuturas()` + tipo `FilaFutura` completo, retirando las copias locales de tipo)
y aviso visible «fuente ilegible + Reintentar» en los tres paneles y en el centro de control; ningún
importe falso. Test de regresión `tests/comisiones-futuras-error-carga.test.mjs` (contrato del
helper con fixtures + aserciones fuente para congelar el patrón). Validación: `npm run quality`
PASS en local (format:check, lint sin warnings nuevos, typecheck —2 errores de tipo cruzado al unificar FilaFutura, resueltos por causa raíz—, 1705/1705 + 789/789) y CI VERDE del SHA fusionado
`edc81aae` (9 checks: Build, FLTC+dead code, Smoke E2E, gitleaks, Release gate). El dead-code no
reporta hallazgo para los ficheros tocados.

# VERIFICADO LIVE — sonda RLS multitenant PASS (13-oct, Buffy) · gate G1 con modo live cerrado

`RLS_LIVE_CONFIRM=1 npm run test:rls:live` (autorización explícita del dueño en la sesión) ejecutó
la sonda [scripts/qa/rls-multitenant.mjs](../scripts/qa/rls-multitenant.mjs) contra el proyecto
activo con fixtures efímeros autolimpiables (no existe proyecto Supabase de staging separado —
Supabase Free tiene un solo projecto; la sonda está diseñada para eso y borra sus fixtures al
terminar). Resultado: exit 0 y «PASS: RLS ORG_A/ORG_B SELECT/INSERT/UPDATE/DELETE + usuario
miembro de ambas subcuentas» — el gate G1 del informe de certificación deja de depender solo de
la batería estática y queda verificado en modo live con credenciales de QA reales.

# COMPLETADO — SPEC-18 PR-0: certificación final de lanzamiento (13-oct, Buffy) · `feat/spec18-pr0-launch-inventory` (PR #500, merged)

Decisión emitida en [FINAL_LAUNCH_CERTIFICATION_REPORT.md](FINAL_LAUNCH_CERTIFICATION_REPORT.md)
aplicando el algoritmo §44 con evidencia real: **NOT_READY para lanzamiento público/comercial**
(billing SaaS MISSING —G6 FAIL—, self-serve BLOCKED, DR drill sin ejecutar —G13 FAIL—, MCP y
carga UNVERIFIED) y **CONDITIONAL_READY acotado al alcance que ya opera hoy** (operación interna
del dueño con controles compensatorios documentados; una beta privada exigiría aprobación humana
EXPRESA y su plan de compensación). Consolidación honesta de las 10 auditorías previas
([FINAL_REPOSITORY_INVENTORY.md](FINAL_REPOSITORY_INVENTORY.md) +
[SPEC_TO_CODE_TRACEABILITY.md](SPEC_TO_CODE_TRACEABILITY.md), 14 módulos, 9 PARTIAL con
pruebas reales y 3 bloqueados por decisiones BUSINESS) — ninguna prueba se marca pasada si no se
ejecutó. Evidencia fresca: `npm test` 1693/1693 y `test:metrics` 788/788 en SHA `f087d07e`;
CI VERDE del SHA fusionado `e2d4a3db` (Build, FLTC, Smoke E2E 5m23s, gitleaks, Release gate,
Vercel; el primer run fue cancelado por el cancel-in-progress al chocar con #499 — no es fallo,
diagnosticado con los logs). Slice real: `lib/launch/gates.ts` — la política de decisión §44 como
módulo puro fail-closed (CONDITIONAL exige control compensatorio documentado y alcance acotado;
UNVERIFIED bloquea aunque «parezca bien») + `tests/launch-gates.test.mjs` (11 tests) que congelan
la decisión contra futuras regresiones de gating. Agrupada con #499 sin sobrescribir su fila.
Siguiente acción exacta del dueño: las 8 tareas priorizadas del §N del informe (1ª: decisión
BUSINESS del billing SaaS, que desbloquea G6 y los PRs bloqueados de SPEC-16 §5 y SPEC-13 §5).

# COMPLETADO — estabilidad de `CONFIG_ENC_KEY` + diagnóstico de secretos (13-oct, Codex) · rama `codex/config-encryption-stability`

- **Causa raíz confirmada:** no existía fallback aleatorio (el único `randomBytes` genera el IV AES-GCM), pero la llave se aceptaba con cualquier longitud, se releía en cada operación, no tenía huella y el panel confirmaba un guardado sin releer la fila. En producción, `META_APP_SECRET`, `RESEND_API_KEY` y `YOUTUBE_CLIENT_SECRET` conservaban fechas antiguas: los reintentos de la UI no habían sobrescrito esas filas.
- **Corrección:** `CONFIG_ENC_KEY` obligatoria (mínimo 32 bytes UTF-8, sin whitespace exterior), validación en arranque Node y caché inmutable por proceso; se conserva `enc:v1`, AES-256-GCM y SHA-256 histórica. Cada secreto nuevo guarda fingerprint HMAC, el POST relee y verifica la fila antes de responder éxito, y GET/runtime distinguen `key_mismatch` de `decrypt_error` sin exponer material sensible.
- **Diagnóstico:** `GET /api/[tenant]/evergreen/settings/integraciones/crypto-diagnostics`, limitado a administradores, devuelve estado por nombre de secreto y nunca valor/ciphertext/llave/fingerprint.
- **Producción:** migración Supabase `20261013210039_integration_settings_key_fingerprint` aplicada y verificada; `CONFIG_ENC_KEY` de Vercel quedó `sensitive` y dirigida a Production + Preview. Las tres credenciales históricas irrecuperables requieren una última regrabación después del despliegue para adquirir fingerprint.
- **Verificación:** `npm run quality` (2.463 pruebas, 0 fallos), test focal 8/8, `npm run build`, `npm run dead-code` y `git diff --check` pasan. El primer smoke CI detectó correctamente la ausencia de la llave; el workflow ahora usa una llave fija exclusiva de QA en build/runtime (nunca la de producción). `dead-code` solo informa deuda preexistente.

# COMPLETADO — SPEC-17 PR-0: auditoría de escalabilidad/rendimiento/coste (13-oct, Buffy) · `feat/spec17-pr0-perf-baseline` (PR #497, merged)

- **Reclamación de carril:** SPEC-17 (SaaS Scalability, Performance & Cost), fase PR-0 AUDIT → BASELINE → PROFILE obligatoria antes de PR-1..PR-10. El baseline medido EXISTE: `docs/FREE_TIER_OPERATIONS.md` (6-oct: DB ~48 MB, top `appointments` 7,7 MB / `audit_logs` 3,6 MB; `pg_stat_statements` top = lecturas de appointments; migración `20261006090000` de InitPlans/índices ya comprometida). **Hallazgo principal de este PR, con evidencia de código:** el reparto de presupuesto de cron está duplicado ad-hoc en 4+ rutas (reminders/monthly/analyze-calls/reels) y calcula `Date.now() + perTenantBudget` en cada iteración — NO está anclado al deadline global, así que el peor caso es `N × presupuesto` y no el global (viola de facto la regla «el deadline es global por invocación» de FREE_TIER_OPERATIONS/AGENTS.md; con 2 tenants es mudo, a escala es noisy-neighbor + 504).
- **Ficheros que toca:** `docs/SCALABILITY_ARCHITECTURE_AUDIT.md` (nuevo), `lib/perf/presupuesto-cron.ts` (nuevo — reparto puro anclado al deadline global con corte declarado), `app/api/[tenant]/evergreen/cron/reminders/route.ts` + `cron/monthly/route.ts` (cableado mecánico del helper, sin cambiar contratos de salida), `tests/perf-presupuesto-cron.test.mjs` (nuevo) y esta fila del handoff.
- **Relationado:** consume el baseline de FREE_TIER_OPERATIONS sin duplicarlo; los hallazgos restantes requieren credenciales/dueño (sin staging). Los tests fuente-regex de crons (tests/cron-monthly-reminders.test.mjs, auditoria-efectos-externos) se ajustan si el cableado los rompe.
- **Base:** `40b3ece7` (merge de #495).
- **Resultado (13-oct, cierre):** PR #497 fusionada con CI VERDE. Entregado [SCALABILITY_ARCHITECTURE_AUDIT.md](SCALABILITY_ARCHITECTURE_AUDIT.md) (matriz MEASURED/SUSPECTED/UNMEASURED + 5 hallazgos) y el fix real del reparto desanclado: helper `lib/perf/presupuesto-cron.ts` (cuotas ancladas al `stopAt`, corte declarado; 7 tests —uno destapó un hang con n=Infinity y se corrigió por causa raíz—) cableado en `cron/reminders` y `cron/monthly` sin cambiar sus contratos (`ok`/`tenants`/`cortado`). Local: `npm run quality` PASS, `npm test` 1682/1682. Pendiente declarado: PR-1 SLIs por ruta; PR-2 EXPLAIN tras aplicar `20261006090000`; cableado de `analyze-calls`/`reels` y pruebas de carga/noisy-neighbor requieren staging (nada se afirma medido que no lo esté).

# COMPLETADO — SPEC-16 PR-0: auditoría de SaaS Admin & Customer Success (13-oct, Buffy) · `feat/spec16-pr0-saas-admin-audit` (PR #494, merged)

[SAAS_ADMIN_ARCHITECTURE_AUDIT.md](SAAS_ADMIN_ARCHITECTURE_AUDIT.md): matriz del estado REAL —
tenancy/RLS/audit/impersonación «Ver como» VERIFIED (el ticket cifrado 30 min+OTP ya cumple el MVP
del §18); PARTIAL la consola de provisioning, Data Health y ciclo de tenant; MISSING por grep 0:
staff memberships de plataforma, tickets, incidentes globales, billing propio del SaaS (coherente
con SPEC-13), Customer Health y telemetría de uso del producto. Anti-duplicación decidida: el
cliente SaaS YA es `tenants`; sin billing propio el directorio NO añade columnas «plan» (decisión
BUSINESS de SPEC-13 §5 bloquea PR-2/3). Y el primer slice REAL de PR-1:
`lib/platform/rbac.ts` (matriz §6 fail-closed sobre el binario `is_super_admin` de hoy, denegados
motivados por flujo ausente —sin DDL ni rutas vivas—) + `tests/platform-rbac.test.mjs` con 9
tests adversariales del §27 (usuario de tenant ≠ staff, revocación, rol corrupto, acceso
excepcional nunca implícito). El test de suscripción destapó un fallo de diseño real en la matriz
v0: sin billing propio, `ver_suscripcion_tenant` se deniega a TODOS hasta PR-3 (un hueco no es un
cero). Local: `npm run quality` PASS (788/788); CI del SHA fusionado VERDE (Build, FLTC+dead
code, Smoke E2E, gitleaks, Release gate). PR-1 queda BLOQUEADO por decisión BUSINESS: jerarquía
de roles de plataforma propuesta (owner/admin/soporte/cs/billing/auditor) esperando aprobación
del dueño antes de crear `platform_staff_memberships`.

# MIGRACIÓN LIVE + RAMA VALIDADA — OAuth Google centralizado (14-oct-2026, Codex) · rama `codex/google-oauth-central`

- **Alcance:** credenciales globales para GA4, Google Calendar y YouTube; consentimientos y tokens
  separados por servicio; retirada de Gmail API y de Client ID/Secret por tenant.
- **Entregado:** cliente OAuth único de plataforma mediante `GOOGLE_OAUTH_CLIENT_ID` /
  `GOOGLE_OAUTH_CLIENT_SECRET`; consentimientos separados para GA4, Calendar, YouTube lectura y
  YouTube publicación; refresh/access token cifrados por conexión; refresco automático; desconexión
  con revocación; GA4 con selector de propiedad y error 403 legible; Calendar personal por miembro;
  YouTube sin el antiguo OAuth Playground. Gmail API se retira: Resend sigue siendo el canal de
  salida y el escáner de facturas por Gmail devuelve 410 sin afectar las facturas ya importadas.
- **Seguridad:** tokens cifrados con `CONFIG_ENC_KEY`, state+PKCE, permisos mínimos, revocación al
  desconectar, autorización tenant-scoped, consentimiento de Calendar ligado al usuario y cero
  scopes restringidos de Gmail. Revisión focal de seguridad sin hallazgos abiertos.
- **Migración:** `20261013143000_google_oauth_centralized.sql` añade access token/expiry/estado de
  reautorización y las variantes `youtube` / `youtube_publish`. **Aplicada en producción** el
  14-oct mediante transacción después de `BEGIN … ROLLBACK`; registrada con la versión exacta
  `20261013143000`. Verificación live: cuatro columnas presentes, cero providers inválidos y cero
  formas de owner incompatibles. Advisors ejecutados: ningún hallazgo nuevo atribuible a este DDL.
- **Validación fresca tras rebase sobre `main`:** `npm run quality` PASS (aplicación + 789 métricas,
  0 fallos) y `npm run build` PASS. El rebase conserva tanto el OAuth central con PKCE como el
  diagnóstico/fingerprint de `CONFIG_ENC_KEY` fusionado después.
- **Activación pendiente (externa):** Vercel no contiene todavía `GOOGLE_OAUTH_CLIENT_ID` ni
  `GOOGLE_OAUTH_CLIENT_SECRET`. Crear/seleccionar el cliente OAuth Web global, registrar exactamente
  `https://app.scalixsystems.com/api/oauth/google/callback`, activar Analytics Admin/Data, Calendar,
  YouTube Data y YouTube Analytics APIs, configurar esas dos variables para Production + Preview y
  completar la pantalla de consentimiento/verificación de Google. Después: smoke real con GA4,
  YouTube lectura/publicación y Calendar de un closer.
- **Base revalidada:** `d3ee52da` (`origin/main`).

# COMPLETADO — SPEC-15 PR-0 + slice PR-1: automation audit + capa de señales (13-oct, Buffy) · `feat/spec15-pr0-automation-audit`

[AUTOMATION_ARCHITECTURE_AUDIT.md](AUTOMATION_ARCHITECTURE_AUDIT.md): el motor conceptual mapeado a sus
equivalentes reales (detector determinista, Copilot con frontera de autoridad, 3 colas humanas,
crons con claim, audit_logs, tasks, popover de notificaciones) — los MISSING/PARTIAL son el delta
PR-1..PR-10 sin reescribir nada. Y con el primer slice REAL de PR-1: `lib/growth/signals.ts`
(contratos GrowthSignal + detector de Show Rate con guardas de muestra/ventana/cobertura/sync,
puro, sin LLM) y `tests/growth-signals.test.mjs` con los fixtures del §27 — 9/9 PASS local, no
inventaría caídas cuando los outcomes están sin resolver (por diseño: la falsa alarma del §6.4).
La tabla `growth_signals` queda PENDIENTE de aprobación del dueño (§5 del doc).

# COMPLETADO — SPEC-14 PR-0: auditoría UX/UI del frontend (13-oct, Buffy) · `feat/spec14-pr0-ux-audit`

[UX_UI_AUDIT.md](UX_UI_AUDIT.md): inventario del sistema real (23 componentes ui, IA de `lib/nav.ts`
deliberada, estados de datos honestos, QA visual 1-oct), matriz de 10 pantallas con problemas
DOCUMENTADOS (DASHBOARD_AUDIT 25-sep con navegador real, S1 §6.7/6.8 QA 1-oct) y los deltas UX
reales consolidados: KpiCard canónico, contrato global de filtros, UI de incidencia Data Health
con dry-run, timeline 360 con marketing/VSL, onboarding (ON_HOLD por SPEC-13 §5), accesibilidad
automat efecto contemplado y visual regression (PR-9/10). Sin rediseño: consolidación incremental
integrada con SPEC-06/07/08/10.

# COMPLETADO — SPEC-13 PR-0: auditoría de producción y readiness SaaS (13-oct, Buffy) · `feat/spec13-pr0-production-audit`

Matriz de preparación con evidencia por área y veredicto fundado en
[PRODUCTION_READINESS_AUDIT.md](PRODUCTION_READINESS_AUDIT.md): **NOT_READY** como SaaS comercial
self-serve (billing de plataforma MISSING — grep 0 en 117 migraciones; entitlements MISSING;
restore drill nunca ejecutado; sin staging; rotación de secreto pendiente; excepción
`resource_links` abierta) y **READY** como plataforma operada internamente (lo que es hoy).
Plan de remediación PR-0..PR-10 adaptado al real; sin orchestrating code (la SPEC lo pedía así).
Las 5 decisiones BUSINESS del §5 del doc desbloquean PR-2/3/4/5/6 de esta SPEC.

# COMPLETADO — PR-1 master: batería adversarial transversal de tenant isolation (13-oct, Buffy)

T-5 del [inventario](MASTER_ARCHITECTURE_INVENTORY.md) resuelto en rama
`feat/pr1-master-tenant-bateria`: `tests/bateria-tenant-isolation-master.test.mjs` (11 tests en
`npm test`) con los 10 escenarios del §6 re-ejecutando (sin duplicar) las invariantes por módulo
(MCP, cash, webhooks Fathom, atribución, colaboradores, escáner service-role, esquema, Storage,
agente IA y la sonda live A/B anclada). Mapa escenario→guarda→suite canónica en
[TENANT_ISOLATION_BATTERY.md](TENANT_ISOLATION_BATTERY.md). Batería 11/11 PASS local; la evidencia
RLS live sigue en `npm run test:rls:live` (requiere credenciales + confirmación).

# DECISIONES BUSINESS transversales tomadas por el usuario (13-oct-2026) · rama `docs/decisiones-business-transversales`

T-2 del [inventario](MASTER_ARCHITECTURE_INVENTORY.md) resuelto — las 4 desbloquean los PRs que
esperaban (registro completo con evidencia en el hallazgo de cada módulo):

1. **Opportunity (SPEC-09 H-1 → PR-3): sin tabla** — el modelo real es Agenda-ofrecida → Venta;
   la equivalencia se documenta (`offered`/`pipe_value`/`payment_deal` + dedup con `opportunity_id`
   opcional) y NO se crea `opportunities`.
2. **Billed Revenue (SPEC-09 H-4 → PR-5): NOT_APPLICABLE** en el catálogo — plan de cuotas
   programado + cobrado cubren el ciclo; sin entidad de facturas ni espejo de Stripe Invoices.
3. **Nomenclatura (25-sep P3-2 → PR-6 de SPEC-07): adoptar el vocabulario de METRICS.md** —
   «Contratado», «Cobrado (Caja)», «Neto (P&L)»; cada métrica con un solo nombre en toda la UI.
4. **`query_db` (SPEC-11 H-1 → PR-1–5 de MCP): degradar primero, retirar tras paridad** —
   deprecada desde PR-1; retirada en PR-5 solo cuando ChatGPT y Claude funcionen con las tools
   canónicas probadas en sesión real.

# EN CURSO — SPEC-12 PR-0: auditoría transversal de consolidación (13-oct, Buffy) · rama `feat/spec12-pr0-master-audit`

- **Reclamación de carril:** SPEC-12 (Master Architecture Audit & System Integration), fase PR-0
  obligatoria antes de PR-1..PR-10. Consolida las 8 auditorías de la Fase 2 (#479/#481/#482/#483/
  #484/#485/#486/#487, todas abiertas sobre `b71dcf55`) en un único inventario con estado REAL por
  módulo (todos PARTIAL con su delta documentado: la capa de dinero y la seguridad del acceso están
  muy por delante del ciclo comercial y de los catálogos) + 6 hallazgos transversales nuevos
  (T-1: riesgo de colisión al fusionar las 8 PRs por la misma ancla del handoff — plan de orden
  incluido; T-2: 4 decisiones BUSINESS que desbloquean módulos distintos de una vez; T-3:
  honestidad de coberturas dependientes de datos de producción; T-4: sin recorrido E2E integral;
  T-5: sin batería adversarial transversal de tenant isolation; T-6: sin duplicación de fuentes de
  verdad definitiva).
- **Ficheros que toca:** `docs/MASTER_ARCHITECTURE_INVENTORY.md` (nuevo) y esta fila del handoff.
  Sin cambios de código; `git status` limpio salvo ese doc y `.freebuff/` excluido a propósito.
- **Relationado:** las 8 PRs anteriores — este doc es su índice y no repite su contenido.
- **Base:** `b71dcf55` (merge de #480).

# EN CURSO — SPEC-11 PR-0: auditoría del servidor MCP (13-oct, Buffy) · rama `feat/spec11-pr0-mcp-audit`

- **Reclamación de carril:** SPEC-11 (MCP Gateway multi-tenant), fase PR-0 obligatoria antes de
  PR-1..PR-10. CONCLUSIÓN CLAVE: un servidor MCP completo YA existe (OAuth 2.1 + PKCE, rotación de
  refresh, revocación por jti, rol mcp_reader con whitelist GRANT SELECT + transacción READ ONLY,
  discovery RFC 9728/8414, JSON-RPC 2.0 protocolo 2025-06-18, docs de conexión para ChatGPT y
  Claude) — NO se implementa un segundo servidor. El delta real: las tools actuales son SQL libre
  read-only (`query_db`) y la SPEC-11 prohíbe SQL arbitrario — se sustituyen por tools canónicas
  tipadas que consumen SPEC-07/08/09 (H-1); faltan scopes granulares con permisos por tool (H-2),
  binding de UNA subcuenta por autorización (H-7), auditoría de accesos MCP (H-3), pantalla de
  conexiones con revocación (H-4), rate limits (H-5) y prueba real de clientes (H-6, PR-10).
- **Ficheros que toca:** `docs/MCP_ARCHITECTURE.md` (nuevo) y esta fila del handoff. Sin cambios de
  código; `git status` limpio salvo ese doc y `.freebuff/` excluido a propósito.
- **Relationado:** PRs #479–#486 propias abiertas (SPEC-04…10). El contrato de datos que las tools
  MCP devolverán (data_status/metric_version) consume sus decisiones al fusionarse.
- **Base:** `b71dcf55` (merge de #480).

# EN CURSO — SPEC-10 PR-0: auditoría de Data Health y auto-reparación controlada (13-oct, Buffy) · rama `feat/spec10-pr0-datahealth-audit`

- **Reclamación de carril:** SPEC-10 (Growth Data Health & Controlled Self-Healing), fase PR-0
  obligatoria antes de PR-1..PR-10. Los checks de salud existen y tienen reglas bien escritas
  (webhooks con silencio≠rotura, conectores con 4 luces y «parcial», cross-source con 10 tipos de
  check, sync-runs con actas) y pruebas; el delta verificado por ausencia (grep 0 resultados:
  incident/repair/dry_run): H-1 sin catálogo versionado ni comprobación de KPIs entre pantallas,
  H-2 sin gestión de incidencias persistente, H-3 sin contrato de reparación (los mecanismos
  existen: replay con dry-run, backfills con claim, dedupe manual GET/POST), H-4 sin score con
  metodología ni métricas MTTD/MTDR, H-5 sin marco de impacto para la severidad.
- **Ficheros que toca:** `docs/DATA_HEALTH_ARCHITECTURE.md` (nuevo) y esta fila del handoff. Sin
  cambios de código; `git status` limpio salvo ese doc y `.freebuff/` excluido a propósito.
- **Relationado:** PRs #479/#481/#482/#483/#484/#485 propias abiertas (SPEC-04…09); el delta
  construye ENCIMA de ellos por fases, sin duplicación.
- **Base:** `b71dcf55` (merge de #480).

# EN CURSO — SPEC-09 PR-0: auditoría de Revenue Operations (13-oct, Buffy) · rama `feat/spec09-pr0-revenue-audit`

- **Reclamación de carril:** SPEC-09 (Revenue Operations Intelligence), fase PR-0 obligatoria antes
  de PR-1..PR-10. Matriz de las 6 entidades contra el esquema real: la base canónica del cash existe
  y está PROBADA (canonicalCash con refunds y reversos), pero el ciclo comercial tiene tres
  huecos estructurales verificados — H-1: "Oportunidad" NO es entidad gestionada (sin tabla ni
  estados; solo campos de agenda y una llave opcional de dedup), H-2: asignación a setters sin
  cobertura (setter_id 0/610, 25-sep), H-4: "Billed Revenue"/facturas no existe como concepto (solo
  plan de cuotas y cobros) — más H-5 (disputas sin entidad) y H-6 (suscripciones sin métricas de
  ciclo). Dos decisiones BUSINESS documentadas para el usuario: entidad Opportunity sí/no y
  facturación aplicable o NOT_APPLICABLE.
- **Ficheros que toca:** `docs/REVENUE_OPERATIONS_ARCHITECTURE.md` (nuevo) y esta fila del handoff.
  Sin cambios de código; `git status` limpio salvo ese doc y `.freebuff/` excluido a propósito.
- **Relationado:** PRs #479/#481/#482/#483/#484 propias abiertas (SPEC-04…08); este PR-0 reutiliza
  sus conclusiones y las de DASHBOARD_AUDIT del 25-sep en vez de duplicarlas.
- **Base:** `b71dcf55` (merge de #480).

# EN CURSO — SPEC-08 PR-0: auditoría del Copilot de IA (13-oct, Buffy) · rama `feat/spec08-pr0-ai-copilot-audit`

- **Reclamación de carril:** SPEC-08 (AI Growth Intelligence Copilot), fase PR-0 obligatoria antes
  de PR-1..PR-10. La frontera de autoridad que la spec exige ya existe en código (lista blanca de
  tools con clase lectura/escritura_memoria/accion_material, tenant fijado server-side, sin SQL
  libre) y la detección de anomalías es determinista-primero con dedupe por fingerprint. El delta
  documentado: contrato de respuesta evidence-first con validador pre-entrega (H-1), intent planner
  (H-2), descomposición determinista de cambios (H-3), dataset de evaluación (H-4), suite de
  prompt injection (H-5) y presupuesto por tenant (H-6).
- **Ficheros que toca:** `docs/AI_COPILOT_ARCHITECTURE.md` (nuevo) y esta fila del handoff. Sin
  cambios de código; `git status` limpio salvo ese doc y `.freebuff/` excluido a propósito.
- **Relationado:** PRs #479/#481/#482/#483 propias abiertas (SPEC-04…07) — definen los contratos
  data_status/estados que PR-1 consumirá; coordinación por tablero.
- **Base:** `b71dcf55` (merge de #480).

# EN CURSO — SPEC-07 PR-0: audit de métricas y dashboards (13-oct, Buffy) · rama `feat/spec07-pr0-analytics-audit`

- **Reclamación de carril:** SPEC-07 (Growth Intelligence & Analytics), fase PR-0 obligatoria
  antes de PR-1..PR-10. Clave: la auditoría de dashboards del 25-sep ya existe con evidencia de BD
  real (`docs/DASHBOARD_AUDIT.md` + `DASHBOARD_CORRECTION_PLAN.md`) — este PR-0 la extiende en vez
  de duplicarla: verifica qué sigue vigente tras #478/#480 (P1-1 de cash canónico quedó CONSUMADO
  desde la auto audit: 10 consumidores hoy frente a 1), mapea los contratos que la SPEC-04/05/06
  ya normalizan y registra el delta que falta (contrato global de consulta, exportaciones,
  scorecard de closers, cohortes con madurez declarada).
- **Ficheros que toca:** `docs/ANALYTICS_ARCHITECTURE.md` (nuevo) y esta fila del handoff. Sin
  cambios de código; `git status` limpio salvo ese doc y `.freebuff/` excluido a propósito.
- **Relationado:** PRs #479/#481/#482 propias abierta (SPEC-04/05/06). Sus contratos y los
  del plan de corrección vigente son insumos directos de PR-1+; coordinación por tablero.
- **Base:** `b71dcf55` (merge de #480).

# EN CURSO — SPEC-06 PR-0: audit de Person 360 y Customer Journey (13-oct, Buffy) · rama `feat/spec06-pr0-person360-audit`

- **Reclamación de carril:** SPEC-06 (Customer Journey Intelligence & Person 360), fase PR-0
  obligatoria antes de PR-1..PR-9: mapa real del grafo (sesiones → touchpoints → persona → agendas →
  oportunidad → venta → pagos), huecos (H-1: la timeline no integra marketing/VSL/pixel y H-4:
  herramientas IA de persona parciales) y plan adaptado que SOLO extiende lo existente
  (`buildContactTimeline`, gateway IA, modelo VSL PR-1b). No se tocan SPEC-04 ni SPEC-05.
- **Ficheros que toca:** `docs/PERSON_360_ARCHITECTURE.md` (nuevo) y esta fila del handoff. Sin
  cambios de código; `git status` limpio salvo ese doc y `.freebuff/` excluido a propósito.
- **Relationado:** PRs #479 (SPEC-04) y #481 (SPEC-05) propias, todavía abiertas — sus contratos de
  estados/touchpoints son los consumibles de PR-2/PR-3 de este módulo; coordinación por tablero.
- **Base:** `b71dcf55` (merge de #480).

# EN CURSO — SPEC-05 PR-0: auditoría de atribución, fuentes y touchpoints (13-oct, Buffy) · rama `feat/spec05-pr0-attribution-audit`

- **Reclamación de carril:** SPEC-05 (Growth Attribution Intelligence Engine), fase PR-0 obligatoria
  antes de PR-1..PR-9: mapa del sistema de atribución real, matriz de capacidades y hallazgos con
  clasificación VERIFICADO/INSPECCIONADO/PROBADO, sin rehacer lo que SPEC-04 ni el motor de #478
  (fusionado) ya cubren.
- **Ficheros que toca:** `docs/ATTRIBUTION_AUDIT_REPORT.md` (nuevo) y esta fila del handoff.
  Sin cambios de código; `git status` limpio salvo ese doc y `.freebuff/` excluido a propósito.
- **Relationado:** la PR #479 (SPEC-04 PR-0, propia) sigue abierta esperando merge; los contratos de
  touchpoint de SPEC-05 respetarán lo que SPEC-04 PR-1+ defina — coordinación por el tablero.
- **Base:** `b71dcf55` (merge de #480), que ya incluye el motor de revenue attribution de #478.

# EN CURSO — SPEC-04 PR-0: auditoría y línea base de integridad de datos (13-oct, Buffy) · rama `feat/spec04-pr0-linea-base`

- **Reclamación de carril:** SPEC-04 (Growth Data Integrity Engine), fase PR-0 obligatoria antes de
  PR-1..PR-8: matriz de capacidades (implementación actual / problema reproducido / cambio mínimo /
  riesgo / test) + línea base del pipeline real, sin construir sistemas paralelos.
- **Ficheros que toca:** `docs/SPEC04_DATA_INTEGRITY_BASELINE.md` (nuevo) y esta fila del handoff.
  No toca código: `git status` limpio salvo ese doc y `.freebuff/` excluido a propósito.
- **Base:** `851d53c6` (merge de #477). No interfiere con PRs activas de otros agentes.

# LISTO PARA FUSIONAR · Embudo atribuible campaña/anuncio → agenda → asistencia → venta → cash (13-oct-2026, Codex)

- **Rama:** `codex/revenue-attribution-funnel`, nacida de `origin/main` (`851d53c6`).
- **Objetivo:** añadir una vista operativa en Campañas que permita detectar qué campaña o anuncio
  genera agendas pero pierde asistencia, cierre o cobro, usando exclusivamente la atribución y las
  fuentes canónicas ya existentes.
- **Reglas:** no inferir `ad_id`; desconocido no equivale a cero; reservas abiertas no son ventas;
  cash deduplicado entre Stripe y cobros internos; toda consulta con `tenant_id` y paginación.
- **Scope reservado:** `lib/meta/revenue-attribution.ts`,
  `app/api/[tenant]/evergreen/meta/revenue-attribution/route.ts`,
  `components/os/RevenueAttributionView.tsx`,
  `app/[tenant]/marketing/adquisicion/campanas/page.tsx`, pruebas focales y este handoff.
- **Implementado:** motor puro y auditable, endpoint paginado y tenant-scoped, y pestaña
  `Embudo CRM` en Marketing → Campañas. Resume agendas, asistencia, no-show, ventas, facturación,
  cash, gasto y ROAS; permite alternar campaña/anuncio y respeta periodo, cuenta y campañas.
- **Cobertura real WDC (mes en curso al validar):** 78 agendas totales, 65 elegibles, 11 asistidas,
  24 no-show, 21 con campaña y 0 con `ad_id`. El panel muestra esta falta de cobertura y no inventa
  anuncios históricos; el tracking futuro ya preserva `ad_id` cuando el origen lo entrega.
- **Validación:** 3 pruebas focales PASS; `npm run quality` PASS (suite de aplicación + 788 tests de
  métricas, formato, lint y tipos); build de producción PASS; `git diff --check` PASS. No requiere
  migración: reutiliza las fuentes canónicas existentes.
- **Siguiente exacto:** abrir PR, esperar CI, fusionar en `main` y verificar el despliegue y la UI
  productiva en `app.scalixsystems.com`.

# PR #472: checkout consolidado a main (13-oct, Buffy) — CI 9/9 VERDE, merge y despliegue verificados

- **Qué fue:** todo lo que estaba sin commitear en el checkout (sesiones 25-sep → 13-oct) se inspeccionó,
  commiteó en una rama única (`feat/wip-consolidacion-funnels-meta-access`), rebasada dos veces
  sobre main que se movía (por #470/#471 y luego #473/#474) y entró vía PR #472.
- **Contenido:** diagnóstico del pixel de Funnels (`trackingEventsSeen`), badge «Renombrada» en Campañas
  con el endpoint de nombres previos (lib/campaigns + app/.../meta/campaigns), resolver de atribución
  por identidad + backfills consumibles desde la ruta de históricos, loader del pixel que propaga UTMs
  a Calendly preservando el anonId, tipos regenerados (OpenAPI 12-oct), migración nueva MCP
  (`20261010140000_mcp_reader_grants_sync_catalog.sql`), auditoría y plan de dashboards, y tests
  canónicos de las tres piezas (resolver, backfill, nombres previos); funnel-visual adaptado al
  nuevo formato multilínea de la firma (la intención del assert no cambia).
- **Validación:** `npm run quality` PASS local antes del primer push y de nuevo tras cada rebase
  (exit 0 con pipefail); CI 9/9 PASS en la rama (calidad, build, secretos, Smoke E2E 5m57s y Release
  gate). Una primera corrida E2E quedó CANCELADA por la concurrencia `e2e-tenant-qa` con la PR #473
  (el run más nuevo cancela la suite del tenant QA compartido: no es un fallo); re-lanzada igual
  y verde.
- **Excluido de propósito:** `.freebuff/` (snapshots internos del workspace, con node_modules y
  `project-id`) sigue sin trackear; era el único resto sin commitear y se dejó; la rama de la
  consolidación se borró tras el merge (local y remota).
- **Despliegue:** main → Vercel Production `● Ready` 3 m tras el merge (`6f4af4a7`).
- **Siguiente exacto:** ninguno de este bloque; revisar #473 si se toca el tracking de citas y
  evaluar los pendientes de `docs/DASHBOARD_CORRECTION_PLAN.md` (P1-1, unificar cash canónico)
  como próximo trabajo grande.

# funnel_leads = 19 EN PRODUCCIÓN (12-oct tarde, Buffy) · merge #465 + #469 + sync — VERIFICADO en BD y en UI

- **Problema que la UI destapó:** al verificar la página de Campañas los leads de LOOKALIKE
  NO aparecían ni como Leads Funnel: la columna exacta de la página (`funnel_leads` de
  `campaigns`) se computa en la SYNC por cruce UTM (no por contacts.campaign_id) y el cruce
  exigía utm_source ∈ {facebook, ig…} + nombre crudo — los 19 contactos reales reportan el
  **id de campaña en utm_source** y Calendly trae '+' como espacios: 0 para TODAS las campañas.
- **Arreglo 1 (lib/meta/sync.ts, #465):** fuente válida = etiqueta conocida **O** id numérico Meta
  (`^1\d{14,17}$`); nombre comparado con la normalización canónica ('+'→espacio). CI 9/9 verde tras
  un rebase (main se movió; Smoke E2E 4m34s con el arreglo incluido).
- **Arreglo 2 (mismo fichero, #469):** el match añade la vía IDENTIDAD directa — si la fuente de la
  atribución ES el id de ESTA campaña, cuenta aunque el utm_campaign histórico congelado ("- Copia")
  no case con el nombre actual. Con solo #465 quedaban fuera los 5 "- Copia" (BD: 14).
- **Verificado en producción (cerrado el ciclo completo):** sync con #465 → BD 14/192 → PÁGINA REAL
  en navegador (sesión OTP): fila LOOKALIKE = LEADS FUNNEL 14. Después merge #469 → sync →
  **BD: LOOKALIKE = 19 funnel / 192 meta** y **UI real: LEADS FUNNEL = 19** (comprobado fila a fila
  en el navegador, segunda visita tras el despliegue). totalFunnelLeads del tenant = 19.
- **Limpieza:** password temporal del QA rotado a aleatorio y ficheros con credenciales borrados;
  ni en chat ni en repo. WIP anterior (ficheros ajenos que ya estaban modificados antes de empezar)
  sigue intacto en el checkout, sin commitear, como estaba.

# CERRADO, FUSIONADO, DESPLEGADO Y VERIFICADO · Identidad Meta en agendas (13-oct-2026, Codex)

- **Git/producción:** PR #476 fusionada en `main` (`417edf12`). Vercel `growth-ops-app`
  desplegado `READY` como `dpl_7f4bXMuuqWj3ic55mD7G9gV2LixQ`; alias
  `app.scalixsystems.com` confirmado sin error.
- **Implementado:** catálogo mínimo y tenant-scoped de campañas/anuncios; resolución determinista
  de `campaign_id`/`ad_id` a nombres; nombre + ID visibles en calendario, tabla y detalle; captura
  futura de `campaign_id`, `ad_id` y `adset_id` desde GHL y el pixel first-party. Nunca se infiere un
  anuncio a partir de una campaña o un ad set.
- **Validación:** 27 pruebas focales PASS; `npm run quality` PASS (suite completa + 788 métricas);
  build local PASS; CI completo PASS tras reintentar un timeout externo de Google Fonts: calidad,
  secretos, build, Smoke E2E Playwright (5m41s) y release gate.
- **Evidencia en UI real:** una agenda con `utm_source` numérico muestra ahora `Campaña: 🟢 AGENDA |
COLD LOOKALIKE AUDIENCE`; su detalle conserva `Campaign ID 120252786405750750` y muestra campos
  separados de anuncio/ad set. Consola del navegador sin errores.
- **Backfill GHL ejecutado:** la carga histórica terminó y actualizó las 103 agendas GHL existentes.
  GHL no devolvió `ad_id`, `ad_name` ni `ad_set_id` para ninguna de esas citas antiguas; permanecen
  explícitamente como `—`. No reconstruirlos ni inferirlos. Las citas nuevas sí guardarán esos
  identificadores cuando GHL o el pixel los entreguen.
- **Siguiente exacto:** observar una cita Meta nueva y confirmar que llega `Ad ID` en el detalle. Si
  sigue vacío, revisar el payload real de GHL/landing: el código ya preserva el campo, pero el origen
  debe enviarlo.

# CERRADO, FUSIONADO, DESPLEGADO Y VERIFICADO · Acceso y navegación accesibles (13-oct-2026, Codex)

- **Git/producción:** PR #470 fusionado en `main` (`6af1efc5`). Vercel `growth-ops-app`
  desplegado `READY` como `dpl_6seGVbnMy5tbbmHTRE9gvP3QErgR`; alias
  `app.scalixsystems.com` confirmado sin error. Solo se usó el deployment automático del merge.
- **Alcance:** menú móvil, login, recuperación y lectura pública inicial del branding. No modifica
  permisos, sesión, RLS, esquema de Supabase ni módulos de negocio.
- **Implementado:** el menú móvil reutiliza el `Sheet` Radix ya presente y hereda contención de
  foco, cierre con Escape, clic exterior y devolución del foco; expone estado abierto, destino
  actual y secciones colapsables mediante ARIA. Login anuncia y traduce errores sin filtrar mensajes
  técnicos de Supabase. El formulario espera a que termine la validación de subcuenta, evitando
  pedir credenciales o reemplazar campos durante esa transición. Recuperación anuncia el éxito y
  refuerza el contraste del CTA.
- **Fiabilidad/rendimiento:** layout y login comparten una única promesa en vuelo para
  `public_tenant_branding`; un fallo transitorio no se cachea y tiene techo de 8 s. Una fila sin
  branding personalizado se reconoce como tenant válido y usa la marca por defecto; solo cero filas
  significa inexistente. El formulario permanece estable durante hidratación y se habilita al
  terminar la comprobación, evitando tanto nodos desprendidos como esperas infinitas.
- **TESTED local:** 38/38 regresiones focales finales PASS; `npm run quality` PASS (1.594 pruebas de
  aplicación, 3 omitidas previstas y 788/788 métricas); lint/typecheck PASS; build de producción
  PASS. La prueba de deadline de GHL dejó de depender de milisegundos reales y ahora usa reloj
  controlado, eliminando un falso fallo del CI sin cambiar código productivo.
- **Revisión React/Vercel:** sin waterfalls nuevos, librerías nuevas ni carga diferida perdida. La
  caché compartida solo vive mientras la petición está en curso: evita el duplicado inicial sin
  impedir que un cambio posterior de marca se vea al navegar.
- **Evidencia remota:** RPC real de `qa-e2e` confirmó HTTP 200, una fila y `branding = null`; esta
  combinación es ahora válida. CI final completo PASS: formato, lint, typecheck, dead-code,
  unitarias, métricas, secretos, build real, Smoke E2E Playwright (6m08s) y release gate. El workflow
  conserva además captura y consola del login cuando el setup falla.
- **Siguiente exacto:** ninguno para este bloque; continuar con el siguiente ítem funcional del
  backlog. Reabrir solo si aparece una regresión reproducible de login, recuperación o menú móvil.

# CERRADO, FUSIONADO Y DESPLEGADO · Recuperación de miniaturas caducadas de Instagram (12-oct-2026, Codex)

- **Rama:** `codex/instagram-thumbnail-recovery`, nacida de `origin/main` (`7948d7c2`).
- **Causa:** Meta/Instagram guarda miniaturas como URLs firmadas de CDN con caducidad. La interfaz
  solo probaba esa URL y, al expirar, degradaba directamente a `Miniatura no disponible` aunque el
  reel siguiera siendo público.
- **Solución:** `ExternalThumbnail` conserva la URL almacenada como primera opción y deriva del
  permalink una segunda portada fresca. La comprobación productiva detectó que Instagram bloquea
  algunos redirects `/media/` cuando salen directamente del navegador, así que un Route Handler
  mínimo resuelve el destino y devuelve un 307 al CDN oficial. No transmite los bytes de imagen.
  El fallback se aplica en Rendimiento, detalle, Radar, Competidores, Producción e Investigación.
- **Guardas:** hostname validado contra `instagram.com`, shortcode validado, máximo dos intentos,
  `no-referrer`, carga lazy y placeholder final honesto para reels privados, borrados o inaccesibles.
  No hay proxy de bytes, almacenamiento ni migración. El resolvedor tiene caché CDN de 24 horas,
  límite best-effort de 240 solicitudes/minuto e invocación solo cuando la URL guardada caduca.
- **TESTED local:** endpoint público comprobado con respuesta `200 image/jpeg`; Route Handler del
  build real devuelve `307` a `instagram.*.fbcdn.net`, caché esperada y `400` para un código con
  path inyectado; 29/29 regresiones sociales PASS; `npm run quality`, typecheck, lint, build y
  dead-code PASS.
- **Checkpoint:** PR #463 fusionado (`78ad1e92`) y deployment `dpl_4XFwcNTbR3N8gBKP7Nah2PJiNpp1`
  `Ready`; 10 miniaturas con URL vigente renderizaron píxeles reales, pero la prueba del fallback
  directo reveló el bloqueo del navegador y motivó este endurecimiento.
- **Cierre posterior:** PR #468 fusionado en `main` (`ea2303ee`); el resolvedor forma parte del
  deployment vigente. Reabrir únicamente con una URL pública reproducible que siga fallando.

# CERRADO, FUSIONADO, DESPLEGADO Y VERIFICADO · Workspace diario de Instagram (12-oct-2026, Codex)

- **Git/producción:** PR #461 fusionado en `main` (`b11a96cc`). Vercel `growth-ops-app` desplegado
  `Ready` como `dpl_FTyG5V4G5qYyUgpY6Znhd6CeuN7A`; alias `app.scalixsystems.com` confirmado sin
  error. Se usó únicamente el despliegue automático del merge, sin lanzar builds duplicados.
- **Resultado:** `Radar de contenido` es la única superficie diaria y ordena el trabajo en tres modos
  URL-backed: `Oportunidades → Competidores → Producción`. Competidores conserva alta, borrado,
  actualización, filtrado, selección múltiple, transcripción, creación de guiones, CTAs, testimonios
  y guardado como idea. La URL histórica `/instagram/competencia` redirige al modo correcto y los
  overrides de permisos antiguos se normalizan sin perder acceso.
- **Claridad de datos:** Oportunidades mantiene la investigación externa y Competidores declara Meta
  Business Discovery como fuente. La interfaz explicita que la API no ofrece visualizaciones de
  terceros; no mezcla cifras ni presenta ausencia como cero. Carga, vacío y error tienen estados
  separados con reintento visible.
- **Rendimiento/UX:** Competidores y Producción se cargan bajo demanda. `Actualizar todos` sincroniza
  perfiles de forma acotada y refresca la biblioteca una sola vez. Formularios, acciones y filtros son
  responsive, accesibles y conservan la jerarquía `Detectar → Vigilar → Producir`.
- **TESTED:** 50/50 regresiones focales PASS; `npm run quality`, typecheck, lint, build y dead-code
  PASS; CI completo, secretos, build con entorno real, Smoke E2E Playwright y release gate PASS.
  La ruta Radar queda en 8,54 kB / 124 kB First Load JS. Sin migraciones ni cambios de ingesta.
- **Smoke autenticado de producción:** redirect histórico correcto; Competidores carga la biblioteca
  real de `@paulattier`; Oportunidades carga 9 candidatos, 92% de cobertura y 3 perfiles automáticos;
  Producción carga filtros y empty state accionable. Verificado a 400 px sin overflow horizontal y
  sin errores ni warnings de consola.
- **Siguiente exacto:** uso diario y observación normal. No se necesita ninguna acción de Alex ni
  queda trabajo funcional abierto en esta consolidación.

# CERRADO, FUSIONADO, DESPLEGADO Y VERIFICADO · Radar diario + Reels del día (12-oct-2026, Codex)

- **Git/producción:** PR #459 fusionado en `main` (`9b4ef474`). Vercel `growth-ops-app` desplegado
  `Ready` como `dpl_Fk96UEird41eFcqbiui2mwSk4yCq`; alias `app.scalixsystems.com` confirmado. El
  deployment automático tardío y duplicado de ese mismo commit se canceló en cola antes de consumir
  otro build.
- **Resultado:** existe una sola entrada `Radar diario`. Dentro, `Oportunidades` conserva ranking,
  cobertura, outliers y frescura; `Plan de producción` conserva filtro de día/estado, edición y copia
  de guiones, transcripción, asignación de testimonios, aprobación/descarte, regeneración y creación
  de carruseles. `/instagram/reels` y `/content/reels` redirigen al modo de producción sin romper
  enlaces guardados.
- **Rendimiento y permisos:** cada modo carga solo su fuente; el workspace pesado de producción es
  un chunk dinámico y no penaliza la entrada al Radar. El listado largo difiere el render fuera de
  viewport. El rol editor conserva las funciones que tenía en Reels también dentro del Radar.
- **TESTED:** 62/62 regresiones focales PASS; suite completa 1.586 PASS / 3 SKIP / 0 FAIL; quality,
  typecheck, lint, build, secretos, Smoke E2E Playwright y release gate PASS. Sin migraciones ni
  cambios de datos, sincronización o cron.
- **Smoke autenticado de producción:** navegación sin la pestaña duplicada; Radar carga 10
  oportunidades con 92% de cobertura; el modo `Plan de producción` carga filtros y empty state
  honesto; la URL histórica `/instagram/reels` termina en `/instagram/radar?view=produccion`.
  Comprobado también a ancho móvil cercano a 400 px, sin desbordes. Logs de error del deployment:
  limpios durante la verificación.

# CERRADO, FUSIONADO, DESPLEGADO Y VERIFICADO · Radar WDC con tres perfiles autorizados (12-oct-2026, Codex)

- **Recuperación del webhook (rama `codex/apify-radar-reconcile`):** la primera ejecución conservó
  run y dataset pero siguió en `processing` más de 17 minutos, sin error ni filas normalizadas. Se
  añadió un fallback bounded al cron: consulta como máximo tres runs conocidos en Apify, distingue
  estados transitorios de terminales y reutiliza `processRunResults`, el mismo procesador
  idempotente del webhook. No crea Actors ni aumenta el coste. Un error de red deja el job
  reintentable en vez de inventar un fallo terminal.
- **Git/producción:** PR #457 fusionado en `main` (`0fd641e1`). Vercel `growth-ops-app`
  desplegado `Ready` como `dpl_7dxUp8ZaqeDAecQdS9PUdVD2mZ2A` y alias
  `app.scalixsystems.com` confirmado.
- **Validación del fallback:** suite canónica 1.585 PASS / 3 SKIP / 0 FAIL, typecheck PASS,
  lint PASS con avisos heredados y build de producción PASS. Test nuevo cubre todos los estados
  terminales/transitorios documentados por Apify; la regresión del cron exige la conciliación antes
  de intentar crear/reutilizar el job diario. CI completo de #457 en verde, incluido Smoke E2E.
- **Configuración tenant-local:** en `women-digital-closer` se guardaron `paulattier`,
  `paula.ortolaa` y `shelby.sapp` como perfiles públicos de referencia y se activó
  `APIFY_RADAR_AUTO_ENABLED`. La UI confirmó `Apify (investigación externa): guardado` y muestra
  `Radar automático · 3 perfiles`. No se tocaron otras subcuentas.
- **Primera ejecución controlada:** workflow manual
  `cron-social-radar.yml` run `38256302536`, SUCCESS. Respuesta agregada: 4 tenants comprobados,
  1 elegible, 1 Actor lanzado, 0 reutilizados, 0 ocupados y 0 fallos; los otros 3 tenants quedaron
  desactivados. La guarda diaria impide que un reintento facture un segundo Actor ese día.
- **Recuperación productiva sin coste duplicado:** el primer workflow posterior al despliegue
  (`38260385416`) falló durante la preparación con HTTP 500, antes de llamar al proveedor. El retry
  idempotente `38260575094` terminó SUCCESS con `checked=4`, `eligible=1`, `launched=0`, `reused=1`,
  `busy=0` y `failed=0`: reutilizó el job existente y no lanzó un segundo Actor.
- **Evidencia final de producción:** el único job `instagram/profile` de WDC quedó `completed` el
  `2026-10-12 14:07:36.845+00`, sin `error_message`, con `records_processed=36`. Supabase contiene
  para esta ejecución los 3 perfiles autorizados, 32 publicaciones y 32 snapshots de métricas.
  Queda cerrada la recuperación de la entrega tardía del webhook y verificada la idempotencia diaria.
- **Siguiente control automático:** el cron diario seguirá conciliando primero cualquier run conocido
  y después aplicará la guarda de coste. No ejecutar otra vez manualmente el workflow el 12-oct.
  En la siguiente ventana, comprobar `Radar diario` y `Data Health → social-radar` como observación,
  no como bloqueo de este despliegue.
- **Solo al final, si hace falta Alex:** tras 24–48 h de muestra, decidir si se mantienen estos tres
  perfiles, se sustituyen o se ajustan límites/coste. No se necesita ninguna acción ahora.

# CERRADO, FUSIONADO, DESPLEGADO Y VERIFICADO · Radar diario seguro y observable (12-oct-2026, Codex)

- **Git/producción:** PR #453 fusionado en `main` (`8f7a8b75`). Vercel
  `growth-ops-app` desplegado `Ready` como `dpl_DFuoZCtRBpMGEgcKjwNwmPdJFZDP` y verificado en
  `app.scalixsystems.com`.
- **Alcance:** automatización y salud del Radar externo de Instagram, configuración Apify,
  `SYNC_DEFS`, workflow delegado y pruebas. No toca la sync oficial de la cuenta propia, VSL, CRM,
  finanzas ni esquema de Supabase.
- **Coste por defecto:** cero. El workflow diario solo lanza Apify si la subcuenta activa
  expresamente `Radar diario automático` y declara perfiles de referencia. La autorización de
  gasto se lee exclusivamente de `integration_settings` tenant-local; una variable global nunca
  puede activar a todas las subcuentas.
- **Guardas:** Bearer `CRON_SECRET`, configuración explícita por tenant, exclusión de la cuenta
  propia, máximo global de 3 jobs por corrida, reparto justo por antigüedad, concurrencia bounded e
  idempotencia diaria para que un reintento no facture un segundo Actor. No se añade cron a
  `vercel.json`; GitHub Actions ejecuta la comprobación a las 03:50 UTC.
- **UX/Data Health:** el Radar declara si la automatización está activa, cuántos perfiles vigila y
  la hora real de la última observación. Apify incorpora la sync `social-radar` a su salud operativa;
  un hueco sigue sin convertirse en cero.
- **TESTED:** 37/37 focales PASS; `npm run quality` PASS (1.584 tests + 3 skipped y métricas);
  `npm run build` PASS; CI, secretos, build con entorno real, Smoke E2E y release gate PASS. Smoke
  autenticado de Radar e Integraciones PASS, sin errores ni warnings de consola. Sin migración y sin
  ejecutar ningún Actor de pago.
- **Estado operativo original de este cierre:** quedó desactivado y con coste cero hasta recibir
  autorización. La activación posterior y sus tres perfiles están documentados en el checkpoint
  inmediatamente superior; la cuenta propia continúa excluida.
- **Siguiente exacto del cierre original:** decidir perfiles, activar y validar cobertura/coste.
  Ese paso ya se ejecutó; continuar únicamente con la conciliación descrita arriba.

# DESPLEGADO Y VERIFICADO · Instagram Intelligence + fallback de miniaturas (12-oct-2026, Codex)

- **Git/producción:** PR #449, hotfix #450 y ajustes responsive posteriores fusionados. Producción
  `growth-ops-app` queda verificada en `app.scalixsystems.com`; CI, build, Smoke E2E y release gate PASS.
- **Causa comprobada en producción:** algunas URLs efímeras de miniaturas de Instagram caducan;
  el navegador mostraba una imagen rota de gran tamaño en Investigación aunque el resto de datos
  fuese válido.
- **Implementado:** componente compartido `ExternalThumbnail` con carga diferida, decodificación
  asíncrona, política sin referrer, detección de error y fallback accesible. Se usa en Investigación,
  Radar, Rendimiento, Reels del día y Competencia para que un recurso externo roto nunca deforme la UI.
- **Coste/rendimiento:** se mantiene `<img>` deliberadamente para no proxyficar, cachear ni facturar
  en Vercel URLs arbitrarias y caducables; no añade llamadas a APIs, tablas ni migraciones.
- **TESTED:** `git diff --check`, typecheck y lint PASS (solo avisos heredados); suite completa
  1.578 PASS, 0 FAIL y 3 SKIP. Smoke autenticado: fallback visible, cero imágenes rotas y datos
  conservados. La miniatura mantiene ancho completo y limita su altura en tablet sin alterar escritorio.

# LISTO PARA FUSIONAR · Instagram Intelligence — análisis por URL, radar y consolidación UX (12-oct-2026, Codex)

- **Rama única:** `codex/instagram-intelligence`, sobre `origin/main` (`e2959f11`).
- **Reclamación:** `app/[tenant]/instagram/**`, `app/api/[tenant]/evergreen/social/**`,
  `lib/social/**`, migraciones/tablas `social_*` estrictamente relacionadas y pruebas del módulo.
  No toca la sincronización oficial de la cuenta propia (`lib/instagram/sync.ts`), VSL, CRM,
  finanzas ni comisiones.
- **Objetivo:** conservar Meta oficial para contenido propio y Apify asíncrono para terceros;
  añadir análisis de un Reel por URL, transcript/hook/formato con calidad y fuente visibles,
  snapshots para métricas reales, radar de nicho y una UX coherente sin sistemas paralelos.
- **Guardas:** ningún número desconocido se convierte en cero; no se ejecuta FFmpeg/Whisper/yt-dlp
  dentro de Vercel; toda escritura queda acotada por `tenant_id`, con RLS y límites de coste.
- **Implementado:** job `reel` por URL pública y contrato exacto del Actor con transcript; adaptación
  normalizada sin tracking params; persistencia de transcript/análisis y snapshots de métricas;
  análisis IA cacheado; deduplicación de runs en ventanas de 10 minutos para evitar doble gasto;
  Radar 24 h que amplía a 48 h con muestra pequeña, umbral mínimo de 2.000 views, outlier relativo,
  velocidad, engagement y señal de alcance sospechoso; navegación y UI responsive con estados
  explícitos de carga, error, vacío, fuente, cobertura y dato no disponible.
- **Seguridad/coste:** rutas limitadas a admin/director/manager/marketing; server-side tenant scope;
  RLS de snapshots por tenant y escritura directa solo gestión; datos propios siguen en Meta oficial;
  Apify solo recibe URL/usuarios públicos; no se añadió cron ni procesamiento de vídeo en Vercel.
- **TESTED:** `npm run typecheck` PASS; `npm run lint` PASS con avisos heredados y dos avisos de
  `<img>` en las nuevas vistas (URLs externas arbitrarias, sin proxy de imágenes); `npm test` PASS
  (1.577 pass, 0 fail, 3 skip); `npm run build` PASS con acceso de red. Pruebas nuevas cubren URL,
  null≠0, engagement, velocidad, outlier, señal sospechosa, contrato Apify, transcript, RLS e índices.
- **PRODUCCIÓN — esquema aplicado y verificado:** con autorización explícita se aplicó
  `instagram_intelligence` en Supabase `growth-ops-app` (ledger `20261012080220`). Verificados las
  seis columnas, el tipo de job `reel`, tabla e índices, RLS activo y políticas SELECT/INSERT por
  tenant. Se aplicó además `instagram_intelligence_post_fk_index` (ledger `20261012080256`) y se
  verificó el índice dedicado que cubre el borrado en cascada por `post_id`; los avisos restantes del
  advisor son deuda previa global y no fueron creados por este módulo. El espejo de tipos de la BD
  se actualizó contra el esquema vivo (incluye snapshots y las seis columnas nuevas). Siguiente
  exacto: relanzar CI del PR #449, fusionar solo en verde, esperar el deploy de `growth-ops-app` y
  hacer smoke autenticado. El smoke no debe lanzar un Actor de pago sin una URL pública autorizada.
- **Crédito:** adaptación MIT documentada en `docs/THIRD_PARTY_NOTICES.md`.

# VALIDADO EN RAMA · Navegación completa de superadministrador (11-oct-2026, Codex)

- **Rama:** `codex/superadmin-full-navigation`, desde `origin/main` posterior al PR #447.
- **Reclamación:** filtro canónico de navegación, Sidebar, búsqueda global, layout y regresiones
  relacionadas. No toca autorización RLS, datos, sincronizaciones ni módulos de negocio.
- **Objetivo:** que un superadministrador vea y encuentre todas las pantallas —incluido Funnels—
  aunque su perfil de usuario tenga un rol u overrides más restrictivos. La autorización de ruta ya
  lo permitía; se alinea la navegación con ese permiso real.
- **Implementado:** el filtro canónico recibe el estado de superadministrador y, cuando está activo,
  expone el árbol completo. El layout propaga esa identidad tanto al Sidebar como a la búsqueda
  global; usuarios normales siguen sujetos a rol y overrides.
- **TESTED:** regresiones focales 3/3 PASS; `npm run quality` PASS (1.570 tests + 3 skipped y
  métricas 788/788); `npm run build` PASS con acceso de red. Solo warnings preexistentes.

# VALIDADO EN RAMA · Calendario con semáforo y procedencia visible (11-oct-2026, Codex)

- **Rama:** `codex/calendar-lead-origin`, desde `origin/main` posterior al PR #446.
- **Reclamación:** `crm/agendas`, `AppointmentDetail`, resolución visual de procedencia y sus tests.
  No toca sincronizaciones, esquema, finanzas, VSL ni otros conectores.
- **Objetivo:** dejar un solo punto de lead score con semáforo verde/amarillo/rojo, añadir leyenda
  compacta y mostrar `SET`/`COLAB`/`WEB` tanto en el calendario como al abrir la agenda.
- **Implementado:** eliminado el color redundante del closer; el punto único usa alto=verde,
  medio=amarillo, bajo=rojo y sin datos=gris. Cada tarjeta muestra su procedencia textual y el
  detalle conserva además el nombre real del setter/colaborador o el canal web disponible.
  La atribución de colaborador usa `contact_attributions.collaborator_id`; si esa fuente falla,
  muestra «origen no disponible» en vez de inventar WEB.
- **TESTED:** `npm run quality` PASS (incluye 4 regresiones nuevas y toda la suite); `npm run build`
  PASS con acceso de red. Revisión local de navegador bloqueada por la sesión/CSP de localhost
  (pantalla sin hidratar); no se presenta como verificación visual.

# CERRADO, FUSIONADO Y VERIFICADO · Guardas de sincronización y presupuesto Vercel (11-oct-2026, Codex)

- **Rama:** `codex/sync-vercel-guardrails`, desde `origin/main` posterior al PR #444.
- **Reclamación:** presupuesto global del cron Calendly/GHL, regresiones de coste y documentación
  operativa asociada. No toca esquema, finanzas, VSL ni otros conectores.
- **Objetivo:** impedir que la suma de subcuentas/proveedores supere la ventana de la Function y
  fijar automáticamente paginación, idempotencia y margen de corte para evitar agendas omitidas.
- **Causa corregida:** el cron tenía deadlines locales de 20 s (Calendly) + 18 s (GHL) que se
  reiniciaban por subcuenta; con dos tenants podía prometer 76 s dentro de `maxDuration=60`.
- **Implementado:** presupuesto global de 48 s desde la entrada de la petición, 4 s de reserva interna
  y reparto justo del tiempo restante entre todos los proveedores configurados. Si no queda margen,
  el trabajo se declara omitido para la próxima corrida; nunca se oculta como cero ni se inicia una
  llamada que ya no cabe. Los upserts/cursors existentes mantienen la reanudación idempotente.
- **Coste inspeccionado:** Vercel lista un único proyecto `growth-ops-app`; `vercel.json` mantiene
  `fluid`, 60 s globales, solo dos crons Vercel diarios, Dependabot sin deploy e ignore de builds
  documentales. El conector permitió inventariar el proyecto pero devolvió 403 al pedir despliegues,
  por lo que el consumo mensual exacto queda `NOT AVAILABLE`, no asumido.
- **TESTED:** focales 21/21 PASS; `npm run quality` PASS (1565 tests + 3 skipped; métricas 788/788);
  `npm run build` PASS con acceso de red. Solo aparecen warnings preexistentes de lint/build.
- **Producción:** PR #445 fusionada (`fc99fdb7`); deployment
  `dpl_DPTHNBucKipQ4pFgtuxCQaGyjoXw` READY y `app.scalixsystems.com` asignado. El workflow real
  `cron-calendly-ghl` (`38158219659`) terminó correctamente en 40 s, por debajo del corte de 60 s.

# LISTO PARA FUSIONAR · Agendas completas Calendly + GHL (11-oct-2026, Codex)

- **Rama:** `codex/agendas-completas`, desde `origin/main` (`8d99433a`).
- **Reclamación:** lectura de `crm/agendas`, sincronización Calendly/GHL y regresiones estrictamente
  relacionadas. No toca MCP, finanzas, VSL ni datos de otros módulos.
- **Objetivo:** demostrar por qué reuniones existentes en Calendly/GHL no aparecen en CRM, corregir
  la causa raíz sin duplicar ni inventar citas y verificar proveedor → Supabase → pantalla por tenant.
- **Hallazgo probado:** para la semana auditada, Calendly devolvía `73` eventos de la organización y
  Supabase solo tenía `25` de Calendly. La sync pedía `user=<propietario del token>` y omitía a los
  demás hosts; además el cron recorría la ventana ascendente y el deadline repetía la cabeza antigua.
- **Corrección:** Calendly usa `current_organization`, el cron incremental prioriza los eventos
  recientes y el histórico conserva orden ascendente/cursor. La agenda pagina en lotes de 500 con
  orden determinista, conservando tenant, rol y scope de colaborador, para no perder filas al superar
  el máximo por respuesta de Supabase. GHL sigue recorriendo todos los calendarios de la ubicación;
  la corrida observada acabó completa (`cortado=false`).
- **Verificación:** `npm test` (`1564 pass`, `3 skipped`), `npm run test:metrics` (`788 pass`),
  `npm run typecheck` y `npm run build` en verde. El build solo conserva warnings preexistentes.
- **Operación posterior al despliegue:** ejecutar el histórico de Calendly hasta agotar su cursor y el
  histórico de GHL; después conciliar por semana/proveedor y verificar el calendario en producción.

# CERRADO EN RAMA · Advisors de Supabase cerrados en producción (10-oct-2026, Buffy)

- **Migración `advisor_cleanup` (`20261010100000`) aplicada en producción vía MCP Supabase
  (VERIFICADO):** (1) `reservation_refund_requests` pasa de RLS sin policies a una policy SELECT
  por subcuenta con los helpers canónicos (`auth_tenant_ids`/`is_super_admin`) y GRANT SELECT a
  `authenticated` — sin grants de escritura, la ruta de reembolsos sigue escribiendo solo por
  `service_role` acotada por `requireTenant`; (2) `career.raw_immutability_guard` recreada con
  `SET search_path = ''` (semántica del trigger idéntica: siga bloqueando UPDATE/DELETE sobre
  `career.raw_items`). Registrada en `schema_migrations` con la versión del fichero (el tool la
  graba con versión autogenerada; corregido con UPDATE, mismo procedimiento que la migración MCP).
- **Advisor security re-ejecutado:** los 2 hallazgos objetivo desaparecieron y no se creó ninguno
  nuevo. Quedan preexistentes, fuera del alcance de esta Labor: tabs de `backup_20260914` sin
  policies (informativo, son backups), extensiones `vector`/`pg_trgm` en `public`, el definer
  público de branding (intencional) y el aviso de leak-password protection (config de Auth).
- **PR abierta con el fichero de migración + test de regresión (`tests/advisor-cleanup-migration.test.mjs`):**
  pendiente de CI/merge; el SQL en producción ya está aplicado.

# CERRADO, FUSIONADO, APLICADO Y DESPLEGADO · Barrido del backlog + Servidor MCP (10-oct-2026, Buffy)

- **PR #440 FUSIONADA (`652b6cdc`):** foco al cerrar «Nueva agenda» y whitespace inválido en
  `FinanceEvolution`. Despliegue production READY (`dpl_BhrcrFwe5UVETuc5YQF7J1C4X2sb`), sustituido
  por el del MCP al minuto. Rama borrada.
- **PR #421 FUSIONADA (`6005767c`):** servidor MCP Streamable HTTP con OAuth 2.1, PKCE S256,
  códigos/refresh de un solo uso con rotación y secretos solo como hash; SQL read-only por
  `mcp_reader` bajo el RLS existente; pantalla Configuración → Conexiones IA (MCP) con revocación
  por sesión y por cliente. Rebase final sobre main (tras #440), CI VERDE del SHA `4bc256e3`
  (6/6 jobs) y squash merge. Rama borrada.
- **MIGRACIÓN `mcp_server_oauth_and_reader` aplicada en producción vía MCP Supabase (VERIFICADO):**
  3 tablas OAuth con RLS por owner, rol `mcp_reader` (NOLOGIN) con 26 GRANT SELECT y 0 escrituras,
  11 GRANT EXECUTE sobre helpers de Auth usados por policies. Registrada en `schema_migrations`
  con la versión del fichero `20261009160000` (el tool MCP la grabó primero como
  `20261010090656`; se corrigió con UPDATE para alinear el historial). Advisor security tras la
  migración: 0 hallazgos NUEVOS imputables; preexisten tablas de backup sin policies,
  `reservation_refund_requests` sin policies (real, pendiente) y warnings ya conocidos.
- **Despliegue VERIFICADO: production READY `dpl_7Zg711rrmDu5ea4YxZaiU41mdUPu`** construido desde
  `6005767c` con alias `app.scalixsystems.com`. Smoke anónimo: `/.well-known/oauth-protected-resource`
  200 y `/api/mcp` devolviendo 503 controlado «Servidor MCP sin MCP_JWT_SECRET configurado» —
  cero filtrado de datos sin secretos, comportamiento por diseño.
- **BLOQUEO EXTERNO ÚNICO:** crear `MCP_JWT_SECRET` (≥32 chars) en Vercel (Production + Preview)
  desde el dashboard — no debe pasar por el chat/repositorio (`docs/SECURITY_PRIVACY.md`). Es la
  única pieza que falta para conectar ChatGPT/Claude (Fase 8 de la SPEC).

# REVISIÓN DE TODO Y MEJORA — barrido del backlog de auditoría (10-oct-2026, Buffy)

- **Rama única:** `codex/backlog-hygiene-fixes`, desde `origin/main` (post PR #435), mientras
  PR #421 (MCP) queda congelada esperando el merge humano — sigue CLEAN.
- **Alcance (revisión enfocada, no auditoría completa):** cerrar los ítems del backlog PENDIENTES
  accionables por código y verificar que los marcados P1 siguen abiertos de verdad antes de tocar.
- **Verificado, NO bug actual (PENDIENTES desactualizado):** el P1 «Comisiones futuras API 500 por
  payment_plans.sale_id» ya está RESUELTO (PR #379, 6-oct): la ruta lee `sales.payment_plan_id` y
  consulta `payment_plans` por `id` acotado por tenant_id — el join roto ya no existe.
- **Parcheado (commit `39b0b8c7`, PR #440 — https://github.com/torrealex97-star/growth-ops-app/pull/440):**
  1. **Foco al cerrar «Nueva agenda»** (P2 S1 §6.8): el Dialog se controla por estado sin
     `DialogTrigger`; al cerrar (Escape o guardado) el foco quedaba en BODY. El botón trigger
     guarda ahora una `ref` y `onOpenChange` restaura el foco tras el unmount — teclado y ratón.
  2. **Aviso de hidratación en FinanceEvolution:** eliminado el nodo de whitespace `{' '}` bajo
     `<thead>` (contenido inválido de tabla reportado en S1 §6.8).
- **Local NO ejecutable:** Node en `codex/backlog-hygiene-fixes` hereda el EPERM `uv_cwd` del
  host; el gate de validación es el CI de PR #440.
- **No tocado por decisión previa del usuario:** aislamiento de `resource_links` y aislamiento del
  QA manual respecto de CI — siguen en el backlog como decisiones de diseño/operación.

# CERRADO, FUSIONADO Y DESPLEGADO · Fase 3 — CRM y calendario operativo (PR #434, 9-oct-2026, Codex)

- **Rama:** `codex/phase3-crm-calendar`, desde `origin/main` posterior al cierre de la fase 2.
- **Reclamación:** `crm/seguimiento`, `crm/agendas`, lead scoring y revisión guiada de los 9 vínculos
  venta↔agenda ambiguos. No toca MCP, VSL ni importes de ventas, cobros o comisiones.
- **Objetivo:** verificar y cerrar persistencia real del Kanban, semana actual y responsive del
  calendario, lectura visual de estado/score y un flujo conservador de revisión humana para vínculos
  históricos. Toda lectura/escritura queda acotada por `tenant_id`; no se infieren vínculos sin evidencia.
- **Hallazgo de datos:** WDC tiene 685 agendas; las 685 conservan `raw_payload`, ninguna conserva aún
  `qualification`, 49 tienen score IA posterior a llamada y 0 tenían etapa manual. El score de formulario
  existía pero no leía el histórico ni se mostraba en el tablero.
- **Implementado:** score explicable único (compromiso/capacidad/inversión) con fallback al payload real,
  visible en Kanban, tabla y calendario; móvil abre hoy en modo día, escritorio en la semana actual y la
  semana reduce su ancho mínimo. El Kanban conserva drag & drop + selector accesible, ahora con
  compare-and-set contra concurrencia, rollback, tenant scope y auditoría.
- **Revisión humana:** la edición de venta permite enlazar/desenlazar únicamente agendas del mismo
  contacto; el servidor vuelve a comprobar tenant+contacto y audita el vínculo. No cambia importes.
- **TESTED:** 13/13 focales PASS; typecheck PASS; quality completa PASS (suite y métricas); build de
  producción PASS. CI completa, Secret Scan, Build, Smoke E2E, Release Gate y preview Vercel PASS.
- **Producción:** PR #434 fusionada en `main` (`1b6b7996`); despliegue
  `dpl_5KvkxBGvXXTnL8RgT32VFFPN5EtZ` READY y `app.scalixsystems.com` apunta a esa versión.
- **Siguiente fase (requiere permiso tras despliegue):** fase 4, contenido/contratos/marketing, empezando
  por el recorrido real de importación de contratos y un smoke VSL/Contenido sin rehacer sistemas ya cerrados.

# CERRADO, FUSIONADO Y APLICADO · Fase 2 — recorrido lead → agenda → venta → cobro → comisión (PR #431 + #432, 9-oct-2026, Codex)

- **Rama:** `codex/phase2-lead-to-commission`, desde `origin/main` posterior al PR #430.
- **Reclamación:** auditoría e integración del recorrido canónico en WDC: contactos, agendas,
  ventas, cobros y comisiones; rutas y pruebas estrictamente relacionadas. No toca MCP, VSL ni
  migraciones de fundamentos reclamadas por otros agentes.
- **Objetivo:** verificar un recorrido real extremo a extremo, detectar roturas entre etapas y
  corregir únicamente las causas demostradas. Toda consulta/escritura debe quedar acotada por
  `tenant_id`; no se crearán ventas, cobros ni comisiones ficticias en producción.
- **Hallazgo real:** 47 ventas activas, pero solo 1 conservaba `appointment_id`. No había cruces de
  tenant en contactos, agendas, ventas, cobros ni comisiones. El único cobro elegible sin comisión
  pertenece a un closer con `pays_commissions=false`: exclusión correcta, no comisión perdida.
- **Implementado:** selector canónico y conservador de agenda (único show previo o única candidata),
  usado por ambos importadores Stripe; el alta manual limpia la selección anterior y bloquea el
  envío mientras resuelve la cita, evitando ventas sin vínculo por carrera asíncrona.
- **Producción:** migración idempotente aplicada. Enlazó 37 ventas históricas inequívocas; resultado
  final WDC: 38/47 ventas activas enlazadas, 9 casos ambiguos/sin evidencia pendientes de decisión
  humana y 0 vínculos inválidos. No se inventó ni modificó ningún importe, cobro o comisión.
- **Verificación:** 4/4 pruebas nuevas del selector; typecheck PASS; suite 1.543 PASS y 3 skipped;
  build local PASS; CI, secretos, build, Smoke E2E, release gate y previews de Vercel PASS.
- **Siguiente fase recomendada (requiere permiso):** fase 3, CRM/calendario: drag & drop persistente,
  lead scoring, responsive/colores y revisión guiada de los 9 vínculos históricos ambiguos.

# CERRADO Y DESPLEGADO · Histórico GHL reanudable sin timeout (PR #429, 9-oct-2026, Codex)

- **Rama:** `codex/ghl-history-batches`, desde `origin/main` tras PR #428.
- **Reclamación:** `lib/integrations/citas-sync.ts`, la ruta `history-sync`, el bucle de histórico
  de Integraciones y sus regresiones focales. No modifica esquema, RLS, fórmulas ni datos financieros.
- **Causa reproducida en producción:** el histórico GHL recorría contactos y eventos
  en una sola invocación; Vercel devolvió 504 por el límite de 60 s el 9-oct. Calendly sí avanza
  correctamente en lotes de 20.
- **Implementado:** GHL procesa calendarios y eventos en lotes de hasta 40 s, devuelve un cursor
  opaco `{calendarIndex,eventIndex}`, persiste el cursor 30 minutos en el navegador y reanuda sin
  duplicar por `external_id`. La reparación global de closers solo corre en el primer lote para no
  consumir el presupuesto de los siguientes. Cada lote queda registrado como `ghl-historico`.
- **TESTED:** focales de GHL/citas 13/13 PASS; typecheck PASS; quality completa PASS (suite y métricas
  788/788); build, smoke E2E y release gate PASS. Producción procesó el histórico completo en tres
  lotes `ok` (40 + 43 + 18 citas, 41 s + 41 s + 19 s), sin 504 y terminando sin cursor pendiente.
  La regresión visual descubierta en el smoke también queda cubierta: el aviso final suma las citas
  importadas/actualizadas de GHL en vez de mostrar falsamente cero.

# CERRADO EN RAMA · Enriquecimiento de atribución GHL por contacto (9-oct-2026, Codex)

- **Rama:** `codex/ghl-attribution-enrichment`, desde `main` posterior al PR #425.
- **Causa raíz:** los eventos de calendario GHL no incluyen normalmente first/last attribution,
  aunque esos datos pueden seguir disponibles en `GET /contacts/:contactId`. El webhook y el pull
  solo analizaban el evento, por lo que una cita nueva podía entrar sin UTMs.
- **Implementado:** cuando el evento no contiene evidencia, webhook y pull consultan una sola vez la
  ficha completa del contacto. La pasada hace caché por `ghl_contact_id`, usa timeout de 10 s y
  degrada sin bloquear la agenda. Solo se mezclan campos de atribución: nunca fechas, estados ni IDs.
- **Persistencia:** first/second/last declarados por GHL alimentan `contact_attributions`; la agenda
  conserva snapshots auditables y columnas UTM planas. No se inventa señal si la ficha tampoco la
  tiene y first-touch existente nunca se sobrescribe.
- **TESTED:** quality completa PASS (1.538 pruebas, 3 omitidas; métricas 788/788), typecheck PASS,
  build de producción PASS. Pendiente CI, merge, despliegue y una entrega real de GHL para evidencia
  externa; la API oficial exige `contacts.readonly` y token de subcuenta.

# EN CURSO · Servidor MCP propio — PR #421 (9-oct-2026, Codex)

- **PANTALLA «Conexiones IA (MCP)» nueva (10-oct-2026, commits `f25c04f7`+`0195a2d3` en la PR — quality gate VERDE en CI, run `38034816882`):
  Configuración → Conexiones IA (MCP) (`/settings/mcp`, tarjeta `manageOnly: false`) lista los
  clientes OAuth autorizados por el usuario y sus sesiones con estado calculado en servidor
  (activa/revocada/caducada, según el token y su refresh). Revocación: sesión individual o cliente
  completo (revoca sus tokens y borra el cliente). Backend: `app/api/mcp/management/route.ts`
  (GET + POST con sesión obligatoria, 401 sin usuario) y funciones de `lib/mcp/store.ts`
  (`listarClientesDeUsuario`, `listarSesionesDeUsuario`, `revocarSesion`, `revocarCliente`) —
  toda escritura filtrada por owner_user_id/client_ids propios; revocar el token invalida el
  acceso al momento (validarAccessToken ya comprueba revoked_at en BD). Componente:
  `components/settings/McpConexionesPanel.tsx`. Test de regresión añadido a
  `tests/mcp-server.test.mjs` (12º test de regresión del servidor MCP).
- **DRY-RUN de la migración `20261009160000` ejecutado contra producción vía MCP Supabase
  (transacción `BEGIN…ROLLBACK`, VERIFICADO):** DDL completo sin errores con ROLLBACK limpio
  (0 tablas residuales). Pruebas de comportamiento todas correctas: OWNER ve solo sus clientes OAuth
  (1 de 2), OTHER_TENANT ve 0, ANON ve 0; `mcp_reader` con JWT del owner lee 805 contacts / 47 sales
  / 682 citas SOLO del tenant suyo (74c7fab3), con JWT de otro usuario SIN tenant ve 0 filas —
  aislamiento por tenant verificado.
- **2 hallazgos corregidos en la migración durante el dry-run (TESTED en transacción):** (1) sin
  `GRANT EXECUTE` sobre los helpers de Auth, las políticas RLS de negocio devolvían «permission
  denied for function» al resolver; añade 11 GRANT EXECUTE explícitos (`auth_tenant_ids`,
  `is_super_admin`, `is_admin_or_director`, `auth_can_manage_user`, `auth_can_view_user`,
  `get_my_role`, `is_my_collaborator_row`, `is_my_collaborator_sale`, `is_team_scope_allowed`,
  `is_tenant_admin`, `rol_recortado_en` — firmas verificadas contra `pg_proc`). Detalle: los 2
  primeros no bastaban; el resto de helpers solo aparece al resolver una query real
  con `SET LOCAL role = mcp_reader`.
  **Commit `060ec9ea` en la rama y CI VERDE (el dry-run fue contra producción vía MCP Supabase; la
  aplicación definitiva pendiente tras fusionar).**
- **PR abierta:** https://github.com/torrealex97-star/growth-ops-app/pull/421 (`codex/mcp-server`),
  rebasada de nuevo sobre `origin/main` el 10-oct (10 commits nuevos de fases 2/3; conflicto del
  tablero resuelto conservando ambos bloques) y pusheada con force-with-lease anclado al SHA remoto
  conocido (el remoto solo tenía el mismo contenido MCP rebasado; nada ajeno se sobreescribió).
  **CI VERDE en el SHA final `c1044923` (run `38034816882`):** format, lint, typecheck, dead-code,
  unitarias (11 regresiones MCP), build, smoke E2E, gitleaks y Release gate PASS; PR MERGEABLE/CLEAN,
  pendiente solo de revisión/merge humano. (El run del SHA `eab7584` anterior quedó CANCELADO por
  `cancel-in-progress`; no era un fallo.) Rebases previos (conflictos del tablero resueltos
  conservando ambos bloques) y un push vacío para refrescar el rollup de `cancel-in-progress`.
  Correcciones durante CI: formato Prettier, tipo `McpTokenRow` ampliado y tipado del callback de
  `sql.begin` — sin cambios de lógica.
- **Alcance cubierto de la SPEC-02 MCP:** servidor único Streamable HTTP (no por tenant) con OAuth
  2.1 por usuario — identidad verificada → memberships → RLS, sin service-role expuesto al modelo,
  read-only real y aislamiento entre subcuentas por las policies existentes. Fase 0 audita el repo;
  PR-1 y PR-2 de la SPEC quedan cubiertas por esta rama. El catálogo curado de herramientas de
  negocio (Fase 3), la UI «Conectar con IA externa» en Integraciones (Fase 5), las pruebas reales
  con Claude/ChatGPT (Fase 8) y la paridad de KPIs con el dashboard (Fase 9) quedan como PR-3,
  PR-6, PR-7 y PR-9 siguientes — la spec pide además que el MVP no exponga SQL arbitrario, por lo
  que `query_db` debe restringirse a las tools curadas antes de comercializar.
- **Siguiente exacto:** TRAS FUSIONAR — (1) aplicar la migración con dry-run previo y registrarla;
  (2) crear `MCP_JWT_SECRET` en Vercel (≥32 chars); (3) conectar el connector en ChatGPT/Claude
  (Fase 8 de la SPEC) y documentar limitaciones de plan/aprobación; (4) PR-3 con el catálogo curado
  reutilizando `lib/metrics` del repo. Docs en `docs/mcp-server.md`.

# CERRADO EN RAMA · Histórico Calendly reanudable y atribución auditada (9-oct-2026, Codex)

- **Rama única:** `codex/calendly-history-attribution`, desde `main` posterior al PR #424. Alcance:
  únicamente la carga histórica de Calendly, su cursor, trazabilidad y regresiones. No modifica
  fórmulas, RLS, esquema ni datos financieros.
- **Causa raíz reproducida:** el botón intentaba recorrer cientos de eventos, invitees y escrituras
  secuenciales en una única función de 60 s. Al morir no registraba la ejecución y la UI obligaba a
  recargar/repetir desde el principio.
- **Implementado:** una página de 20 eventos por invocación, cursor opaco del proveedor y continuación
  automática; el cursor se conserva 30 minutos en el navegador para reanudar tras recarga o caída de
  red. Cada lote usa `recordSyncRun`; todos los upserts existentes siguen siendo idempotentes.
- **Evidencia de producción antes del arreglo:** 644 agendas WDC, 543 de Calendly; 72 agendas/50
  contactos distintos conservan UTMs recuperables. `contact_attributions`: 203 filas primarias,
  50 con first UTM y 20 con last UTM. La diferencia no es una pérdida del backfill: varios bookings
  pertenecen al mismo contacto y los toques históricos anteriores no pisan un last-touch posterior.
  Los 571/572 huecos sin señal no pueden reconstruirse si Calendly nunca recibió UTMs.
- **TESTED:** focales de citas/histórico 18/18 PASS; typecheck PASS; suite completa 1.532 PASS,
  3 omitidas y 0 fallos; build de producción PASS. Pendiente CI, merge, despliegue y smoke autenticado
  del recorrido completo del botón.

# CERRADO Y DESPLEGADO · Auditoría de estabilidad VSL (PR #424, 9-oct-2026, Codex)# CERRADO Y DESPLEGADO · Auditoría de estabilidad VSL (PR #424, 9-oct-2026, Codex)

- **Rama:** `codex/vsl-production-audit`, creada desde `main` después del PR #423.
- **Producción auditada:** escritorio y viewport móvil 390×844; consola sin errores, rutas de vídeos,
  resumen y métricas respondiendo 200. First Meaningful Paint observado ~1,24 s.
- **Bugs corregidos:** una caída de red al cargar la biblioteca ya no deja skeleton infinito;
  el skeleton móvil ya no ocupa 430 px; cambiar de VSL reinicia correctamente el estado del
  reproductor; desactivar autoplay en el editor vuelve al poster sin guardar; el motion poster se
  reinicia al cambiar fuente/configuración. El editor explica que autoplay oculta la portada.
- **Rendimiento/accesibilidad:** imágenes del poster se decodifican de forma asíncrona; se conserva
  poster-first, ahorro de datos, reduced motion y cero fragmentos HLS antes del play público.
- **TESTED:** typecheck PASS; lint focal PASS (solo avisos históricos de `<img>` deliberado para
  Bunny); VSL focal 12/12 PASS; suite completa 1.531 PASS, 3 omitidas y 0 fallos; build PASS.
- **Producción:** PR #424 fusionada en `main` (`4ae67e4e`); despliegue READY y
  `app.scalixsystems.com` apunta a esa versión.

# CERRADO EN RAMA · VSL motion poster y play optimizado (9-oct-2026, Codex)

- **Rama única:** `codex/vsl-dynamic-thumbnail`. Reutiliza Bunny; no cambia proveedor, esquema,
  tracking ni fórmulas.
- **Implementado:** las VSL nuevas usan poster-first con miniatura dinámica Bunny (`preview.webp`),
  texto opcional, duración y play central. La imagen fija pinta primero; el motion poster se solicita
  solo al entrar en viewport, tras un pequeño diferido, y se omite con ahorro de datos o
  `prefers-reduced-motion`. Fuentes no Bunny degradan a imagen fija sin error.
- **Rendimiento:** sin autoplay el elemento usa `preload=none`; HLS carga manifiesto pero no inicia
  fragmentos (`autoStartLoad=false`) hasta el clic. Al pulsar play comienza ABR desde el nivel más
  ligero. Los vídeos existentes conservan su configuración; el nuevo default poster-first solo
  afecta altas nuevas.
- **UX:** el editor agrupa Miniatura dinámica, texto y duración bajo `Portada y play`; la vista
  previa sigue usando el reproductor real sin contaminar métricas. Play tiene foco, hit area y estado
  activo; se conserva fallback estático para compatibilidad.
- **TESTED:** typecheck PASS; VSL focal 60/60 PASS; suite completa 1.529 PASS, 3 omitidas y 0 fallos;
  build de producción PASS y checks estáticos del PR PASS. El despliegue Preview está READY, pero
  no permite smoke con datos porque ese entorno no recibe `POSTGRES_URL`; el embed devuelve el error
  controlado correspondiente. Pendiente smoke visual definitivo sobre producción tras fusionar.

# CERRADO Y DESPLEGADO · Atribución verificable en agendas (PR #420, 9-oct-2026, Codex)

- **Rama única:** `codex/attribution-booking-tracking`, aislada porque el checkout principal está
  ocupado por `codex/mcp-server`. Alcance: inventario y cobertura real de agendas; normalización de
  first/last touch declarados por GHL, UTMs y click IDs; preservación cronológica sin inventar second
  touch; vínculo de evidencia con la agenda y regresiones. No toca MCP, VSL UI, ventas ni finanzas.
- **Evidencia inicial de producción:** WDC tiene 644 agendas; 72/543 Calendly y 0/101 GHL conservan
  alguna UTM. Calendly persiste todas las UTMs no vacías que recibe. Un webhook GHL sí contiene
  `attributionSource`/`lastAttributionSource` con UTMs, gclid/gbraid/wbraid, sesión GA, anuncio,
  landing y referrer, pero el parser actual no entra en esos objetos. El pixel tiene 36 sesiones y
  36 touchpoints, ninguno enlazado todavía a contacto. No se promete second touch si no hay una
  segunda interacción cronológica observada.
- **Implementado:** Calendly conserva el toque de reserva; GHL normaliza sus bloques reales de
  first/second/last. Las agendas guardan snapshots explicables de primer, segundo, último y booking
  touch, con estado de cobertura. Se incluyen UTMs ampliadas, IDs de clic de Google/Meta/TikTok/
  Microsoft, IDs GA, anuncio/adset/adgroup, landing y referrer; no se duplican IP ni user-agent en
  esos snapshots. El tracker first-party también captura `utm_id`, `utm_source_platform`, `gbraid`,
  `wbraid` y `msclkid`. Un fallo de persistencia devuelve 500 para que el proveedor reintente.
- **Integridad:** `last-touch` nunca se etiqueta como `second-touch`; una agenda sin señal permanece
  `none`, no “Direct”. La migración hace backfill únicamente desde evidencia cruda existente y
  conserva el aislamiento/RLS de `appointments`.
- **TESTED en clon aislado:** atribución focal 39/39 PASS; typecheck PASS; suite completa 1.524 PASS,
  3 omitidas y 0 fallos; build de producción PASS (solo avisos heredados). `git diff --check` PASS.
- **Producción:** PR #420 fusionada en `main` (`776b9449`). La migración
  `20261009170000_appointment_attribution_evidence` está aplicada en `growth-ops-app` y su registro
  fue reconciliado con la versión exacta del archivo para evitar drift. Esquema verificado: cinco
  columnas nuevas y constraint de cobertura activos.
- **Backfill verificado:** 644 agendas WDC; 73 con evidencia útil (`partial`), 571 sin señal
  recuperable (`none`), 0 falsos `complete`; 1 agenda con first/last GHL y 0 second-touch explícitos.
  Los 543 payloads Calendly conservan su objeto de tracking, pero solo 72 contienen UTMs no vacías.
  Cero snapshots contienen IP o user-agent.
- **Pendiente de evidencia futura:** ejecutar un booking real por fuente y verificar agenda →
  contacto → `contact_attributions`. El histórico sin UTMs no es reconstruible; el pixel actual
  tiene 36 sesiones/touchpoints y cero vínculos deterministas a contacto, por lo que identity
  stitching first-party sigue siendo un bloque separado.

# EN CURSO · VSL Precision Tracking + heatmaps (9-oct-2026, Codex)

- **Rama única:** `codex/vsl-precision-tracking`. Alcance: dual-write del reproductor VSL,
  intervalos realmente reproducidos, eventos idempotentes, identidad CRM exacta, métricas precisas,
  heatmaps recientes y acceso mínimo a las seis tablas nuevas. No cambia Bunny ni crea un segundo
  reproductor.
- **Producción:** la migración fusionada `20261009010000_vsl_tracking_foundation` fue aplicada al
  proyecto `growth-ops-app`; seis tablas presentes, RLS activo, 16 FKs y 0 filas iniciales. El MCP
  registró primero una versión generada y se reconcilió de forma atómica con la versión exacta del
  archivo (`20261009010000`) para evitar una reaplicación futura.
- **Implementado en rama:** cada carga conserva `vsl_sessions` como compatibilidad y crea un playback
  separado; eventos y lotes son idempotentes; pausas, reanudaciones, seeks y visibilidad se distinguen;
  los saltos no rellenan segundos no vistos. La pantalla prefiere intervalos precisos cuando existen y
  declara claramente el fallback histórico legacy. Audiencia incorpora heatmaps recientes sin IP ni
  geolocalización precisa. La identidad solo se enlaza por email exacto dentro del mismo tenant.
- **Hardening pendiente de fusionar/aplicar:** `20261009110000_vsl_tracking_access` revoca todo a
  `anon`, deja a `authenticated` únicamente SELECT con RLS por tenant y conserva escrituras solo en
  servidor. No aplicarla antes de fusionar esta rama.
- **TESTED en clon aislado:** typecheck PASS; focales VSL 43/43 PASS; suite completa PASS;
  métricas 788/788 PASS; build de producción PASS (solo avisos heredados). Pendiente CI/Preview,
  migración de acceso en producción y smoke real de eventos. Antes de escala alta, PR-2 debe añadir
  rollups diarios: la curva precisa aún agrega intervalos en lectura y no debe convertirse en la
  estrategia definitiva para millones de eventos.
- **CI PR #418:** la primera pasada detectó correctamente drift en `database-generated.ts` porque la
  foundation ya estaba aplicada. El espejo fue regenerado desde el OpenAPI vivo (120 relaciones) y
  añadido a la rama; no se editaron tipos a mano.

# CERRADO · VSL Intelligence UI: reproductor primero (PR #416, 9-oct-2026, Codex)

- **Rama fusionada:** `codex/vsl-interface-polish`; squash `43bfcc43` en `main`.
- **Alcance reclamado:** únicamente la experiencia de `marketing/adquisicion/vsl`: biblioteca,
  vista previa real, jerarquía analítica, pestañas Engagement/Audiencia/Embed y estados de
  carga/error/vacío. No modifica fórmulas, tracking, reproductor público ni datos.
- **Dirección:** `FUNCTION > CLARITY > POLISH`; interfaz técnica y sobria, reproductor 16:9 como
  foco, una pregunta por pestaña y detalle avanzado plegado. El rosa de marca señala selección y
  acción; verde/ámbar/rojo quedan reservados para estados.
- **Implementado:** biblioteca compacta con miniaturas Bunny; reproductor real en modo
  preview que no contamina métricas; Engagement con un KPI principal y curva dominante; Audiencia
  separada de dispositivos; Embed y configuración fuera del análisis. Se añadieron skeletons,
  reintento sin recargar la página y estados vacíos explicativos.
- **TESTED:** Quality, gitleaks, Build, Smoke E2E, Release gate y Vercel Preview PASS. Producción
  autenticada muestra biblioteca, VSL Bunny real, pestañas y estados vacíos correctos. La revisión
  visual detectó que las cuatro métricas se comprimían con sidebar en escritorio intermedio; el
  ajuste responsive queda aislado en `codex/vsl-metric-responsive` para mostrar dos columnas hasta
  `xl` y evitar etiquetas superpuestas. Regresiones VSL y privacidad 18/18 PASS.
- **Estado de la base:** PR-1b #415 fusionada (`35fc3041`), dry-run Supabase PASS, pero la migración
  `20261009010000_vsl_tracking_foundation` sigue sin aplicarse hasta recibir confirmación explícita.
- **Siguiente exacto:** fusionar el ajuste responsive tras CI y verificar escritorio/móvil. Después,
  aplicar la migración con autorización y conectar dual-write.

# CERRADO EN RAMA · perfiles financieros de equipo comisionable (9-oct-2026, Codex)

- **Rama única:** `codex/commission-payee-profiles`.
- **Alcance reclamado:** directorio `marketing/afiliados/afiliados`, deep-link por miembro hacia
  `comisiones`, filtro inicial por persona, contexto de perfil y facturas del miembro seleccionado.
  No cambia fórmulas, porcentajes, ledger, RLS, campañas ni datos de producción.
- **Objetivo:** que la persona —setter, closer o colaborador— sea el punto de entrada. El enlace de
  tracking queda como acción secundaria; el perfil financiero reúne ventas, cash, estados de
  liquidación, ajustes auditables y facturas reutilizando las fuentes canónicas existentes.
- **Riesgo:** HIGH por tratarse de presentación y filtrado de datos financieros; cualquier enlace
  debe conservar el tenant y toda lectura mantiene el alcance que ya aplica la página de Comisiones.
- **Implementado:** cada persona del equipo comisionable abre un perfil financiero compartible en
  `comisiones?member=<user_id>`; el nombre y el CTA llevan al mismo destino. El perfil reutiliza el
  ledger canónico, conserva filtros y navegación atrás/adelante, acota las facturas al miembro y
  mantiene plantillas/enlaces como acciones secundarias. Las facturas privadas ya no se abren con
  una ruta cruda: solicitan una URL firmada al storage antes de descargarse.
- **TESTED en clon aislado:** formato PASS; lint PASS con avisos heredados; typecheck PASS; focales
  8/8; unitarias completas 1.501 PASS + 3 omitidas y 0 fallos; métricas 788/788; build limpio de
  producción PASS. La primera build sin red falló únicamente al descargar Google Fonts; repetida
  con red autorizada, PASS. `knip` no detecta deuda nueva y conserva hallazgos heredados.
- **Sin cambios de datos:** no se modifica Supabase, RLS, fórmulas, porcentajes, ledger ni registros
  de producción. La query `member` solo filtra filas que la sesión ya estaba autorizada a leer.

# CERRADO EN RAMA · observabilidad CSP en modo solo informe (9-oct-2026, Codex)

- **Rama única:** `codex/csp-reporting`.
- **Alcance reclamado:** política CSP Report-Only, receptor público acotado, sanitización de
  informes y regresiones. No se endurece todavía la CSP aplicada ni se persisten URLs completas,
  payloads o datos del navegador.
- **Objetivo:** observar qué recursos rompería una CSP estricta antes de activarla, distinguiendo
  evidencia real de suposiciones y sin convertir el receptor en un sumidero de abuso.
- **Implementado:** cabecera `Content-Security-Policy-Report-Only` y receptor compatible con CSP
  clásica/Reporting API; 32 KiB máximos, 12 informes por IP/5 min, lotes de hasta 20 y respuesta
  `no-store`. Solo se registran directiva, disposición, estado y orígenes normalizados. La CSP
  aplicada sigue sin bloquear scripts nuevos; `unsafe-inline` queda temporalmente en report-only
  para evitar una tormenta de falsos positivos de hidratación.
- **TESTED en clon aislado:** focales 4/4, formato PASS, lint PASS con avisos heredados, typecheck
  PASS, unitarias completas PASS, métricas 788/788 y build limpio de producción PASS. La primera
  build sin red falló exclusivamente al descargar Google Fonts; repetida con red autorizada, PASS.
- **Siguiente:** observar los orígenes reportados en Vercel tras desplegar y preparar nonces/hashes;
  no convertir a CSP bloqueante a ciegas.

# CERRADO · equipo comisionable visible en Colaboradores (PR #409, 8-oct-2026)

- **Rama única:** `codex/commissionable-team-panel`.
- **Implementado:** el panel `marketing/afiliados/afiliados` incorpora un directorio de todas las
  personas de la subcuenta con `pays_commissions=true`, incluidos setters y closers. La lectura se
  acota primero por `tenant_members`; nunca expone el directorio global de `users`.
- **Enlaces:** cada persona puede elegir y copiar sus plantillas activas según rol; los afiliados
  conservan sus campañas asignadas. `Recursos → Enlaces` y `Colaboradores` comparten ahora el helper
  canónico: setter/closer usa `utm_term`; afiliado usa `utm_content` + `ref`.
- **Sin impacto económico:** no cambia cálculos, porcentajes, ledger ni datos de producción.
- **TESTED local aislado:** formato PASS; lint PASS (solo avisos heredados); typecheck PASS; regresión
  focal 4/4; unitarias completas 1.499/1.499, incluidas las pruebas de esquema vivo; métricas 788/788;
  build limpio de producción PASS. `knip` conserva únicamente deuda heredada fuera de alcance.
- **Fusionado y desplegado:** squash `8a8c5e9f`; Quality, gitleaks, Build, Smoke E2E, Release gate y
  Vercel Preview PASS. Producción `dpl_G7qmie7HKQQsi8r4YFJUwu3aVYxv` READY y
  `app.scalixsystems.com` apunta a esa versión; la ruta protegida redirige correctamente a login.

# CERRADO · hardening de credenciales OAuth en Integraciones (PR #408, 8-oct-2026)

- **Rama única:** `codex/oauth-credential-hardening`.
- **Hallazgo reproducido en producción:** el gestor de contraseñas puede autocompletar el email y la
  contraseña de acceso dentro de `Client ID` / `Client Secret`; además el servidor aceptaba esos
  valores sin validar el formato del proveedor. Alcance reclamado: formulario de Integraciones,
  validación del endpoint de configuración y regresiones focales. No modifica tokens ni datos.
- **Corregido:** campos marcados para impedir autofill de navegador/1Password/LastPass; botones OAuth
  deshabilitados hasta que el Client ID tenga formato real; la API rechaza Client IDs de
  Google/YouTube y App IDs de Meta imposibles antes de persistirlos; los endpoints de inicio también
  fallan cerrados si un valor inválido ya estaba guardado.
- **Validación local aislada:** Prettier PASS, lint PASS (solo avisos heredados), typecheck PASS,
  focales OAuth 28/28 PASS, métricas 788/788 PASS. Suite completa: 1.492/1.495 PASS; los tres únicos
  fallos son consultas de esquema vivo bloqueadas por DNS en el sandbox. Build: bloqueado por el
  mismo DNS al descargar Google Fonts; lo decidirá CI con red.
- **Producción inspeccionada:** PR #407 ya está fusionada (`370f8f37`) y Vercel `READY`. El panel
  declara `META_APP_SECRET`, `RESEND_API_KEY` y `YOUTUBE_CLIENT_SECRET` indescifrables con la
  `CONFIG_ENC_KEY` actual; requieren volver a introducir los valores originales. Google no tiene un
  cliente OAuth válido configurado. No se imprimió, copió ni modificó ningún secreto.
- **Quality Gate remoto:** format, lint, typecheck, dead-code, unitarias, métricas, Build, Smoke E2E,
  gitleaks, Vercel Preview y Release gate: PASS.

# Google Calendar por closer — FASE 3 CERRADA EN PR #406, 8-oct-2026 (Codex)

- **Rama única:** `codex/google-calendar-reconciliation`. Reclama el matching Calendar↔CRM,
  su persistencia, endpoint de conciliación y tests. No tocar UI general de Agendas fuera de lo
  imprescindible ni crear agendas/contactos desde Google.
- **Fases 1–2 cerradas:** PR #404 (`3e39ce7c`) y PR #405 (`20e2a1f8`) fusionadas, migraciones
  `20261008122259` y `20261008130000` aplicadas/registradas, CI/E2E/Build y Vercel producción PASS.
- **Invariante:** `appointments` continúa siendo la única agenda comercial y fuente de KPIs. Solo
  se enlaza con evidencia fuerte; cero o varios candidatos quedan sin match y nunca se inventan.
- **Implementado y TESTED:** matcher puro por ID externo o contacto+franja+closer; estados
  explícitos de mismatch/duplicado/privado; lectura paginada y acotada; escritura batch mediante
  función `SECURITY INVOKER` solo `service_role`; toast de resultado. Migración
  `20261008143000_google_calendar_reconciliation` aplicada y registrada en Supabase producción tras
  confirmación explícita: columna/constraint presentes; `anon=false`, `authenticated=false` y
  `service_role=true` para EXECUTE. Tipos regenerados contra el esquema vivo. Focused 12/12,
  Gate final tras aplicarla: format, lint, typecheck, focused 12/12, unit 1.489/1.489, métricas
  788/788 y build limpio de producción PASS.
- **Pendiente humano heredado:** producción tiene 0 cuentas Calendar autorizadas; la ingesta real
  seguirá sin poder marcarse VERIFIED hasta que un closer conecte y seleccione su calendario.

## Importación segura de plantillas de contrato — CERRADO EN PR #402, 7-oct-2026 (Codex)

- **Fusionado y desplegado:** PR #402, squash `c31af0a4`; CI Quality, Build, Smoke E2E, Release gate,
  gitleaks y Vercel Preview PASS. Producción Vercel PASS (`HzMtme4nMHmQuQMxnFHdVeDiF1C2`) y rama
  funcional eliminada.
- **SEARCH BEFORE CREATE:** ya existían el editor `/contratos/plantillas`, la tabla
  `contract_templates` y el extractor serverless `unpdf`; se reutilizan. El hueco real era que el
  usuario debía copiar el texto manualmente.
- **Implementado:** botón de importación PDF/TXT/Markdown; abre el editor para revisión y nunca
  guarda ni sobrescribe automáticamente. Ruta limitada a admin/director y a 4 MB/120.000 caracteres;
  valida la firma real del PDF, rechaza vacío/tipo inválido y explica los PDFs escaneados sin texto.
- **TESTED:** 7 regresiones focales (incluido PDF real y orden autorización → lectura), format, lint,
  typecheck, suite completa, métricas 788/788 y build de producción PASS.

## Lead scoring explicable desde formularios — CERRADO EN PR #400, 7-oct-2026 (Codex)

- **Fusionado:** PR #400, squash `30ba5b2f`; rama funcional eliminada. La auditoría de Codebuff no
  encontró una rama o PR pendiente: los checkouts `.freebuff/*` son históricos y sus cambios útiles
  ya estaban integrados en `main` mediante PRs o parches equivalentes.
- **Implementado:** motor puro y determinista sobre respuestas reales de formulario (compromiso 40 %,
  capacidad económica 30 % e intención de inversión 30 %), con pesos renormalizados cuando falta una
  dimensión, confianza separada y desglose explicable dentro del detalle de Agenda. No usa IA, no
  persiste una segunda fuente de verdad y no cambia consultas, RLS ni esquema.
- **Regresiones:** 5 casos focales (alto, bajo, parcial, sin señales y prevención del falso positivo
  de `si` dentro de otra palabra). Local: format, lint, typecheck, suite completa, métricas 788/788 y
  build de producción PASS. GitHub: Quality, gitleaks, Build, Smoke E2E, Release gate y Vercel Preview
  PASS. La inspección visual autenticada con formularios reales sigue pendiente; no bloquea el motor
  puro, pero debe cubrirse al ampliar el E2E de Agendas.

## Logo configurable por subcuenta — CERRADO EN PR #398, 7-oct-2026 (Codex)

- **Fusionado y desplegado:** PR #398, commit `7f642c02`; CI, Build, Smoke E2E, Release gate y
  Vercel producción PASS. Smoke público: página protegida redirige a login y endpoint sin sesión
  responde 401. Rama eliminada.
- **Reclamación:** `lib/tenant-branding.ts`, cabecera de `components/os/Sidebar.tsx`,
  `app/[tenant]/settings/empresa/page.tsx`, endpoint acotado de branding y pruebas relacionadas.
  No requiere migración: amplía el JSON existente `tenants.settings.branding`.
- **Implementado:** carga/reemplazo/borrado desde Datos de empresa; actualización inmediata del
  shell; fallback al monograma si falta/falla la imagen; solo admin de la subcuenta; PNG/JPG/WebP
  con firma real y máximo 4 MB; auditoría y limpieza del objeto anterior en Storage.
- **TESTED:** format, lint, typecheck, 1.463 unitarias, 788 métricas, dead-code informativo y build
  de producción PASS. Las tres pruebas que consultan el esquema vivo pasaron al repetir la suite
  con red habilitada. Pendiente CI/Preview y smoke real tras publicar.

## Fase 2 P0 — recorrido crítico y aislamiento multi-tenant — CERRADO EN PR #393/#395, 7-oct-2026 (Codex)

- **Fusionado:** PR #393 (`9f5b3bd6`) y PR #395 (`ddd9c042`); la rama antigua ya no existe. No abrir
  una segunda rama para repetir este recorrido: ampliar los specs existentes cuando cambie el flujo.
- **Reclamación:** fixtures y pruebas del recorrido lead → agenda → asistencia/no-show → venta →
  cobro → comisión; atribución UTM/anuncio; y aislamiento ORG_A/ORG_B para un usuario miembro de
  ambas subcuentas. No tocar integraciones bloqueadas por secretos ni ejecutar cobros reales.
- **SEARCH BEFORE CREATE:** ya existen `venta-completa.spec.mjs`, `reserva-desde-cero.spec.mjs`,
  fixtures `qa-e2e`, suites estáticas de RLS y pruebas unitarias de atribución. El trabajo debe
  ampliar el hueco real, no crear una segunda infraestructura E2E.
- **Hallazgo corregido:** `sales/update` trataba 0 % como vacío y podía perder el porcentaje al
  editarlo sin reenviar `affiliate_id`. La construcción del parche es ahora una función pura: 0 %
  conserva la atribución, la edición parcial usa el afiliado existente y solo quitar explícitamente
  al colaborador limpia el porcentaje. Regresión: `tests/sales-update-affiliate.test.mjs`.
- **Sonda RLS live añadida:** `npm run test:rls:live` crea fixtures sintéticos A/B, una sesión solo-A
  y otra miembro de ambas; prueba SELECT/INSERT/UPDATE/DELETE e IDOR y limpia en `finally`. Es
  opt-in (`RLS_LIVE_CONFIRM=1`) y no entra en la suite unitaria. La ejecución contra producción fue
  **NOT AVAILABLE**: el control de seguridad del host rechazó mutaciones con `service_role` aunque
  fueran autolimpiables. Ejecutarla solo con autorización explícita o contra un proyecto QA.
- **Ampliación E2E en curso:** `venta-completa.spec.mjs` ya no comienza directamente en Venta. El
  setup crea atribución Meta first/last touch y una agenda del contacto con closer; el recorrido
  marca asistencia en la UI, comprueba que Venta hereda agenda/closer, registra cobro y contrato,
  verifica campaña/anuncio en la ficha y termina en la comisión trazable a la venta. Fixture aislado
  en `qa-e2e`, con borrado dirigido por `external_id`/`funnel`; nunca se ejecuta sobre producción.
  El último SHA previo al rebase pasó formato, lint, typecheck, unitarias, métricas, build, 12 E2E y
  release gate; repetir CI tras el rebase antes de fusionar.

## Webhooks entrantes de Hotmart y Whop — cerrado en PR #394, desplegado y verificado, 7-oct-2026 (Freebuff)

- **Fusionado y desplegado:** PR #394 (squash `88965d1`), CI verde completo (gitleaks, Quality,
  Build, Smoke E2E, Release gate; run `37611353028`) y deploy production READY
  `dpl_FSahswFjxg7fMY869LxRJ1DSvcNR`. Smoke real del transporte: `401 {"error":"Firma inválida"}`
  IDÉNTICO en hotmart y whop con slug inexistente (sin oráculo de subcuentas) contra el deploy
  vivo de `app.scalixsystems.com`.
- **Qué entró:** la mitad receptora de las dos integraciones que solo tenían cotejo por API —
  rutas `POST /api/[tenant]/evergreen/webhooks/{hotmart,whop}` sobre un MOTOR COMPARTIDO
  (`lib/webhooks/entradaCompras.ts`), firma fail-closed POR SUBCUENTA (el secreto vive solo en el
  panel, sin respaldo en el entorno): Hotmart 2.0 mediante el Hottok oficial de cuenta en
  `X-HOTMART-HOTTOK`; Whop Standard Webhooks (`v1,base64` sobre
  `{webhook-id}.{webhook-timestamp}.{body}`) con anti-replay de 5 min. Sobre crudo en `raw_events`
  con idempotencia `(tenant, source, source_event_id)` que REPROCESA y sana parciales (no salta el
  reintento), contacto por email (`lead_status 'venta'` y `lead_channel hotmart|whop` SOLO al
  crear), atribución con `atribuirDesdePayload` y la FECHA REAL del hecho (pedido/pago, no
  reintento), hecho canónico F1 sin PII. Panel: guía + `webhookPath` en los grupos hotmart/whop
  (salen de `SIN_GUIA_TODAVIA`), evidencia `raw_*` por fuente (`eventosPorFuente` generaliza
  `eventosStripe`), docs `docs/webhooks-hotmart.md` y `docs/webhooks-whop.md`.
- **Semilla aplicada en producción y REGISTRADA:** `event_types` 10 → 25 filas (hotmart 9, whop 6) vía `execute_sql` idempotente, y versión `20261007120000` `event_types_hotmart_whop`
  registrada en `supabase_migrations.schema_migrations` (formato espejo del repo: `statements`
  con el SQL completo). Verificado con conteos.
- **Verificación local:** suite 1444/1445 (único fallo: `apify-retry-scenario`, ambiental
  preexistente; CI lo pasa), métricas 788/788, 19 tests nuevos de firma/derivación/contrato
  (`tests/webhooks-hotmart-whop.test.mjs`), typecheck/lint/prettier ✓. Nota de CI: los fixtures
  falsos del arnés de firma (forma de credencial) necesitaban allowlist POR VALOR EXACTO en
  `.gitleaks.toml` — mismo mecanismo de los fixtures del redactor de secretos.
- **Deliberadamente NO hace:** nada en `sales`/`collections` — el mapeo producto externo →
  producto/plan de la app es decisión humana (misma regla que Stripe). La respuesta declara
  `mueve_dinero`, `clase` e importe.
- **Sigue pendiente de Alex:** (1) dar de alta los webhooks en Hotmart/Whop y pegar el token/secret
  por subcuenta en Integraciones (URLs y pasos ya en el panel); (2) decisión de producto: bandeja
  de sugerencias (como la de Stripe) para registrar esas compras como ventas con producto/plan.
- **Siguiente unidad Freebuff (propuesta):** esa bandeja de compras Hotmart/Whop, o verificación
  del cron de citas con atribución (pasada de las 11:18 aún sin comprobar en
  `integration_sync_runs`).

## DeepSeek: presupuesto de razonamiento — cerrado, 7-oct-2026 (Freebuff)

- **Reclamación:** `lib/ai/provider.ts` (`deepseekConversation`), `tests/ia-relevo.test.mjs` y esta
  sección. Unidad única, rama corta, un PR.
- **Diagnóstico medido con la clave real de la subcuenta (7-oct):** `deepseek-flash` razona ANTES
  de responder y ese razonamiento cuenta dentro de `max_tokens`. Con el cap que manda la app (700
  en facturas PDF), el razonamiento agotó el presupuesto y `content` llegó VACÍO con
  `finish_reason: "length"` (2.437 caracteres de razonamiento, 0 de respuesta) → "respuesta vacía"
  → relevo a Groq (revocada) → el análisis de facturas fallaba en produccion SIN haber fallado el
  modelo. Afectaba a toda llamada de texto con cap bajo (facturas PDF, y cualquier tarea futura
  con cap apretado).
- **Fix:** `PRESUPUESTO_MINIMO_DEEPSEEK = 8192` en `deepseekConversation` (el cap no fuerza
  generación: no sube el coste cuando la respuesta es corta). Y si el corte por presupuesto
  volviera a pasar, el error lo dice («agotó el presupuesto de respuesta…») en vez del genérico.
- **Verificado end-to-end con la clave real tras el fix:** PDF de factura con texto se extrae vía
  DeepSeek (importe, emisor, moneda OK); imagen da el mensaje accionable de Groq; NUNCA el error
  crudo del SDK de Anthropic. El error «Could not resolve authentication method» que Alex capturó
  viene de un deploy ANTERIOR a #387 (el código actual no puede producirlo: los 6 constructores
  están guardados — `claude.ts`, `provider.ts`, `gateway.ts` y las 2 rutas de carruseles con 503
  propio). Si reaparece: hard-refresh y comprobar el SHA del deploy.
- **Regresión permanente:** 2 tests nuevos en `tests/ia-relevo.test.mjs` (margen mínimo en el
  cuerpo saliente + relevo declarado al cortar por presupuesto).

## Atribución de UTMs en la sync por pull de agendas — cerrado en PR #389, barrido verificado, 7-oct-2026 (Freebuff)

- **Fusionada y desplegada:** PR #389 (squash `9f011c2`), CI verde (Quality, Build, Smoke E2E,
  gitleaks) y deploy production READY `dpl_JAJ4nxcsgVELXn9hVfWTW62B7Jiv`.
- **Barrido histórico ejecutado y verificado en producción (mismo día):** minado de los
  `appointments.raw_payload` locales (misma señal que devolvería la API de Calendly, sin llamadas
  externas) y escrituras decididas por repetición del código canónico (`registrarToque`) sobre un
  sb con estado, en una transacción única. Resultado: citas con UTM **0 → 72**, atribuciones con
  `first_utm_source` **0 → 50** (de 183 a 200 filas), distribución direct 23 · IG 10 · TikTok 7 ·
  linktr.ee 6 · ChatGPT 4. Idempotente: re-ejecutar el barrido no duplica nada (fill-if-empty).
- **Pendiente de verificación pasiva:** la siguiente pasada del cron diario ejercitará la ruta
  nueva en caliente (`atribuirDesdePayload`); comprobar en `integration_sync_runs` que no hay
  fallos de atribución. El webhook de Calendly sigue sin configurar — configurarlo es tarea de Alex
  en Calendly, no bloquea nada (la sync ya cubre el flujo).
- **Causa raíz operativa sigue abierta (no es código):** los enlaces de reserva no llevan UTMs —
  sin ellos Calendly/GHL no tienen nada que reportar. Pendiente en `PENDIENTES.md`
  (UTMs/setter en GHL + pixel en la web).

- **Reclamación original:** `lib/integrations/citas-sync.ts`, `lib/contacts/atribucion.ts`, sus
  tests y esta sección del tablero. Unidad única, rama corta, un PR.
- **Diagnóstico medido en producción (7-oct):** 0 de 640 citas con UTM (543 Calendly + 97 GHL) y
  0 de 183 atribuciones con UTM (todas `ghl_import`/`ghl` solo con `source`). El webhook de Calendly
  no está configurado: la vía principal es el cron/botón de sync — y esa vía no registraba
  atribución. `track/[site]` (pixel propio) está montado pero sin uso (3 sesiones, 5 eventos).
- **Material recuperable real:** 72 payloads de invitee de Calendly guardados en
  `appointments.raw_payload` traen `tracking` con UTMs (IG Bio 16, TikTok Bio 15, linktr.ee 7,
  ChatGPT 5, direct/organic 29, código de colaborador 3, otros 2). GHL no trae ninguno (0 de 97;
  custom fields sin UTMs). La fila `contact_attributions` de contacto ya mostraba first/last UTM,
  pero nada la llenaba.
- **Cambio:** la sync por pull registra el toque (`atribuirDesdePayload` → `registrarToque`) y las
  UTMs de la cita — solo si el payload las trae, el spread vacío no toca columnas en re-syncs — en
  Calendly y GHL. `registrarToque` aprende dos reglas nuevas probadas: relleno del primer toque si
  estaba vacío (null no es un toque; con valor jamás se sobrescribe) y toque antiguo que nunca se
  presenta como último (la fecha del toque es la de la reserva, no la de la pasada).
- **Hotmart y Whop NO existen como integración** (cero referencias en el repo): capturar su
  atribución exige integración nueva (webhook + claves por subcuenta + mapeo de producto) —
  decisión de producto pendiente de Alex, no bloquea este cambio.
- **Regresión permanente:** `tests/metrics/atribucion.test.mjs` (semántica first/last ampliada) y
  `tests/citas-sync-atribucion.test.mjs` (contrato de la sync).

## IA: relevo de motores — toda función de IA funciona con cualquier IA conectada — 6-oct-2026 (PR #387 fusionada, desplegada y verificada; pulido de 401 en #388)

- Rama `feat/ia-relevo-motores` desde `origin/main` (`dfd1dfe`).
- Petición de Alex: ninguna función de IA debe esperar por Anthropic; los modelos potentes para tareas
  estratégicas y los ligeros para las sencillas; con un solo motor conectado, ese toma el relevo sin error.
- Texto ([lib/ai/provider.ts](lib/ai/provider.ts)): cadena de relevo DeepSeek → Anthropic → Groq en
  `completeConversation`; con un solo motor, ese atiende todo; sin ninguno, error accionable. El nivel
  `smart` sigue eligiendo potencia (sonnet vs haiku; 70B vs 8B en Groq). Cada relevo se declara en
  `fallbackReason` (nada de cambios de motor silenciosos).
- Facturas ([lib/ai/claude.ts](lib/ai/claude.ts)): cadena de capacidades — Anthropic visión nativa
  (imagen y PDF) → Groq visión (imagen; candidatos qwen/llama-4 por si el proveedor retira un ID) →
  texto del PDF vía [lib/ai/pdf.ts](lib/ai/pdf.ts) (`unpdf`, nueva dependencia — empaqueta pdf.js sin
  workers, justificada en el propio fichero) analizado por el motor de texto (DeepSeek incluido).
  Imagen sin ningún motor con visión: error accionable — JAMÁS se manda una imagen a un modelo de
  texto (la respondería inventada).
- Agente conversacional ([gateway.ts](lib/ai/agent/gateway.ts)): sin cambio — DeepSeek (endpoint
  Anthropic-compatible) o Anthropic; Groq no ofrece endpoint Anthropic-compatible y el bucle de
  tool-use vive en ese protocolo. Hueco documentado: subcuenta con solo Groq no tiene agente.
- Transcripción: sigue Groq-only (único proveedor con Whisper); si no hay Groq, error accionable.
- Tests: [ia-relevo.test.mjs](tests/ia-relevo.test.mjs) (9 funcionales con fetch simulado: niveles de
  potencia, relevo declarado, factura por visión/PDF/escaneo, modelo retirado → siguiente candidato) +
  estructurales de `ai-engine.test.mjs` reescritos a la regla nueva. Gate: prettier, eslint, tsc,
  1418/1422 unitarias (único fallo: apify ambiental preexistente en main), 783/783 métricas, build
  PASS. knip/dead-code no corre local (EPERM del sandbox con worktrees); lo cubre el CI del PR.
- **Merge, deploy y verificación en producción (6-oct):** PR #387 fusionada (`75ba98c`, CI success
  completo incluido knip/dead-code), deploy production READY (`dpl_BdvgP7JG`). Verificado contra el
  proveedor con las claves de la subcuenta (descifradas en memoria, sin imprimirlas):
  **DeepSeek HTTP 200** con `deepseek-flash` y `deepseek-v4-pro` disponibles (los preferidos existen
  de verdad) → texto y facturas en PDF funcionan con el relevo sin Anthropic. **Groq HTTP 401**: la
  clave guardada el 28-sep está revocada — la visión para imágenes de facturas dará el error
  accionable nuevo («Regenera la clave y pégala en Ajustes › Integraciones») hasta que Alex la
  repegue, como META_APP_SECRET/RESEND/YOUTUBE. Pendiente de Alex: repegar clave Groq (y probar
  «analizar factura» en imagen y PDF una vez hecha).

## Fase 1 — cron sequra per-tenant y planificadores reales, 6-oct-2026 (PR #385)

- Rama `fix/sequra-cron-per-tenant` desde `origin/main` (`903c4c8`).
- Cron `sequra-morosos` reescrito con el patrón canónico de meta-ads: una subcuenta sin SeQura se
  OMITE (`SyncOmitidaError`) en vez de tirar el cron con 500 — fallaba todas las semanas con «Falta
  configurar SEQURA_MERCHANT_REFERENCE» (verificado en logs del run 37342759959). Cada corrida se
  registra ahora en `integration_sync_runs` (cron y botón manual, candado incluido).
- `SYNC_DEFS` alineado con los planificadores reales: solo `meta-ads` y `reminders` viven en
  `vercel.json` (Hobby, máx. 2 crons); `meta`, `meta-daily`, `analyze-calls`, `ai-insights`, `monthly`
  y `sequra-morosos` los ejecuta GitHub Actions (éxito diario verificado con `gh run list`).
  Declararlas `vercel` pintaba «sin planificador» falso en el panel de salud.
- Corrección de orden en `assessSync`: la última ejecución FALLIDA manda sobre el estado `manual` —
  antes, el fallo real de una sync delegada era invisible (los 9 errores seguidos de Instagram no se
  pintaban). Cazado por `tests/metrics/integracion-parcial.test.mjs` al reordenar.
- Regresión: `tests/cron-sequra-morosos.test.mjs` (7 tests, incluido el reorden). Gate: format,
  lint, typecheck, 1409 unitarias (único fallo el ambiental apify de Node 26 local, preexistente en
  origin/main), 783 métricas, `audit:production` 0, build PASS.
- **Merge y verificado en producción** (6-oct): PR #385 fusionada (`cee5260`, CI success en
  `931c314`), deploy production READY (`dpl_J15Rga6Q`). Run manual 37520692100: **HTTP 200** con las
  4 subcuentas `omitida: true` (antes: 500 global). Cero filas en `integration_sync_runs` es el
  comportamiento diseñado — una omisión no se registra como avería (docstring de `SyncOmitidaError`);
  habrá filas cuando una subcuenta tenga credenciales de SeQura o falle de verdad.

## Fase 1 — matriz de integraciones, 6-oct-2026 (PR #384, solo docs)

- Rama `docs/fase1-matriz-integraciones`: diagnóstico de producción de las integraciones del plan
  de cierre, sin cambios de código ni datos. Evidencia en `docs/FASE1-MATRIZ-INTEGRACIONES.md`.
- TESTED contra BD de runs y API: Stripe, Calendly y GHL operativos (runs OK hoy; timeouts históricos
  reintento-idempotentes). Meta caída desde el 4-oct (token caducado; el de reposición sin `ads_read`),
  Instagram caída desde el 28-sep (token inválido), visión IA caída por `ANTHROPIC_API_KEY` ausente.
- Bloqueo humano consolidado en una sola pasada de Integraciones: re-guardar `META_APP_SECRET`,
  `RESEND_API_KEY`, `YOUTUBE_CLIENT_SECRET`; pegar tokens nuevos de Meta e Instagram; pegar la clave
  de Anthropic. La UI de salud ya mapea estos códigos de fallo a arreglos; no requiere código.
- GAPs: logs de Vercel sin correlacionar por `request_id`; runs de Fathom/Apify por verificar;
  antiduplicados exhaustivo ligado a Fase 2.

## Centro de control de comisiones — cerrado en PR #383, 6-oct-2026

- `/[tenant]/comisiones` prioriza la obligación del mes: pendiente de aprobar, lista para pagar,
  liquidada y previsión del mes siguiente. Las facturas permanecen como evidencia, debajo del
  control operativo.
- El rendimiento por persona muestra facturación y cash collected atribuidos, comisión neta,
  pendiente y pagada. Una misma venta o cobro se cuenta una sola vez por persona y rol; los
  importes atribuidos entre roles no deben sumarse como total de empresa.
- Se preserva el motor canónico de `docs/MONEY.md`; devoluciones reducen la comisión neta y las
  futuras sujetas a cobro se distinguen de las ya generadas.
- El selector de miembros quedó acotado por `tenant_members` a la subcuenta activa.
- Regresión permanente: `tests/commission-dashboard.test.mjs`. Validación: format, lint, typecheck,
  tests, métricas y build local PASS; Quality Gate y preview de la PR PASS antes de fusionar.

## Asignación automática de closer en agendas — cerrado, 6-oct-2026

- Causa raíz confirmada: Calendly ya persistía el email del organizador, pero el backfill lo
  ignoraba cuando el presupuesto de red se agotaba; GHL conserva `assignedUserId` en el evento
  incluso si su calendario deja de aparecer entre los calendarios activos.
- Calendly resuelve primero el organizador desde el `raw_payload` local, sin red, y solo usa su API
  como fallback. GHL resuelve el usuario del evento antes de los listados externos. Ambos cruces
  pasan por el resolvedor canónico acotado a la subcuenta y nunca reasignan una cita con closer.
- La reparación de producción se ejecutó con dry-run previo y dejó en cero la cola de Calendly sin
  closer. La agenda de WDC se verificó en el navegador con las personas asignadas visibles.
- Regresión permanente: `tests/citas-closer-backfill-calendly.test.mjs` y
  `tests/citas-closer-sync.test.mjs`. El cron registra `closerBackfill` para observabilidad.
- Las citas GHL que todavía no tengan closer deben resolverse con el sync ya corregido; no asignar
  manualmente sin comprobar el email del usuario externo contra un miembro activo del tenant.

## Perfil único y acceso de superadministrador — cerrado, 6-oct-2026

- La cabecera es el único punto visible de identidad: avatar, nombre, rol, perfil/contraseña y
  cierre de sesión. No volver a duplicar este bloque en el pie de la barra lateral.
- El selector de subcuenta permanece separado porque cambia el contexto completo de datos. Un
  superadministrador sigue pudiendo acceder a todas las subcuentas activas.
- La acción **Ver como otro usuario** reutiliza exclusivamente el flujo seguro existente en
  Configuración → Usuarios (`/admin/ver-como/*`); no crear cookies, endpoints ni controles de
  suplantación alternativos.
- Regresión permanente: `tests/profile-entrypoint.test.mjs`, junto con
  `tests/ver-como.test.mjs` y `tests/f21-ver-como-retorno.test.mjs`.

## Plan de cierre de producto al 100 % — handoff ejecutable, 6-oct-2026

Este bloque es la fuente de verdad para el siguiente agente. Avanzar **en orden**, una sola fase y
una sola rama corta cada vez. Antes de crear código, ejecutar `git fetch --prune`, leer este archivo,
buscar implementación equivalente (`rg`) y comprobar que no existe ya una PR abierta. No repetir
auditorías cerradas ni abrir ramas paralelas. Al terminar una fase: Quality Gate completo, PR,
preview, verificación proporcional en producción, actualización de este bloque y borrado de la rama.

### Estado base verificado

- `main` es la única rama remota y no hay PR abiertas tras las PR #376, #378 y #379.
- Producción canónica: Vercel `growth-ops-app` → `https://app.scalixsystems.com`.
- Supabase producción: `rgcbveflosqgxrcqlqzv`.
- Auth Admin Users vuelve a responder sin 500: tokens internos y `email_change` nulos reparados.
- Comisiones futuras verificadas en producción: el filtro PostgREST se trocea en lotes de 25 y el
  plan se enlaza correctamente por `sales.payment_plan_id` → `payment_plans.id`. La pestaña Futuras
  carga datos reales; no aparecen nuevos 400 de `payment_plans` ni 500 de `/admin/users`.
- Producción no tiene vulnerabilidades conocidas: `npm run audit:production` / `npm audit --omit=dev`
  = 0. La alerta de `braces` pertenece al toolchain dev y no tiene versión corregida publicada.
- Preservar sin modificar los archivos locales no versionados `.freebuff/*`,
  `docs/DASHBOARD_AUDIT.md` y `docs/DASHBOARD_CORRECTION_PLAN.md` salvo petición expresa de Alex.

### Bloqueo humano inmediato — no intentar resolverlo inventando secretos

Volver a guardar desde Configuración → Integraciones los valores originales de:
`META_APP_SECRET`, `RESEND_API_KEY` y `YOUTUBE_CLIENT_SECRET`. Fueron cifrados con una
`CONFIG_ENC_KEY` anterior y son irrecuperables por diseño. El agente puede validar después, pero no
puede reconstruir esos secretos. Hasta entonces Meta/Instagram, Resend y YouTube no se consideran
VERIFIED aunque el código compile.

### Fase 1 — integraciones críticas y observabilidad (P0)

**Objetivo:** cada conector muestra estado real, importa histórico sin duplicados y falla de forma
recuperable.

1. Tras renovar secretos, probar Meta/Instagram, Calendly, Fathom, Stripe read-only, Resend,
   YouTube y el proveedor IA configurado para WDC y Evergreen.
2. Para cada uno verificar: conectar/renovar, sync incremental, carga histórica, webhook o job,
   idempotencia, timeout, reintento acotado, credencial caducada y mensaje útil en UI.
3. Correlacionar logs por `request_id`; no tratar un estado visual “conectado” como prueba de datos.
4. Crear tests de regresión solo para fallos reproducidos. No usar datos personales ni secretos en
   fixtures o commits.

**Salida:** matriz por integración con `INSPECTED / TESTED / VERIFIED`, última sincronización,
volumen importado y error accionable; cero 5xx/duplicados en una ejecución nueva.

### Fase 2 — recorrido crítico y aislamiento multi-tenant (P0)

**Objetivo:** verificar el negocio completo con fixtures QA reproducibles, nunca con cobros reales.

1. Lead con UTM/campaign/ad → agenda y formulario → asistencia/no-show → venta → cobro interno →
   comisión → dashboard/finanzas.
2. Probar OWNER/ADMIN/DIRECTOR/MANAGER/CLOSER/SETTER/COLLABORATOR y usuario miembro de dos
   subcuentas; cambio de rol limitado a la membresía seleccionada.
3. Pruebas RLS ORG_A/ORG_B para SELECT/INSERT/UPDATE/DELETE y manipulación de IDs.
4. Confirmar atribución hasta anuncio individual y conciliación Stripe sin inventar producto/plan.

**Salida:** E2E y pruebas negativas permanentes; ningún acceso cross-tenant, doble comisión ni dato
huérfano. Toda escritura QA debe tener setup/teardown aislado y no compartir la cuenta manual.

### Fase 3 — CRM operativo (P1)

**Objetivo:** que el equipo pueda trabajar oportunidades diariamente sin hojas externas.

1. Kanban con drag & drop accesible, actualización optimista reversible, persistencia, auditoría y
   control de concurrencia.
2. Calendario responsive (~400 px), semana actual por defecto, navegación rápida y estados visuales
   canónicos: reservó, asistió, no-show y compró.
3. Lead scoring explicable desde respuestas reales: compromiso, capacidad económica e intención de
   inversión. Guardar reglas/versionado; no usar una caja negra de IA para decidir.
4. Mostrar respuestas de formularios legibles y conservar payload técnico plegado solo para admin.

**Salida:** tabla/calendario/Kanban consistentes tras refresh, back/forward, doble acción y sesión
expirada; pruebas de transiciones permitidas/prohibidas.

### Fase 4 — contenido, contratos y marketing (P1)

1. Contratos: importar/subir, Storage privado por tenant, validación MIME/tamaño, permisos, dedupe,
   reemplazo/versionado y enlaces firmados.
2. Reparar VSL contra el esquema y Storage reales; probar creación, reproducción, incrustado y
   tracking de retención.
3. Renombrar y reorganizar UX según decisión vigente: hub **Contenido** para corto/largo formato y
   **Edición** para pipeline; preservar deep-links y redirects de rutas antiguas.
4. Facebook/Instagram completamente funcionales después de renovar Meta. TikTok solo se marca como
   operativo si la API y permisos reales soportan el flujo; en caso contrario mostrar limitación
   honesta, no datos simulados.

**Salida:** desktop/móvil y accesibilidad básica PASS; ningún recurso público accidental ni ruta
rota; buscador ⌘K actualizado.

### Fase 5 — métricas, objetivos y agente (P1)

1. Todos los KPI/gráficos responden al filtro temporal global y a la cuenta/fuente seleccionada.
2. Definir una fuente canónica para contactos, agendas, ventas, cobros, campañas y comisiones;
   dedupe por identificadores estables, no solo por nombre.
3. Completar objetivos vs real, previsión/capacidad, alertas y anotaciones sin duplicar el sistema
   `campaign_targets` existente.
4. Pantalla inicial del agente = Growth Brief con contexto del tenant. Validar provider/modelo,
   timeout, streaming, coste, permisos y degradación controlada; nunca enviar datos de otro tenant.

**Salida:** pruebas de agregados y contrato API, reconciliación contra SQL real y estados vacío/error;
el mismo periodo produce importes consistentes entre Dashboard, Ventas y Finanzas.

### Fase 6 — rendimiento, seguridad y lanzamiento (P2 → release)

1. Medir LCP/INP/CLS reales en móvil y escritorio; registrar baseline y presupuesto. No optimizar por
   intuición. Eliminar cascadas/requests duplicados, paginar y virtualizar listados grandes.
2. Revisar advisors Supabase con evidencia: activar protección de contraseñas filtradas si el plan lo
   permite; no borrar índices “unused” ni mover extensiones a ciegas.
3. Negative E2E: red cortada, proveedor 500/timeout, doble clic, refresh, varias pestañas, sesión
   expirada, eventos duplicados/fuera de orden y datasets grandes.
4. Monitor sintético diario sin datos sensibles: login QA aislado → dashboard → lectura principal →
   logout. Alertas accionables para 5xx, auth, webhooks, sync y crons.
5. Documentar backup/exportación, restauración probada, rollback, incidente, privacidad y checklist
   de release. Mantener límites Free/Hobby descritos en `docs/FREE_TIER_OPERATIONS.md`.

**Salida final:** Quality Gate y critical journeys PASS, producción smoke PASS, cero P0/P1 abiertos,
rollback probado y riesgos residuales aceptados explícitamente por Alex.

### Quality Gate obligatorio por fase

Ejecutar con Node 24 antes de cada push:

```bash
npm run format:check
npm run lint
npm run typecheck
npm test
npm run test:metrics
npm run audit:production
rm -rf .next && npx next build
```

Además: integración/DB/RLS cuando aplique, Playwright para recorridos afectados, gitleaks, preview y
smoke post-deploy. Diferenciar siempre `INSPECTED`, `TESTED` y `VERIFIED`; si algo no está disponible,
registrarlo como GAP. No fusionar si falla `Release gate`.

### Formato de relevo al terminar cada sesión

Actualizar aquí, arriba de la siguiente fase, solo con:

- rama/PR/commit y si está fusionado;
- alcance exacto y archivos/tablas/rutas afectados;
- evidencia ejecutada y resultado;
- estado de preview/producción y logs posteriores;
- bloqueos humanos o credenciales, sin incluir sus valores;
- siguiente acción concreta de máximo una fase.

No declarar “todo correcto” basándose solo en inspección, no borrar cambios ajenos y no iniciar otra
fase dejando una PR anterior sin resolver.

## Auditoría runtime de producción — cerrada, 6-oct

PR #376 fusionada en `main`. Alcance: revisión de producción tras la consolidación, corrección de
fallos reproducidos en logs y regresiones asociadas. No cambia reglas financieras.

Hallazgos y correcciones:

- **VERIFIED en Supabase producción:** Auth devolvía 500 al listar usuarios porque una fila tenía
  tokens internos y `email_change` en `NULL`. Se aplicó la reparación oficial de Supabase (`NULL` →
  cadena vacía), se verificó que quedan 0 nulos afectados y una lectura nueva de Usuarios no generó
  ningún 500 ni error de consola.
- **TESTED en código:** la previsión de comisiones enviaba todas las ventas en un único filtro
  `sale_id=in.(...)`; los logs reales muestran cuatro respuestas 400 por una URL demasiado larga.
  Las tres lecturas afectadas se trocean ahora en lotes de 25 y siguen fallando de forma explícita
  si un lote falla. Regresión dirigida 6/6 PASS; `npm run quality` PASS (lint conserva avisos
  preexistentes); build de producción PASS con Node 24.
- **VERIFIED:** Vercel no registra errores runtime de nivel error en las últimas 24 horas y la
  variable `CONFIG_ENC_KEY` existe en producción. Tres credenciales guardadas con una clave anterior
  siguen siendo irrecuperables por diseño; requieren volver a introducir sus valores originales en
  Integraciones, no un cambio de código ni una clave inventada.

## Reclamación Codex — gate de dependencias de producción, 6-oct

Rama `codex/eslint-toolchain-alignment`. Auditoría reproducida contra npm: las cinco alertas altas
proceden exclusivamente de la cadena de desarrollo `eslint-config-next` → `fast-glob` →
`micromatch` → `braces`; `npm audit --omit=dev` devuelve 0 vulnerabilidades. `braces` 3.0.3 es la
última versión publicada y npm solo propone bajar a `eslint-config-next` 14.2.35, incompatible con
el ESLint 9/Flat Config vigente. También se probó la alineación con `eslint-config-next` 15.5.x en
una instalación limpia: ese major exporta configuración legacy, no el array Flat Config que consume
el repo. Se descartó la falsa corrección y se conservó el toolchain que ya supera CI.

Cambio mantenible: nuevo `npm run audit:production` y ejecución obligatoria en el job Quality de
cada PR con cambios de aplicación. Así una vulnerabilidad runtime alta bloquea el release, mientras
la alerta dev upstream queda visible y no se disfraza con un downgrade inseguro. No modifica runtime,
datos ni producción.

## Reclamación Codex — identidad canónica y auditoría cross-platform, 6-oct

Rama `codex/canonical-project-identity`. Alcance: unificar el nombre técnico `growth-ops-app` y el
origen público `https://app.scalixsystems.com` en código, GitHub, Vercel y configuración Supabase;
auditar callbacks, crons, metadata, enlaces y despliegue, y corregir únicamente incoherencias
confirmadas. No cambia nombres de tenants, datos de negocio ni el `project_ref` estable de Supabase.

Hallazgos confirmados: metadata, configuración Auth local, documentación operativa y fallbacks de diez
workflows conservaban el host retirado. Se añade una regresión que impide reintroducirlo. La identidad
final es: GitHub/Vercel/Supabase visible `growth-ops-app`; producción
`https://app.scalixsystems.com`; el ID de Vercel y el `project_ref` de Supabase permanecen estables.

VERIFIED en servicios reales: GitHub conservó el mismo repository ID; Vercel conservó el project ID,
14 variables, integración Git por `repoId`, rama `main` y dominio READY; `NEXT_PUBLIC_SITE_URL` apunta
al origen canónico. Supabase muestra `growth-ops-app`, conserva su `project_ref`, usa el Site URL
canónico y deja como únicos redirects el dominio canónico y localhost de desarrollo. Los redirects
retirados se eliminaron individualmente y se confirmó el estado tras recargar el Dashboard.

TESTED con Node 24: regresión de identidad 3/3 PASS; `npm run quality` PASS (1.399 unitarias:
1.396 PASS y 3 saltadas por diseño; 783/783 métricas; lint conserva avisos preexistentes); build limpio
de Next.js 15.5.26 PASS. El intento inicial con Node 26 no era un fallo del producto: ese runtime
eliminó una flag experimental que el proyecto declara y CI ejecuta con Node 24. El formateador expuso
un test de YAML acoplado al tipo de comillas; se corrigió para exigir comillas válidas sin depender de
si Prettier elige simples o dobles.

## Supabase producción y CI/GitHub eficiente — cerrado, 6-oct

PR #371 fusionada en `main`. La migración fusionada
`20261006090000_optimize_rls_and_foreign_key_indexes.sql` se aplicó en Supabase producción y quedó
registrada como versión `20261006082403`: el índice duplicado desapareció y los nueve índices previstos
existen. Advisors ejecutados después del DDL; sus hallazgos restantes son deuda separada y no se
corrigieron a ciegas.

Vercel consolidado con evidencia: el primer `growth-ops-app` era el duplicado más nuevo, sin variables
ni dominio propio, y fue eliminado. El proyecto productivo conservado mantiene su ID, las 14 variables,
los secretos de integraciones y `app.scalixsystems.com`; el 6-oct se renombra a `growth-ops-app`.

GitHub no tenía protección en `main` y ejecutaba el gate completo tanto en PR como después del merge.
El workflow se ajusta para validar el código una vez por PR, mantener gitleaks en todo cambio y omitir
instalación, tests, builds y Playwright cuando el diff es solo documental. Un check final estable
`Release gate` protege `main` sin bloquear PRs de documentación. La protección remota quedó activa:
PR obligatorio, rama actualizada respecto a `main`, `Release gate` requerido, conversaciones resueltas,
administradores incluidos y sin force-push ni borrado de rama.

## Reclamación Codex — guardrails permanentes de eficiencia, 6-oct

Rama `codex/performance-guardrails`. Solo documentación normativa: `AGENTS.md`, `CLAUDE.md`,
`PROJECT_CONTEXT.md`, `docs/DEVELOPMENT_RULES_FULL.md`, `docs/FREE_TIER_OPERATIONS.md` y este relevo. Objetivo: convertir
la auditoría ya fusionada en reglas persistentes para queries, RLS, índices, egress, caché, crons,
builds y capacidad. No modifica código, esquema, datos ni producción.

Incluye el baseline operativo vigente y corrige contexto obsoleto: ~48 MB de BD, 2 crons diarios,
producción canónica `growth-ops-app` / `app.scalixsystems.com`. Validación: `git diff --check`
PASS. Al ser un cambio exclusivamente Markdown, los gates de aplicación y el deploy quedan fuera de
alcance por diseño (`paths-ignore` / ignored build step); no se atribuye verificación runtime.

## Eficiencia Supabase/Vercel fusionada — 6-oct

Rama `codex/platform-efficiency`. Alcance acotado: migración reproducible para reducir el coste por
fila de las policies RLS señaladas por el advisor, retirar un índice duplicado y cubrir FKs de tablas
crecientes; pruebas estáticas/funcionales y documentación operativa. Inspección read-only de tamaño,
queries, advisors, Edge Functions y proyectos Vercel. No aplicar DDL ni borrar proyectos/functions
de producción sin confirmación explícita. No toca cálculos, datos de negocio ni UI.

Resultado preparado: base medida en ~48 MB, sin necesidad de purga; `appointments` y la evaluación
por fila de RLS concentran el retorno de esta intervención. La migración pasó dry-run real dentro de
`BEGIN/ROLLBACK`: 42 policies transformadas, 0 diferencias semánticas, índices creados y copia
duplicada retirada, todo revertido al terminar. Regresión nueva 2/2 PASS. Formato, lint (avisos
preexistentes) y typecheck PASS; métricas 783/783 PASS; `knip` solo informa deuda preexistente. La
suite general local ejecutó 1.396 pruebas: 1.393 PASS y 3 no verificables por red bloqueada en el
entorno. La única regresión real de CI era un fixture con fecha fija que acababa de vencer; se hizo
relativo al día de ejecución y su prueba dirigida pasa 8/8. Build no aplica porque no cambian
rutas/páginas.
PR #369 fusionada en `main` (`8c92ff1`). Pendiente: autorización explícita para aplicar DDL en
producción. Los conectores de
Vercel no permitieron revalidar proyectos/runtime (sin proyectos visibles/403), por lo que la
eliminación del proyecto duplicado sigue sin ejecutarse. Tampoco se borran Edge Functions QA.

## Cierre de ramas remotas — 5-oct

Auditoría contra `origin/main` y las PR asociadas, solicitada por Alex para dejar un único carril de
trabajo. No se fusionó ninguna rama antigua a ciegas:

- `codex/finance-breakdown-donuts` ya entró por PR #284; `claude/app-continuation-lpbupf` tiene sus
  migraciones de seguridad en `main`; `codex/skeleton-emptystate-adopcion` quedó absorbida por la
  adopción posterior de `Skeleton`/`EmptyState`.
- `chore/ux04-formato-moneda-fuente-unica` y `feat/port-pr225-ads-filter-nuevo-recurrente` siguen
  obsoletas según la verificación detallada de esta misma bitácora: reintroducirlas eliminaría el
  formato monetario canónico y guardas financieras más nuevas.
- PR #225, #286, #290 y #327 estaban cerradas por sustitución o por no superar el criterio de
  producto; no se reabrieron ni se portó su código. La propuesta de borradores de Stripe (#286)
  afecta pagos y migraciones y nunca alcanzó el gate para producción.
- PR #229 (ESLint 10) seguía abierta con el quality gate en `FAILURE`; se cierra sin merge. El
  proyecto conserva ESLint 9 hasta que el ecosistema de Next/configuración admita el major.
- Los tips sin PR que contenían evidencia única (`codex/skeleton-emptystate-adopcion` y
  `rescate/wip-scalix-20260921`) se preservan mediante tags `archive/*-20261005` antes de retirar las
  ramas. Los demás commits quedan recuperables en sus PR mergeadas/cerradas o están sustituidos por
  `main`.

Resultado esperado al terminar esta operación: `main` como única rama de trabajo remota, sin cambios
de producto ni base de datos. La limpieza de ramas no equivale a desplegar o aplicar migraciones.

## Reclamación Codex — rendimiento de navegación y filtros, 5-oct

Rama `codex/navigation-performance`. Alcance: Dashboard y Visión del negocio. Evidencia en producción:
Visión del negocio cambia de URL en ~1,1 s pero el contenido útil tarda varios segundos más; sin errores de
consola. Supabase real descarta volumen/índices como causa principal (menos de 2.000 filas entre las nueve
fuentes y todos los filtros `tenant_id` indexados). Hallazgo confirmado en código: al navegar fuera, las
9–12 peticiones pesadas seguían vivas hasta su timeout aunque React ignorase el resultado, compitiendo con
la pantalla siguiente. Implementado: las consultas/fetch se abortan al desmontar y las agregaciones de
filtros se difieren para proteger INP sin retrasar los controles. No toca cálculos, datos, migraciones ni
semántica financiera. Regresión nueva cubre propagación y cleanup del abort, fetch de comisiones y filtros
diferidos; los tests de aislamiento ejecutan las consultas reales con su `AbortController`.

Validación: formato PASS; lint PASS con avisos preexistentes; typecheck PASS; unit 1.391 PASS + 3 SKIP;
métricas 783 PASS; build Next 15.5.27 PASS con variables placeholder. `knip` terminó con código 0 y solo
enumera 4 archivos, 17 exports, 2 tipos y 1 devDependency preexistentes, fuera de alcance. Verificación
antes del cambio: Dashboard → Visión del negocio cambió URL en ~1,1 s pero su contenido útil tardó varios
segundos. Falta medir el mismo recorrido después de que la revisión llegue a producción; los logs runtime
de Vercel siguen NOT AVAILABLE por el 403 ya documentado. Web Vitals (LCP/INP/CLS) ya se envían al Sentry
existente mediante `WebVitalsReporter` cuando hay DSN; no se añadió telemetría duplicada.

## Reclamación Codex — recuperación de cargas y navegación, 5-oct

Rama `codex/navigation-recovery`. Alcance: resolver bloqueos intermitentes en navegación y cargas iniciales sin tocar datos, migraciones, cálculos financieros ni integraciones. Evidencia inicial en producción: navegación P&L→Dashboard 0,9 s y filtro de periodo 0,28 s sin errores de consola en la muestra; el fallo es intermitente. Hallazgo estático confirmado: varias vistas críticas esperan `Promise.all` de Supabase sin techo, de modo que una sola consulta pendiente conserva el loader hasta recargar.

Implementado: el cliente Supabase compartido usa un `fetch` cancelable con techo de 15 s para datos/auth y 60 s para Storage; respeta el `AbortSignal` de cada pantalla. Así la protección alcanza las lecturas existentes sin reescribir queries. Se añadió `app/[tenant]/loading.tsx` para dar feedback inmediato mientras Next carga la siguiente ruta. Regresión nueva: propagación de respuesta/opciones, techos finitos diferenciados y cancelación externa. Validación: formato PASS; lint PASS con avisos preexistentes; typecheck PASS; tests 1.389 PASS + 3 SKIP; métricas 783 PASS; build Next 15.5.27 PASS con variables placeholder. Vercel identifica el proyecto de producción pero el conector devuelve 403 al leer despliegues/runtime, por lo que los logs Vercel siguen NOT AVAILABLE; no confundirlo con ausencia de errores.

## Reclamación Codex — rendimiento de bandeja, 4-oct

Rama `codex/runtime-performance`. Alcance: `components/os/Header.tsx`, `components/sales/PaymentInbox.tsx`, lector cliente compartido y tests. En producción se observan dos GET simultáneos de payment-inbox (1,83 y 2,02 s) al cargar Ventas. Sin errores de consola ni bloqueo de CPU en esa muestra. Eliminar duplicación en vuelo y acotar esperas con el helper canónico. No tocar fechas/filtros de PR #361 ni datos financieros.

Implementado: lectura compartida solo en vuelo por tenant/usuario/rol/super-admin, timeout canónico de 15 s, limpieza al resolver/fallar e invalidación tras registro. Header y página conservan guardas de desmontaje. Cinco pruebas de comportamiento nuevas: deduplicación, separación de identidades, reintento, invalidación y timeout. Quality PASS (1.372 unit + 783 métricas, 3 skip); knip informativo sin referencias a los nuevos exports.

Incidente separado pendiente de atribución: una pestaña dejó de responder a CDP tras intentar abrir menú; proceso renderer cerca de 99% CPU y 1,4 GB footprint. Pestaña nueva carga Ventas y Negocio (0,14 s de ScriptDuration acumulado en navegación de muestra). Esto NO demuestra la causa de todos los bloqueos ni que la mejora de red lo resuelva. No se cerró ni mató el proceso del usuario. Confirmar si ocurre fuera del navegador integrado y capturar perfil JS cuando sea reproducible. No repetir sin evidencia las auditorías completas de dashboards.

## Acceso QA recuperado — 3-oct, corrección operativa

A petición expresa del usuario se sincronizó el secreto E2E_PASSWORD de GitHub Actions con la credencial QA acordada y se restauró esa misma credencial en el usuario QA existente. No se cambió rol, membresía ni datos de negocio. Verificado: actualización del secreto confirmada por CLI y metadatos, una sola fila auth actualizada, login real seguido de Dashboard como admin QA. Ningún secreto se incluye en este documento ni en archivos del repo.

El bloqueo inmediato de contraseña queda resuelto. La limpieza transaccional de setup/teardown sigue activa: sincronizar contraseñas NO separa QA manual de CI ni garantiza persistencia de fixtures. No se ejecutó E2E/reset para comprobarlo; no afirmar estabilidad a través de un nuevo run todavía. Para evitar regresión, cualquier ejecución local debe usar la credencial acordada; aislar tenant manual/CI sigue en backlog. Reanudar auditoría desde la sesión autenticada, sin recrear la venta ya probada.

## Histórico — acceso QA bloqueado antes de la sincronización (3-oct)

Continuación completó prueba de teclado del menú móvil y revisión pública de login/recuperación. Nuevos resultados y criterios en última sección S1; tareas en primera sección PENDIENTES. Menú no contiene foco ni cierra con Escape; recuperación falla contraste; login duplica RPC de branding. Sin fixes, por instrucción del usuario.

Tras navegar desde el menú, QA redirigió al login y rechazó la credencial acordada. No se cambió contraseña, no se creó otra venta, no se enviaron correos. Solicitud de sesión estable pendiente de respuesta. Viewport restaurado. Main observado `2cfd99f`; CI success no sustituye journeys manuales. No marcar F10–14 cerradas. El siguiente paso requiere QA estable para reanudar Analítica comercial, tablas móviles y journeys aún bloqueados por fixtures/rol/integración; evitar otra ronda de reset contra CI.

## Histórico inmediato — continuación de lectura 3-oct

Admin QA confirmado en producción. Resumen financiero ya muestra cero facturación/cash tras la limpieza externa. Proyección, I&G y Cohortes cargan: proyección advierte que cero cuotas no acredita ausencia de deuda; I&G distingue libro interno de caja consolidada; Cohortes muestra «Sin datos todavía» y explica fuente y maduración. Estas verificaciones de estado vacío no validan cálculos poblados ni cierran journeys.

Continuar solo auditoría/documentación conforme a la instrucción vigente. No volver a crear la venta ya probada, no resetear QA compartido, no enviar contratos/correos. Los bloqueos y criterios están en PENDIENTES y S1. Main local ha avanzado hasta `ceb18f2` y tiene cambios ajenos sin commit: no tocarlos; esta rama de auditoría no equivale a ese árbol ni confirma sus fixes desplegados. Antes de integrar, conciliar los tres documentos con main preservando ambas auditorías.

## Último resultado — venta/cobro QA ejecutados y verificados (3-oct)

Esta actualización sustituye las notas anteriores de autorización pendiente: usuario autorizó venta + cobro interno por 3.000 EUR. Se completó el wizard como admin QA después de terminar CI; base de datos confirma 1 venta y 1 cobro vinculados de 3.000, y coinciden ficha, Dashboard, Visión del negocio y Finanzas. Una comprobación posterior encontró cero ventas y cero cobros: hubo limpieza externa de autor no identificado. No recrear la prueba. No hubo cargo externo.

El wizard intenta enviar contrato automáticamente: se interceptó/abortó solo esa petición no autorizada y se retiró luego la intercepción. Ficha confirma contrato no generado. PASS acotado venta→cobro→dashboards, no siete journeys ni flujo sin instrumentación.

**Prioridad nueva P1:** comisiones/future devuelve 500 por `payment_plans.sale_id does not exist` (route.ts:85); UI oculta el fallo como 0 y ausencia de comisiones futuras. Reproducido con captura limpia. Documentado en última sección de S1; corregir después, según instrucción de no tocar código. Falta collaborator QA (usuario no dispone) y fixtures/autorizaciones de VSL, Meta, Stripe test y email. Evidencias de importes guardadas localmente, sin IDs ni datos de personas reales en commits.

## Histórico — revisión runtime anterior a la venta (3-oct)

Continuar en modo auditoría/documentación, sin fixes de código. Se añadieron resultados de 11 rutas revalidadas con axe en producción, responsive a 390/768/1440, teclado/modal/Emails/Finanzas, Network con bytes y duplicaciones, y matriz explícita de los siete journeys en el informe S1 (últimas secciones). No son siete PASS ni cierre de F10–14.

Hallazgo operativo prioritario: QA manual comparte usuario y datos con CI. Global setup ejecuta setup-tenant --reset y cambia contraseña; teardown borra actividad. Job smoke concurrente explica la coincidencia temporal de restablecimientos/fixtures cambiantes. La contraseña fue recuperada con autorización; nunca incluir su valor. Posteriormente la sesión pasó a la cuenta personal: las comprobaciones de UI posteriores no validan permisos QA. Usuario confirmó no disponer de cuenta collaborator de prueba.

No se creó ninguna venta/cobro/correo por esta revisión. Usuario autorizó una venta QA descrita inicialmente sin cobro; al leer el test se detectó que el plan completo registra cobro automático. Se corrigió la explicación y quedó pendiente autorización específica para venta + cobro interno. Comprobar duplicados y estabilidad antes de ejecutar. No correr setup-tenant ni E2E local sobre QA compartido.

Evidencia nueva local en /tmp/growthops-audit-oct3 (results.json, network.json y capturas), también copiada al almacenamiento local de visualizaciones de Codex; no commitear imágenes con cuentas/datos. VSL producción carga vacío, no reproduce el 500 local. CI externo SUCCESS en 92e0b1c, no sustituye regresión de esta rama. Pendientes/correcciones detallados en S1 y PENDIENTES.md.

## Histórico — bloqueo de autenticación QA, después recuperado (3-oct)

Se intentó continuar en producción, solo lectura. La pestaña estaba en el tenant QA pero el perfil correspondía a la cuenta personal del usuario, no al admin QA; por eso estas observaciones no validan aislamiento ni permisos QA. Se cerró esa sesión y el acceso con la cuenta de prueba suministrada respondió `Invalid login credentials`. Se solicitó al usuario iniciar sesión o aportar la contraseña vigente. No se ejecutó setup-tenant, no se cambiaron credenciales y no se guardaron formularios.

Antes del bloqueo: a 390×844 Dashboard y Agendas dieron `document.scrollWidth=390`; el calendario semanal usa desplazamiento interno. Notificaciones cerró con Escape y devolvió foco al disparador. En Nueva agenda, Shift+Tab desde el primer campo llegó al botón Cerrar; Escape cerró el modal pero el foco observado terminó en el documento, no en Nueva agenda: reproducir con cuenta QA y apertura por teclado antes de clasificar. Con reduced-motion activo, Dashboard no tenía animaciones activas; esto no valida transiciones ni gráficos con datos. Se restauraron las emulaciones de viewport y movimiento. Ningún journey nuevo puede marcarse PASS. No se realizaron correcciones.

# Relevo activo

## Relevo 3-oct — auditoría solo lectura, sin correcciones nuevas

**Instrucción vigente:** documentar los cambios necesarios para el próximo agente; no solucionar código en esta pasada. Revisión NO finalizada: axe ejecutado en 50 rutas, desktop; móvil interrumpido tras Dashboard, tablet/teclado/reduced-motion y siete journeys sin cerrar. Hallazgos, rutas, prioridades y criterios de cierre añadidos en `docs/S1-MVP-READINESS-2026-10-01.md`, «Revisión de solo lectura — relevo 3-oct». Recursos sigue excluido.

Los archivos de evidencia y el checkout bajo `/tmp` desaparecieron entre sesiones. No presentar capturas/JSON como conservados. Git mantiene la migración en `codex/skeleton-emptystate-adopcion`; punto anterior `4f44e10`. Se recuperaron los documentos en `/tmp/growthops-review-handoff` con HEAD separado para no tocar el checkout de otro agente. No asumir que localhost:3101 sigue activo ni que conserva la configuración; no imprimir secretos. Reproducir los hallazgos antes de cerrarlos.

## Reclamación Codex — 1-oct: adopción Skeleton/EmptyState

Rama `codex/skeleton-emptystate-adopcion` desde `e09a6a8`. Reclamación: adopción acotada de placeholders en páginas aisladas (CRM, ventas, ajustes, finanzas y analítica); solo import + JSX de carga, sin lógica ni diseño. Recursos excluido por decisión explícita del usuario tras hallazgo de aislamiento en `resource_links` y `resource_link_divisions`; no corregido. No ejecutar reset del tenant ni modificar credenciales.

Avance 2-oct: 40 páginas con Skeleton y dos EmptyState. Lotes 1–9 con gates y comparación de medidas/radio/fondo sin cambios; lote 10 con comparación visual correcta y gates PASS al repetir tras carrera de generación de `.next/types`. Último commit: `ca7d1d7`. No modificar tipos generados. Capturas fuera de Git. Quality completo de las 40 páginas PASS (1.202 tests + 783 métricas, 3 SKIP); build conjunta PASS; dev QA restaurado en puerto 3101. Detalle por lote en S1 §6.8. No tocar cambios de otros checkouts.

Pendiente: terminar candidatos aislados y clasificación EmptyState; verificar APIs del entorno local tras restaurar configuración server-side solo en memoria; continuar F10–14 según los prompts. No marcar auditoría finalizada, no repetir Web Vitals ya cerradas. Los journeys con venta/cobro requieren confirmación explícita y falta cuenta QA colaborador. Evidencia acumulada en `docs/S1-MVP-READINESS-2026-10-01.md` §6.8.

## Limpieza de Vercel — 4-oct (Claude Code, con OK de Alex)

**Resultado:** 423 despliegues → **52** (370 borrados, 0 fallos, ninguno con dominio propio). Producción
verificada tras la purga: `app.scalixsystems.com` y el login responden 200, y el despliegue que sirve el
dominio no se tocó. Política y comandos en `docs/FREE_TIER_OPERATIONS.md` › «Limpieza de despliegues de Vercel».

**Hallazgo que decide el siguiente paso:** el proyecto **`growth-ops-app` es un duplicado** (creado el 3-oct a
las 12:16, 0 variables de entorno, sin dominio) que reconstruye cada push y duplica el consumo de Function
Storage; **producción es `growthops-preview-3003`** (dominio + 14 variables). **Pendiente de Alex:** decidir
borrar `growth-ops-app`; mientras exista, la purga vuelve a llenarse. No lo he borrado: es un proyecto entero.

## Citas de Calendly sin closer: la pasada repara la cola — 4-oct (Freebuff, PR #353)

**Fusionado en `main` (f05aed4), despliegue READY.** Síntoma de Alex: ventas sin closer de Claudia cuando
el contacto viene de GHL/Calendly. Medido: Claudia ya es closer en **616 citas** y 39 ventas (la resolución
funciona); quedaban **18 citas de Calendly sin closer, todas recientes** (29-sep→09-oct) y **1 venta real
sin closer** (1997 € desde la bandeja, fallback de cita sin dueño; las otras 3 eran fixtures E2E). Causa:
el cron recorre la ventana ASC con corte por presupuesto y repetía siempre la cabeza antigua — la cola
nueva no entraba nunca (el backlog del 3-oct también corrompía la atribución de ventas nuevas).

Fix en `lib/integrations/citas-sync.ts`: (1) `backfillCloserCalendly` — cada pasada dedica el presupuesto
restante a la cola (citas de Calendly sin closer, más recientes primero; GET del evento → memberships →
dueño → UPDATE filtrando `closer_id null`: idempotente, nunca reasigna); (2) resolución del dueño memorizada
por email (antes 2 queries por evento); (3) guard de reloj antes del fetch de invitees. Test de regresión
`tests/citas-closer-backfill-calendly.test.mjs` (4) + suites gemelas de citas 19/19, tsc y prettier verdes,
CI del PR en verde (E2E requirió 2 reruns por cancelaciones de concurrencia, no fallos).

**Pendiente humano:** con el deploy vivo, la pasada nocturna (o Integraciones → history-sync) repara la
cola automáticamente. Verificar que las citas recientes quedan con Claudia y corregir a mano la venta de
1997 € si procede. Las 4 de GHL sin closer siguen siendo por diseño (dueño solo vía webhook closerEmail).

## Devoluciones de Stripe sobre reservas: absorbedor automático — 4-oct (Freebuff, PR #355)

**Fusionado en `main` (4ae8ff7).** Petición de Alex: las devoluciones de reservas deben identificarse y no
salir en reservas como si el dinero siguiera en cuenta. Medido: la reserva del 14-sep estaba devuelta en
Stripe (`refunded_amount=50`) y en la app llevaba 20 días como `active` con cobro `collected` — el flujo
propio de la app concilia, pero el dinero devuelto FUERA de la app nunca entraba.

Fix: `lib/finance/reservationRefundSync.ts` cruza el espejo `stripe_payments` con las reservas abiertas y
**absorbe** la devolución completa: fila en `refunds` (fecha de Stripe, `created_by NULL` — sin actor humano
al que atribuirla), `audit_logs` con `source: 'stripe_sync'`, venta `refunded` (solo si sigue active) →
fuera de la bandeja de reservas y de las sugerencias. Idempotente. Con **comisiones ya generadas o
devolución parcial NO absorbe**: marca el cobro `needs_commission_review` — revisión financiera, no
se inventa la negativa ni un estado que la UI no representa. Conectado al cron `stripe-payments` y al sync
manual de Integraciones (fallo blando, fuera de `recordSyncRun`; expone `reservas_devueltas_absorbidas`).

Validación: 6 tests nuevos (`tests/reservas-devoluciones-sync.test.mjs` con stub thenable de PostgREST,
embed `!inner` como array — fallo real cazado: en producción el embed llega como array, no objeto) +
suites vecinas 30/30, `tsc` verde, prettier verde, CI del PR en verde. Nota: los builds de Vercel
estuvieron rate-limited 24 h por los merges paralelos del día; el CI de GitHub (gate de calidad) pasó
completo y el merge no se apoyó en los previews. Efecto sobre datos VERIFICADO EN PRODUCCIÓN (5-oct,
run de Actions 37291852908, HTTP 200): la reserva del 14-sep NO se auto-absorbió — tiene 1 comisión
positiva, así que el absorbedor marcó su cobro `needs_commission_review=true` (`reservas_para_revision: 1`,
`reservas_devueltas_absorbidas: 0`; venta sigue `active`, sin fila en `refunds`). El pago SÍ está fuera
de la bandeja de cobros (espejo con `refunded_amount=50/50`, regla de `pendingPayments` verificada en SQL:
0 apariciones; quedan exactamente los 7 pendientes). Para completarla hace falta decisión humana: botón
«Aprobar» sobre el cobro en revisión en la ficha de la venta (genera la comisión negativa y cierra la
devolución). Nota: mientras tanto la vista de Reservas sigue contándola como venta activa — no filtra
por la bandera.

## Cobros como reserva + errores accionables al completar reserva + grafía de nombres — 4-oct (Freebuff, PR #350)

**Fusionado en `main` (78ffcc3).** Los 4 síntomas que reportó Alex cerrados:

1. **La bandeja no identificaba cobros que son solo reserva** — causa medida: `stripe_price_map` de la
   subcuenta está VACÍO (la UI de mapeo nunca se usó), así que `suggestPayment` no mapeaba nada y el plan
   de reserva (50 €) estaba bloqueado en recognition y en resolve. Ahora: modo `reservation` propuesto
   cuando el Price ID mapea al plan de reserva, o cuando (sin mapeo) hay un ÚNICO plan de reserva activo
   con importe exacto al cobro — sugerencia que el usuario confirma, nunca registro automático.
2. **No había opción de registrar el cobro como reserva** — el selector de la bandeja ofrece "Una reserva
   (el anticipo)": el resolve registra la venta con plan reserva, total pactado = cobro recibido, sin
   cuotas (el RPC `resolve_payment_inbox` ya lo soportaba: `needs_commission_review=true` y el registro
   es recuperable). Con reservas abiertas del contacto, se puede añadir el cobro a una existente.
3. **Error genérico al "completar la compra" desde la reserva** — `complete-reservation` traduce ahora los
   mensajes del RPC a acciones concretas (p. ej. haber elegido el plan de reserva como plan final, o el
   anticipo sin conciliar). Causa más probable cerrada en la UI: al completar NO se ofrece el plan de
   reserva como plan final y el importe de reserva es readonly (el RPC exige `reservation_amount == gross`
   de la reserva).
4. **Nombres en minúsculas** — medido: 553 contactos almacenados en minúsculas, 550 con `ghl_contact_id` y
   546 con `first_name` (vía API de GHL); NINGÚN punto del código lowercaneaba nombres (auditoría de
   webhooks, SQL, CSS y arreglos viejos). Ahora la app muestra la grafía capitalizada (`capitalizeName`
   compartida: bandeja, reservas, CRM) y la ingesta adopta la mejor grafía del mismo nombre (`mejorNombre`
   en citas-sync y webhook GHL): los arreglos hechos en GHL/Calendly se propagan al reingestar.

Validación: 36/36 tests nuevos+ampliados, suites afectadas en verde, `tsc` verde, prettier del repo verde,
CI del PR en verde (Build + E2E + calidad) con el árbol final. Nota de arnés: un `prettier` plano en /tmp
(3.9.9) aceptaba 2 ficheros que la 3.9.6 del repo rechaza — reindento con la salida canónica del repo.
Pendiente para Alex: probar la bandeja (el cobro de 50 € del plan de reserva ahora sale como sugerencia)
y completar una reserva real; los 553 nombres históricos se ven capitalizados pero el dato almacenado solo
corrige cuando la plataforma reenvíe una grafía mejor.

## F35 cerrado en producción + la sincronización borraba las asistencias — 4-oct (Claude Code)

**F35 (P0, fuga entre subcuentas) — APLICADO con OK de Alex y verificado:** migración
`20261004100100_aislamiento_entre_subcuentas_stripe_payments_y_knowledge_chunks.sql`. Un `admin` que no era
miembro de una subcuenta leía sus 83 pagos de Stripe; `stripe_payments` y `knowledge_chunks` eran las únicas
tablas con `tenant_id` sin política restrictiva. Resultado medido: admin miembro 83/90 (sin pérdida), no
miembro 0/0, super admin 83/180. Releída la política viva justo antes de aplicar (lección de F01).

**Bug encontrado al medir la regla de asistencia de Alex (PR #339):** las pasadas de Calendly y GHL
reescribían `status` con `scheduled`/`confirmed` en cada ejecución, **borrando las asistencias marcadas**:
53 de las 249 marcadas el 22-sep habían vuelto a «sin resolver». `estadoAlSincronizar` (función pura): una
sincronización nunca retrocede de resuelto a sin resolver; la cancelación y un estado resuelto nuevo sí se
aplican. **Las marcas de asistencia por evidencia (Fathom / compra) y la recuperación de esas 53 se escriben
DESPUÉS de que #339 esté desplegado**, o la pasada de la noche las borraría otra vez.

**Setter Diana (aplicado con regla de Alex):** 228 citas de Calendly reservadas desde el 2026-08-04 (fecha de
reserva real del `invitee`, no `created_at`, que es la fecha de importación), con una fila de auditoría por
cita (`action = 'setter_backfill'`, valor anterior null). Las citas nuevas **no** llevan setter por defecto:
Alex le dará su enlace de colaborador y el setter saldrá de ahí.

## F01 cerrado en producción + fuga entre subcuentas detectada — 4-oct (Claude Code)

**Hecho (aplicado con confirmación de Alex, medido en producción):** migración
`20261004100000_scope_stripe_customers_to_contact_visibility.sql` — `stripe_customers` era lo último de
F01 sin cerrar: un colaborador y el setter leían los 32 clientes de Stripe (correo y nombre). Ahora lo
hereda de la visibilidad del contacto: colaborador con atribuciones **16** (exactamente los suyos),
sin atribuciones **0**, admin **32**. Registrada en `schema_migrations` con la versión de su fichero.

**⚠ Desfase repositorio ↔ producción que NO es mío:** las migraciones `20261003120000`
(`is_team_scope_allowed()` y seis políticas) y `20261003130000` (`stripe_payments`) están **aplicadas
en producción pero solo existen en la rama `claude/app-continuation-lpbupf`**, sin fusionar a `main`.
Quien la fusione debe comprobar que siguen coincidiendo con producción; mi migración depende de
`is_team_scope_allowed()`. Mi primera versión de F01 (rama local descartada) habría **sobrescrito**
su política de `stripe_payments` con la versión vieja: se detectó al releer producción antes de aplicar.
Lección: **releer las políticas vivas justo antes de aplicar RLS**, no fiarse de una lectura de horas antes.

**PREPARADA, NO APLICADA — requiere OK de Alex:** `20261004100100_aislamiento_entre_subcuentas_stripe_payments_y_knowledge_chunks.sql`
(rama `fix/aislamiento-entre-subcuentas`, PR en borrador). Un `admin` que no es miembro de una subcuenta
lee sus 83 pagos de Stripe (medido); `stripe_payments_all` es de lectura y ESCRITURA y `kc_*` de
`knowledge_chunks` igual. Son las únicas dos tablas con `tenant_id` sin política restrictiva de
aislamiento. Añade la misma `RESTRICTIVE` que usan las demás; 180 filas de `knowledge_chunks`, ninguna
sin subcuenta, así que no esconde conocimiento global.

**Decisión de negocio ya tomada (por la otra sesión):** `team` solo vale para admin/director/manager,
así que closers, setters y CSM ven solo lo suyo.

## Bloqueo de despliegue — Sentry 11 (Codex, 3-oct)

PR #330 fusionada en `e4de45f`; migración aplicada y verificada. CI PASS, incluido E2E. La actualización concurrente #315 a Sentry 11 rompió el build con DSN: `withSentryConfig` requiere `@sentry/nextjs/config`. Falló producción también sin caché; corrección en `codex/sentry-build-entry` con regresión que carga configuración con DSN ficticio. No hubo reembolsos reales.

## Activación de reservas — 3-oct, PR #330

Usuario autorizó la migración explícitamente. Aplicada `20261003135010_reservation_stripe_refunds.sql` en producción. Verificado: RLS activo, RPC solo service_role, cero solicitudes de devolución. No se movió dinero. Archivo realineado al historial de Supabase; CI/fusión/despliegue pendientes. Prueba Stripe real/sandbox excluida a petición del usuario. Las notas anteriores describen el estado previo.

## En curso — reconocimiento de Stripe y reservas (Codex, 3-oct)

Rama `codex/stripe-payment-recognition`. Alcance: bandeja de cobros, lectura de evidencias Stripe, sugerencias verificables, reservas y sus pruebas. No aplicar migraciones ni ejecutar reembolsos reales sin confirmación concreta. PR #325 ya fusionado y verificado en producción; sus cancelaciones E2E anteriores están superadas. El usuario declina probar Stripe en sandbox: implementar y dejar explícito que no hubo ensayo con dinero ni con Stripe test. No ejecutar una devolución real como verificación.

Implementado en la rama: identidad por cliente Stripe con detección de ambigüedades, lectura acotada de factura/Checkout y precio, propuesta de compra existente o nueva, calendario solo cuando el plan y la primera factura lo justifican. Reserva: confirmación de reembolso, identidad persistente e idempotencia, conciliación atómica; primer cobro y conversión en una transacción.

Validación local: 1.246 unitarias PASS (3 omitidas), 783 métricas PASS, tipos y lint PASS (avisos previos). PostgreSQL aislado/PGlite: rollback, aislamiento, permisos, bloqueo de modificaciones y finalización PASS. Se contrastaron columnas y triggers de producción en solo lectura: no sustituye un ensayo end-to-end. Activación bloqueada hasta aprobar y aplicar `20261003135010_reservation_stripe_refunds.sql`; no desplegar la nueva conversión antes del esquema.

## En curso — visibilidad de cobros pendientes (Codex, 3-oct)

Rama `codex/payment-inbox-team-visibility`. Petición: admin, closer y setter ven toda la bandeja de su tenant en Ventas y notificaciones. Cambios acotados a GET payment-inbox, política de lectura compartida, PaymentInbox, Header y regresiones. No ampliar autorización de escritura ni RLS global. Validación local: formato/lint/tipos PASS; 1.229 unitarias PASS, 3 omitidas; 783 métricas PASS; 7 pruebas específicas de bandeja PASS. Knip informativo ejecutado. Build/CI/despliegue pendientes; no probado con sesión real closer/setter.

# Relevo activo

## Reservas — alcance seguro para fusionar (Codex, 3-oct)

PR #325 acotado a la lista de reservas: excluye devueltas/canceladas y conversiones históricas explícitamente vinculadas a un plan definitivo con cobro positivo; distingue errores de lectura de una lista vacía, con reintento. No cambia cobros, comisiones, Stripe ni esquema.

**Implementación financiera conservada, NO activada:** commit `852b25edee924f0d9f59d4e64c31f90ad1dd1191` de este PR contiene el reembolso Stripe con claim persistente, migración `20261003135010_reservation_stripe_refunds.sql`, conversión con primer pago atómico y sus pruebas. El recorte es un commit posterior, no una reescritura ni pérdida de trabajo. Para retomarlo, extraer únicamente esos cambios y revalidar sobre main; no revertir a ciegas el recorte completo.

**Pendiente antes de activar dinero:** Stripe de prueba en QA (se confirmó que no tiene configuración propia), revisión end-to-end, dry-run con esquema completo y autorización de migración. La conversión actual puede promover la reserva antes de registrar el primer cobro; ese cambio sigue pendiente, no se certifica como resuelto en este PR acotado. No hubo reembolsos ni cambios de datos reales.

Validación local del alcance final: formato y lint PASS (avisos existentes); 1.229 pruebas unitarias PASS, 3 omitidas; 783 pruebas de métricas PASS. Build de producción y tipos PASS tras regenerar los artefactos de Next (variables públicas ficticias, sin datos reales). CI del código revisado: calidad, secretos y Build PASS; Vercel omite el preview por Ignored Build Step. **Actualización:** PR #325 fusionada en `7a338fc`, Smoke E2E finalmente PASS y lista de reservas verificada en producción. La implementación financiera se retoma en la rama indicada arriba, todavía sin activar.

## Carriles activos — qué está trabajando cada agente (3-oct, Freebuff)

Petición de Alex: documentar en paralelo qué está haciendo Claude y Codex en la app. Esta sección
se actualiza al inicio de cada sesión y al fusionar.

### Freebuff (producto + ops) — sesión 3-oct

- **Fusionadas hoy:** #317 (docs auditoría), #316 (pestañas huérfanas), #304 (S1 MVP baseline +
  revoke de seguridad, migración realineada a `20261001162712`), #319 (setup E2E sin
  `listUsers`), #318 (socios F13/F03), #321 (5 migraciones realineadas a producción), #322
  (bandeja de cobros visible para setter), #324 (tests herméticos: dependabot CI), #326 (exentas
  de comisión por membresía + índice `audit_logs`), #313 (`@types/node` 26).
- **Arreglos en producción:** membresía `admin` de una administradora que la tenía como `member`
  (techo de membresía la recortaba; causa del reporte «admin sin permisos de pagos»); historial de
  migraciones repo ↔ producción alineado y registrado con la misma versión del fichero.
- **En vuelo:** #314 (googleapis 182) y #315 (sentry 11) — quality VERDE tras #324, dependabot
  rebasificando el lockfile; fusionar al ponerse todo verde. #327 (@vercel/speed-insights —
  métricas reales de velocidad en Vercel) con E2E cancelado por la concurrencia global; relanzar.
- **Bloqueadas con causa conocida:** #229 (eslint 10: `eslint-plugin-react` revienta en
  `react/display-name` — requiere actualizar/retirar el plugin antes de fusionar) y #323
  (minor-and-patch con lockfile roto de dependabot: `@typescript-eslint/eslint-plugin@8.71.0` vs
  `parser@8.70.1` — cerrar para que el próximo grupo semanal la regenere sana).
- **Fusionado 3-oct (Freebuff, PR #334):** closer automático en la sync por pull de agendas
  (`lib/integrations/citas-sync.ts`): Calendly por dueño del calendario (`event_memberships` →
  email/`calendly_email` + `firstMemberOf`), GHL por `assignedUserId` del calendario → email del
  usuario GHL → usuario de la app acotado a subcuenta; nunca pisa asignación manual ni del webhook
  (misma semántica protectora). Rama `fix/agenda-closer-sync`. Toca además una migración
  (`appointments.ghl_calendar_id`) y tests de regresión.
- **Fusionado 3-4-oct (Freebuff, PR #335):** deadline de la sync de agendas POR EVENTO
  (`lib/integrations/citas-sync.ts`): el cron calendly-ghl acabó en 504 (FUNCTION_INVOCATION_TIMEOUT)
  porque el corte solo se comprueba entre páginas — dentro de cada página, cada evento cuesta un
  fetch de invitees (Calendly) o un contacto perezoso (GHL) de hasta 15-20 s. Añade comprobación de
  reloj en los bucles de eventos y en la resolución de dueños de calendario de GHL + test de
  regresión. Rama `fix/citas-sync-deadline`. Verificado en producción: Calendly 51→18 sin closer
  (33 asignadas); GHL asigna solo vía webhook (el calendario no resuelve dueño en esta location).
- **Reclamado 4-oct (Freebuff):** búsqueda de bugs en la zona citas/atribución
  (`lib/tracking.ts`, `lib/integrations/citas-sync.ts`, webhook GHL): (1) `resolveUserIdByEmail`
  usaba `.or(email.ilike.<email>)` SIN escapar comodines — el '_' de `ana_perez@x.com` matcheaba
  `ana-perez@x.com` y la comisión podía caer en otro usuario; además la coma del dato rompía
  PostgREST. (2) El pull de citas reenviaba el closer del calendario en cada pasada y pisaba
  asignaciones manuales/del webhook (el webhook de Calendly SÍ se protegía en reagenda);
  ahora rellena solo si la fila no tiene closer. (3) El `userIdByEmail` del webhook GHL era
  `.eq` case-sensitive. Rama `fix/closer-no-reasigna-email`.
- **Reclamado 4-oct (Freebuff):** webhook entrante de Fathom en Integraciones
  (`app/api/[tenant]/evergreen/webhooks/fathom/route.ts`, Svix fail-closed con
  `FATHOM_WEBHOOK_SECRET`): ingesta EN TIEMPO REAL de reuniones (hasta ahora solo pull del botón).
  La lógica por-reunión se extrae a `lib/fathom/ingesta.ts` (única implementación para el botón y
  el webhook); catálogo con `webhookPath` + paso de alta; tests de regresión. Rama
  `feat/fathom-webhook`.

### Claude Code (plan `docs/plan/`)

- **#317 fusionada:** auditoría reconciliada F01–F25 contra `main` (tabla viva en
  `DASHBOARD_AUDIT.md`).
- **Abierto por prioridad:** F01 (P0 — RLS de colaborador; migración + dry-run + confirmación de
  Alex), F19 (P0), F13 loaders de otras áreas, F04 (moneda/FX — BUSINESS_DECISION), F08.
- **USER_ACTION de Alex:** F11 (mapeo de setters/asistencias), F12 (fecha inicial por fuente), F33
  (cuenta publicitaria de Meta en Integraciones — sin ella no hay CAC/ROAS).

### Codex (producto)

- **#322 fusionada:** la bandeja de cobros pendientes se comparte con setter (lectura sí;
  registrar el cobro sigue siendo de admin/closer).
- **#325 fusionada:** lista de reservas verificada. Implementación financiera retomada en `codex/stripe-payment-recognition`, pendiente de migración explícitamente autorizada.
- La auditoría de dashboards de codex (25-sep) quedó absorbida por #317.

## Auditoría de dashboards: estado reconciliado y lo que queda — 3-oct (Claude Code)

Origen: Alex pidió continuar la auditoría de Codex (brief de 58 puntos). En vez de repetirla, se
contrastaron los 25 hallazgos F01–F25 con el código actual de `main`: la tabla vive en
[`DASHBOARD_AUDIT.md`](../DASHBOARD_AUDIT.md) › «Estado de los hallazgos a 3-oct». **Límite:** es
verificación contra código y PRs, no re-medición de producción (sin credenciales de BD en esa sesión).

**Fusionado desde el 25-sep (mío):** #218 (acota por subcuenta, CTR, conteo de la IA), #219 (F02),
#220 (F24/F25/F17), #221 (F03), #222 (claves de lectura vs webhook en Salud de datos), #223 (% de
asistencia sobre lo resuelto), #316 (pestañas huérfanas y textos).

**Sigue abierto, por orden de prioridad:**

1. **F01 (P0) — RLS de colaborador.** Ninguna migración desde el 25-sep (#304 cierra otro agujero).
   Necesita migración + dry-run `BEGIN…ROLLBACK` + **confirmación de Alex antes de aplicar**.
2. **F19 restante (P0)** — CRM, alumnos, contenido, selectores y vistas guardadas sin `tenant_id`.
3. **F13 (P1)** — cerrado en Finanzas (resumen, P&L, cohortes, proyección y socios; este último en #318). Sin revisar loaders de otras áreas.
4. **F04 (P1)** — moneda en el cash canónico; **requiere decidir el proveedor de FX** (MONEY D2).
5. **F08 (P1)** — `evaluarDefinicion` sin consumidores: el diagnóstico sale antes de los gates.
6. F07, F05, F10 parciales; F14, F16, F18, F21, F22, F23 abiertos (ver tabla).

**USER_ACTION de Alex:** F11 (mapeo de setters y asistencias provisionales), F12 (fecha inicial
esperada por fuente) y F33 — comprobar en Integraciones que Meta tiene **cuenta publicitaria
elegida**: tras D10 sin selección no se sincroniza, y sin gasto no hay CAC ni ROAS reales.

**BUSINESS_DECISION:** F04 (FX) y F32 (la tabla de atribución mezcla leads históricos con ventas del
periodo).

**Concurrencia:** el tablero estaba vacío al empezar; la reclamación de Codex sobre estos documentos
era del 28-sep y sin commits posteriores. No se tocó código de otros carriles.

**Nota de entorno:** el script `npm test` usa `--experimental-transform-types`, que **Node 26 ya no
acepta** (la CI usa Node 24). En local con Node 26 se ejecuta la misma suite sin ese flag; el único
fallo conocido es `apify-retry-scenario`.

## ✅ Composer del inbox GHL verificado EN VIVO en producción (2-oct, Freebuff) — PRs #307 + #308

La verificación en vivo del envío de respuestas (petición de Alex, contacto controlado) destapó y
cerró **dos bugs reales del composer** contra la API de GHL, ambos fusionados con CI verde y con
deployment production READY verificado por API de Vercel:

1. **#307 — sin `Content-Type: application/json` GHL ignoraba el body** (404 `Contact id not
given`): `fetch` sin cabecera manda el JSON como `text/plain` y la API lo descarta. `ghlHeaders()`
   añade la cabecera (merge `2560445`).
2. **#308 — el canal Email exige `html`**: con solo `message`, GHL responde 422 `There is no message
or attachments for this message. Skip sending.` Nueva función `cuerpoEnvioGhl()` que construye el
   body con `html` escapado SOLO para Email (merge `2b24e38`, deployment
   `dpl_SjAgDTc6sdXn81yrDcku3tFgbiGm` READY).

**Resultado de la verificación en vivo (2-oct):** envío real por la ruta de producción
(`/api/<slug>/evergreen/setting-ai/conversations/reply`) con sesión de un usuario QA efímero →
**HTTP 200 `{ok:true, messageId}`** y el read-back de la bandeja muestra el mensaje **dentro de la
conversación elegida** (canal email, participante `to***@gmail.com`) como mensaje del equipo
(`from=agente`). Usuario QA borrado después (0 residuos). La sonda reutilizable vive en
`scripts/sonda-inbox-envio.mjs` (list/send/cleanup; nunca imprime secretos ni PII).
**Pendiente de Alex:** confirmar que el correo llegó físicamente a la bandeja del contacto
controlado — la API de GHL ya lo registró en el hilo.

## Censo y ejercicio en vivo de los canales del composer (2-oct tarde, Freebuff) — email ya verificado en #307/#308

Ampliación de la verificación en vivo al resto de canales del composer (SMS, WhatsApp, Instagram,
Facebook). Censo REAL de la bandeja GHL paginando el POST "Cargar más" con la sonda nueva
`scripts/sonda-inbox-canales.mjs` (dedupe por id, corte honesto cuando el snapshot deja de crecer,
nunca imprime PII): **300 de 532 conversaciones únicas** — call=168 · instagram=91 · email=36 ·
webchat=3 · facebook=2 · **sms=0 · whatsapp=0**. Dos límites estructurales de la bandeja (no
bugs): el cap duro de 300 deja 232 conversaciones viejas sin alcanzar nunca (el refresco y la
continuación devuelven siempre las 300 más frescas fusionadas), y "cargadas" se queda en 300
aunque el total declarado sea mayor.

- **Instagram — pipeline íntegro y regla de Meta confirmada**: había 2 hilos de contacto
  controlado (QA) sin mensajes; el envío de prueba atravesó toda la cadena (resolución contra
  snapshot → GHL type IG → Meta) y Meta rechazó con la regla de la ventana de 24 h ("last inbound
  message earlier than 24 hours ago"): sin DM entrante reciente no se puede abrir conversación.
  HTTP 400 legible al composer — comportamiento diseñado, no bug. Cerrar el ciclo exige que el
  contacto controlado escriba primero.
- **SMS y WhatsApp — sin volumen en la location**: 0 conversaciones en las 532 visibles por la
  bandeja; no hay con quién probar el envío real. El cuerpo de esos canales ya está cubierto por
  tests (`cuerpoEnvioGhl`, claves exactas) y la ruta es la misma para todos: solo cambia `typeDe`.
- **Facebook — solo leads reales** (2 conversaciones, ninguna de prueba): no se envía QA a
  desconocidos. Misma ruta que IG (type FB) y mismo riesgo de ventana de 24 h.

Usuario QA limpiado tras el ejercicio (0 residuos). **Pendiente de Alex (decisión, no trabajo de
agente):** crear un contacto controlado de IG que escriba primero — o señalar uno existente con DM
entrante en las últimas 24 h — para cerrar la verificación del DM; decidir si quiere probar
SMS/WhatsApp con un teléfono propio tras conectar esos canales en GHL.

## ✅ Relevo de los carriles codex / Claude Code (2-oct, Freebuff) — «todo lo que les quede»

- **Migración `20260922100000` (prioridad 1 encargada a Claude Code el 25-sep): YA aplicada y
  registrada en producción.** Verificado por SQL el 2-oct: las 9 columnas de `expenses` y los 2
  índices existen y la versión está en `schema_migrations` (hay migraciones aplicadas hasta
  `20261001162712`). Las filas del tablero que la pedían quedan cerradas.
- **Ramas de worktree auditadas una a una — todo su contenido único ya está en `main`:**
  `cf-custom-fields-pr` (= PR #172 fusionada), `docs/consolidacion-y-relevo` (= PR #173 fusionada),
  `docs/handoff-clarity` (nota de estado del 22-sep, absorbida por el handoff actual),
  `fix/f1-raw-events-unique-total` (sustituida por la migración `20260923193000`; el índice TOTAL
  de `raw_events` está verificado en producción y en `main`) y `feat/money-25sep` (PR #225 cerrada
  el 1-oct con verificación punto por punto de que sus 5 unidades están en `main`). **Se dejan en
  disco**: el sandbox actual se cuelga al inspeccionar esos directorios (EPERM) — borrarlas es
  seguro con esta evidencia.
- **`docs/DASHBOARD_AUDIT.md` y `docs/DASHBOARD_CORRECTION_PLAN.md` (auditoría de codex del 25-sep)
  siguen SIN commitear a propósito**: contienen volúmenes e importes reales del tenant y el repo es
  público; su resumen público vive en este documento y sus puntos ya están cerrados por #269/#273
  (cash canónico), #278 y #284. No subirlos sin redactar.
- Basura `route 2.ts` (artefacto de copia de macOS) eliminada del árbol de trabajo.

## Inbox operativo: responder leads + embudo de DM (1-oct, Freebuff) — fusionada #306

Petición de Alex («mejora todo el UX/UI para revisar y escribir a estas personas, todo IG y TikTok
que pasa por GHL, y ver en esa misma área los KPIs del DM funnel»). Tres piezas, todo en la misma
área de Conversaciones:

1. **Composer de respuesta (GHL)**: `enviarMensajeGhl` hace POST `/conversations/messages`
   (doc 2021-07-28) con `typeDe` según el canal de la conversación (instagram→IG, facebook→FB,
   whatsapp→WhatsApp, email→Email, resto→SMS). La ruta `reply` resuelve la conversación CONTRA
   el snapshot del tenant (nada del cliente se confía: ni contactId ni canal) — efecto externo
   irreversible con doble validación. UI: Enter envía, burbuja optimista, error reintentable,
   auto-scroll al enviar. Sin contacto GHL se explica, nunca falla en silencio.
2. **Embudo de DM en las tarjetas**: `respondidas` (el equipo contestó tras el último del lead —
   `respondidoDespuesDelLead` en `lib/instagram/conversation-metrics.ts`, fuente compartida
   IG/GHL) y `conEnlaceAgenda` (señal declarada, nunca cita). Cadena visible conversaciones →
   respondidas → enlace enviado → cita en CRM.
3. **TikTok**: llega como TYPE_TIKTOK, el mapeo genérico ya lo traía; ahora se etiqueta, filtra
   y se declara en el hint de la tarjeta.

5 tests nuevos (`typeDe`, `enviarMensajeGhl`, `respondidoDespuesDelLead`, embudo en resumen).
Fusionada en `16e19df` con CI completo verde a la primera y producción READY **verificada por API
de Vercel con el conector MCP**. La verificación en vivo quedó **CERRADA el 2-oct** (sección «Composer del inbox GHL verificado EN
VIVO» de arriba): envío real confirmado contra GHL en producción.

## Marcas de cita/venta verificada en el inbox (1-oct, Freebuff) — fusionada #305

Petición de Alex («marca visualmente las conversaciones con venta o cita verificada en el CRM»):
los badges "Cita" (verde, CalendarCheck) y "Venta" (brand, DollarSign) aparecen en cada fila de
la bandeja cuando la conversación está enlazada a un contacto con cita/venta en BD. Fuente ÚNICA:
`porConversacion` que **ya devolvía** `/conversations/metrics` para las tarjetas
(`lib/instagram/conversation-metrics.ts` + `lib/ghl/conversaciones-metricas.ts`) — sin segunda
definición de "verificado" ni llamadas nuevas; `null` (sin contacto vinculado) NO es marca.
Helpers puros en `lib/setting-ai/inbox.ts` (`alimentarVerificadas`, `marcaVerificada`) con 2 tests
nuevos. Fusionada en `8c5b9e8`, CI completo verde y producción READY **verificada por API de
Vercel con el conector MCP**. Nota: el primer push de la PR falló `format:check` (el TSX quedó
formateado en el arnés y se devolvió sin devolver — misma lección de #301); corregido en
`b511688`. Sin acciones pendientes.

## Bandeja de GHL paginada incremental ("Cargar más") (1-oct, Freebuff) — fusionada #303

Petición de Alex («prepara el inbox para más de 100 conversaciones»): el listado de
`/conversations/search` se pide por páginas con el cursor oficial `startAfterDate` (doc
2021-07-28, `sortBy=last_message_date&sort=desc`) hasta cubrir el objetivo o agotar el deadline
(20 s) — lo leído se devuelve SIEMPRE con cursor de continuación (nunca una lista vacía
disfrazada ni un "más" que repita página). El cursor (`ghl_conversaciones_cursor` en
`integration_settings`) y la fusión (sin duplicados, lo fresco gana, tope 300, tope en
`cursorMasProfundo` para que un refresco nunca retroceda la bandeja) viven en servidor; el inbox
añade el botón "Cargar más" (spinner, contador "125 de 530", error reintentable) y la ruta un
`POST` de continuación (efecto externo con presupuesto: el GET sirve snapshot y refresca en
`after()`, así un prefetch no gasta páginas). 6 tests nuevos (multi-página, continuación
idempotente, deadline con cursor, página repetida, fusión, cursorMasProfundo). Fusionada en
`4e56ebd` con CI completo verde y producción READY **verificada por API de Vercel con el conector
MCP**. Nota operativa: la concurrencia del CI es global — los pushes en ráfaga de la rama
`audit/mvp-phase0-baseline` (carril plan) cancelaron 3 veces el Smoke E2E; re-lanzado en ventana
estable (3 min sin runs en curso) salió en verde a la primera. Sin acciones pendientes.

## Avatar del inbox con foto real (1-oct, Freebuff) — fusionado #302

Petición de Alex («usa la foto de perfil real del contacto con fallback a iniciales»): GHL trae
`profilePhoto` por conversación en `/conversations/search` y ahora se mapea a `contact_photo_url`
(`null` si no llega o no es string); el componente `Avatar` del inbox la pinta con `onError` que cae
a iniciales y luego al icono del canal. **Nota:** Instagram no expone foto en el pipeline actual
(participants de la Graph API solo username/name, sonda 29-sep) — la foto real llega solo vía GHL;
el Avatar queda genérico por si IG la añade. Fusionado en `1b11a5c` con CI completo verde (Quality
2m22s, Build 2m4s, Smoke E2E 5m32s) y producción READY **verificada por API de Vercel con el
conector MCP** — el token del CLI local en `auth.json` expiró el 30-sep: si toca volver a usar el
script `/tmp/vercel-check.mjs`, primero `vercel login`. Sin acciones pendientes.

## ✅ GHL verificado en producción (29-sep tarde) — el hallazgo de la credencial huérfana era un artefacto local

**Corrección del hallazgo original de esta sección.** La credencial NUNCA estuvo huérfana: el token
descifra con la CONFIG_ENC_KEY de producción y la API de GHL responde (sonda de solo-lectura 29-sep:
HTTP 200, 20 conversaciones de 530 en la location, todas con transcripción). El error de descifrado
del diagnóstico anterior era una contaminación del propio arnés: `vercel env pull` redacta las
variables sensibles del dashboard ("[Sensitive]") y entrecomilla el resto, y la clave maestra se
derivaba del valor ENTRECOMILLADO en vez del limpio — por eso "unable to authenticate data" solo en
local. Además, el snapshot `ghl_conversaciones_snapshot` escrito a las 14:57Z con 20 conversaciones
reales (vinculaciones ghl_contact_id/email incluidas) prueba que la pestaña ya tiró de datos reales
en producción ese mismo día. **Sin acción pendiente para Alex en la credencial.**

**Lo que la verificación en vivo SÍ destapó (fix en el PR de la misma fecha):** la firma real de la
API diverge del mapeo en dos campos — `lastMessageDate` llega como epoch en MILISEGUNDOS (el mapeo
esperaba ISO-8601 → `updated_time` salía siempre vacío) y la llamada perdida llega como
`TYPE_NO_SHOW` (conversación TYPE_PHONE, messageTypes [100]) que se etiquetaba como canal
"no_show". Ahora `aIsoFecha` acepta epoch/ISO y `canalDe` mapea TYPE_NO_SHOW → 'call'.

**Lección para futuros diagnósticos:** los valores de `vercel env pull` NO son literales (redacción
para secretos, comillas para el resto): limpiar SIEMPRE antes de derivaciones criptográficas y
desconfiar de un "indescifrable" que producción no sufre.

## Cierre de sesión GHL (29-sep, Freebuff) — todo fusionado y desplegado

Las 5 unidades de la sesión están fusionadas con CI verde y en producción: #283 (pestaña GHL en
Conversaciones), #292 (GHL en el resumen cross-plataforma), #294 (búsqueda + filtro por canal),
#295 (sonda de verificación en vivo) y #297 (aviso de credenciales indescifrables en Integraciones).
Producción verificada por API de Vercel: deployment READY en `398d1b9` (lo posterior a main son
docs-only con deployment CANCELED por ignoreCommand, por diseño). Home 200; rutas
`/conversations?platform=ghl` e `/integraciones` vivas (401/307 sin sesión). CHANGELOG completo.
`main == origin/main`, tablero sin filas de esta sesión. **Seguimiento:** la verificación en vivo se
cerró el mismo día — el fix de mapeo de la firma real (sección ✅ de arriba) entra en el PR de esa
fecha y no queda ninguna acción pendiente para Alex en GHL.

## Rediseño de Conversaciones como inbox de dos paneles (29-sep noche, Freebuff) — fusionado #301

Petición de Alex («revísala como diseñador UX/UI de plataformas de chat»): Setting AI › Conversaciones
pasa de acordeones a bandeja unificada — lista escaneable con avatar, vista previa del último mensaje
("Tú: …"), tiempo relativo, punto de no-leídos y badge de canal con icono; panel de chat con
separadores Hoy/Ayer, hora por burbuja, equipo a la derecha y auto-scroll. Skeleton de carga, estado
sin-configurar con enlace directo a Integraciones. Lógica pura en `lib/setting-ai/inbox.ts` (+10
tests deterministas). Sin cambios de API ni contrato de datos; Instagram y GHL comparten la UI.
Fusionado en #301 (`b4e1194`) con CI completo verde y producción READY. Nota de diseño: el canal
NO_SHOW de GHL se presenta como "Llamada" (llamada perdida, ver sección ✅ de arriba); si algún día
GHL distingue no-show real de llamada, es un cambio puntual en `canalDe`.

## Estado de entrega — 28-sep-2026

PR [#284](https://github.com/torrealex97-star/Growth-Ops-App/pull/284) **fusionado** en `main`, commit `5b74885`. CI del head `24aa455`: formato, lint, tipos, unitarias/métricas, build, secretos y Smoke E2E **PASS**. La preview omitida de Supabase no equivale a una prueba ejecutada.

El despliegue de producción asociado al merge sigue **PENDING** en la última consulta a GitHub; se observó en cola en Vercel. No afirmar que la web pública contiene estos cambios ni que el flujo de registro se ha probado allí. Un commit posterior de main puede sustituir este despliegue: verificar que incluye `5b74885` y su estado READY antes del smoke.

### Continuación priorizada y criterio de cierre

1. **Producción y cobros**: comprobar despliegue del merge o descendiente; revisar Ventas y campana con sesión existente. Verificar lista, permisos admin/closer y formulario nueva venta/cuota. El alta real no se ejecutó: probar persistencia, idempotencia y comisiones en QA con datos de prueba, nunca registrar ventas ficticias en un tenant real.
2. **Otras fuentes**: Stripe es la única bandeja automática implementada. Confirmar proveedores realmente activos antes de añadir conectores. Transferencias y otras fuentes manuales conservan su flujo; la integración de deuda no demuestra ingesta de cobros.
3. **Cobertura operativa**: completar paginación y aislamiento de ventas/atribución/usuarios en Registro; comprobar más de 1.000 filas y errores de fuente sin convertirlos en cero.
4. **Finanzas**: revisar Cobros, Morosidad y Conciliación. Explicar y conciliar consolidado Stripe + interno frente al libro interno, planes incompletos y comisiones por creación frente a liquidación. No forzar igualdad entre universos distintos.
5. **Atribución y tasas**: revisar periodos, muestra, asignación y cohortes maduras; Show Rate sobre citas resueltas según contrato canónico. Orden obligatorio: definición → fuente → completitud → periodo → madurez → asignación → cálculo → benchmark. Un benchmark nunca prueba por sí solo un error.
6. **Visual/responsive**: verificar dashboards en móvil y escritorio con branding del tenant. Mantener métricas documentadas; no rellenar ausencias con datos ilustrativos. Clientes/retención aplazados por indicación del usuario.

Documentación canónica: `docs/SOURCE_OF_TRUTH.md`, `docs/METRICS.md`, `docs/MONEY.md`. Cash Collected medio de venta nueva representa la primera transacción de esas ventas, no todo el cash del periodo dividido entre ventas nuevas. La consulta de liquidaciones fue solo lectura; no se borraron ni modificaron comisiones. El detalle financiero permanece en la base de datos, no en este repositorio.

Esta actualización documental no reserva archivos para implementación futura. Reclamar el siguiente lote antes de editarlo; no retomar todo el backlog simultáneamente.

## Codex — cobros pendientes en Ventas y campana, 28-sep

Rama `codex/finance-breakdown-donuts` / PR #284, ampliada por petición del usuario. Bandeja de cobros Stripe sincronizados sin referencia interna en Ventas y en notificaciones; closers solo contactos asignados, admin/director pendientes globales del tenant. Lecturas paginadas, identidades ambiguas no asignadas por intuición. Registro humano de venta nueva (producto, plan, total pactado y cuotas restantes) o cobro de venta existente. Importe, moneda, estado y fee se verifican contra Stripe antes de escribir. Reserva existente conserva su estado: completar el producto/plan desde el detalle de venta. Fuentes manuales conservan el registro habitual; no se añadió un conector automático inexistente para seQura/transferencias.

Migración `20260928191947_resolve_payment_inbox.sql` APLICADA mediante Supabase y registrada con esa versión. Función SECURITY INVOKER solo service_role; EXECUTE de anon/authenticated denegado comprobado en BD. No se modificaron ventas/cobros reales. Transacción y candado por pago evitan ventas parciales/doble clic; referencia pi/ch reconocida. Cobro manual similar sin referencia bloquea y exige conciliación. Comisiones usan atribución/generación existentes; fallo queda marcado para revisión.

Validaciones: quality PASS (1.141 unitarias, 3 omitidas; 783 métricas), build PASS, dead-code informativo. `tests/integration/payment-inbox-postgres.mjs` ejecutado contra PGlite aislado: alta, reintento, cuota existente, rollback de plan inválido/cobro manual y permisos. Para repetir, instalar PGlite fuera del repo y pasar `PGLITE_TEST_MODULE` a su módulo ESM. Sin dependencia nueva de producción. Advisor de seguridad no menciona la función nueva.

Verificado local con build optimizado: lista, contador y campana con enlace a Ventas; formulario inline, opciones de venta nueva/cuota y estado sin ventas existentes. El modal inicial bloqueó el renderizador del navegador integrado; sustituido por edición inline, comprobada visualmente sin bloqueo. No se pulsó Guardar sobre pagos reales. CI del head final PASS, incluido Smoke E2E; PR #284 fusionado. Despliegue público pendiente de verificación. El E2E de la revisión anterior del PR fue CANCELADO por concurrencia (no fallo de código).

Servidor local optimizado 127.0.0.1:3100, configuración existente únicamente en memoria. Siguiente: verificar despliegue de producción y ejecutar el smoke indicado arriba. Seguir preguntando por otras fuentes automáticas si el usuario confirma alguna; hoy solo Stripe aporta pagos no registrados en el espejo.

## Codex — gráficos circulares de Finanzas (28-sep)

Rama `codex/finance-breakdown-donuts`. Los tres desgloses de Negocio (cobros por mes de venta, gastos y comisiones por función) reutilizan `FinanceBreakdown`, igual que Finanzas. Fuentes y cálculos intactos. Se conserva la leyenda completa, incluidos ceros, y el estado de ajustes negativos. Corregido el aviso de agrupación: ya no aparece cuando solo se excluyen ceros del anillo.

Quality completo PASS y los tres anillos verificados visualmente en localhost:3100. Servidor local sustituido después por build optimizado, configuración solo en memoria. Incluido en PR #284 fusionado, CI PASS; producción pendiente de verificación. Archivos: `components/os/BusinessFinance.tsx`, `components/finanzas/FinanceCharts.tsx`. Sin datos privados ni cambios de base de datos.

## CODEX — continuación de auditoría, 28-sep

PR de entrega: [#282](https://github.com/torrealex97-star/Growth-Ops-App/pull/282), rama `codex/metrics-audit-continuation`, desde main tras merge #278. Implementación terminada; consultar el PR para el estado de CI/fusión/despliegue. Esta sección documenta el lote y no reserva archivos para trabajo futuro. Ámbito: consulta/diagnóstico/registros de métricas, dashboard principal e índice de Analítica, fuentes/atribución/Colaboradores, resumen de registro de ventas y aclaraciones de Finanzas/Instagram. No hay migraciones ni escrituras de negocio. #278 fusionado, CI completo aprobado y despliegue confirmado en el embudo de producción.

Implementado en esta continuación:

- Analítica general reutiliza `canonicalCash` y `serieCanonicaCash`: primaria Stripe y cobros internos sin duplicar, mismo valor/serie que Negocio. Fallos o truncado de fuentes invalidan métricas dependientes y previsiones; COGS incompleto no se vuelve cero.
- Cash ROAS queda desconocido sin el enlace de pagos a adquisición de pago; no se sustituye por MER. Agendas deduplicadas; tasas de cierre sin cohorte enlazada/madura no se infieren de flujos.
- El motor deja de llamar «sin medir» a métricas que tienen valor pero no tienen objetivo. Índice de KPIs presentado con cobertura/fiabilidad e hipótesis a verificar; ratio cash/facturación no equivale a deuda.
- Atribución abandona los totales históricos mezclados con el periodo: todas las lecturas están aisladas por tenant y paginadas; identidades se consolidan preservando las atribuciones de sus duplicados. Citas, ventas, first/last touch y calidad corresponden al ámbito temporal indicado. Reservas excluidas. Se conserva el test de seguridad del RPC existente y se prueba el aislamiento de las nuevas lecturas.
- `ghl`/`ghl_import` por sí solos no son canales publicitarios; si existe UTM válida se conserva. La cobertura usa Facturación, no Revenue.
- Colaboradores pagina fuentes de KPI, consolida agendas y evita contar dos veces el mismo contacto. Comisión por creación distinta de liquidación explícita; cobros de ventas del periodo no se llaman facturación.
- Dashboard principal consolida leads/agendas y cuenta canceladas dentro de agendas, como Negocio. Muestra actividad sin conversiones de cohortes no enlazadas; tabla por fuente con el mismo periodo. Facturación/inversión y CAC global se identifican sin llamarlos ROAS atribuible.
- Analítica usa los presets compartidos (mes/trimestre/año naturales y ventanas móviles inclusivas), con fechas visibles. La previsión y series observadas terminan en hoy; no usan relleno futuro ni proyectan más allá del periodo. El aviso de atribución diferencia registro histórico de cobertura publicitaria del periodo.
- Registro de ventas excluye reservas abiertas de su resumen, conservándolas en la tabla operativa; origen registrado no se presenta como prueba de atribución.
- Resumen financiero identifica el anillo del libro interno. Proyección vacía declara dependencia de planes completos. Instagram distingue alcance acumulado por pieza de personas únicas.

Verificado con sesión local: Atribución y Negocio coinciden en leads/agendas/ventas/facturación; Analítica general y Negocio coinciden en cash consolidado. Colaboradores carga sus ventas/cobros/comisiones; cohortes recientes muestran En maduración sin semáforos de rendimiento. Se detectaron y corrigieron durante esa revisión el falso «sin medir» por falta de objetivo y las importaciones contadas como atribución; ambos ajustes confirmados en navegador. La revisión de periodos detectó además que Analítica cortaba Este mes en hoy, a diferencia del resto de vistas; corregido con el helper compartido.

Quality (formato/lint/tipos/unitarias) y suite de métricas final PASS: 1.136 unitarias, 3 omitidas y 783 métricas. Build final PASS, incluida previsión. Validación visual final: la previsión usa solo días observados y termina en el cierre del periodo. Dead-code informativo ejecutado. Sin datos de tenants en fixtures/docs.

Entrega condicionada a CI/preview de #282. Responsive pendiente (intento de viewport de herramienta no confirmó tamaño efectivo, no contarlo como validación móvil). Datos que no deben inventarse: Cash ROAS atribuible, conversiones de cohorte madura, planes de deuda completos, clientes/retención y desglose por closer del resumen. La cobertura no autoriza modificar registros para forzar igualdad. Dashboard, periodos y registro confirmados en el build final: recuentos coherentes y reservas excluidas del resumen. Cobros inspeccionado: tabla del libro interno, sin total consolidado; pendiente aclarar el subtítulo «todos los pagos» y cobertura de lectura. Conciliación inspeccionada: tabla vacía de resultados de cotejo, no demuestra que todos los cobros estén conciliados; no se pulsó Cotejar ni se importaron datos.

### Siguiente lote, por prioridad

1. **Cobertura de lecturas operativas**: `ventas/registro` aún usa consulta sin paginación para ventas/atribución y listado de usuarios sujeto a RLS sin join tenant_members. Aplicar el patrón paginado y aislamiento ya validado; revisar error de atribución, estado obsoleto tras fallo y tests con más de 1.000 filas. Dashboard principal usa techo con detección; validar el límite real del servidor, no asumir que range amplía PostgREST.
2. **Show Rate y diagnóstico**: conservar definición canónica sobre citas resueltas y mostrar su muestra/cobertura junto al porcentaje. No equipararlo a asistencias/total agendas de Negocio. Auditar recomendación de escalado y semáforos contra completitud, madurez y asignación antes de benchmarks; no afirmar causalidad.
3. **Finanzas**: inspeccionar Cobros y Morosidad, cobertura de planes/ingesta y estado vacío de Conciliación. Contrastar consolidado Stripe+interno con libro interno mediante conciliación por pago/venta; no forzar iguales fuentes de distinta cobertura. Diferenciar comisiones por creación/liquidación y gastos, sin modificar registros.
4. **Adquisición**: fuente de registro distinta de canal; completar verificación de filtros de pago/campaña, formularios y calidad. Cash ROAS necesita enlace verificable pago→venta→canal; no sustituirlo por MER. Revisar todas las series y paginación en pestañas secundarias de Instagram.
5. **Visual y responsive**: repetir matriz completa con rango idéntico, móvil real confirmado y estados vacíos/fallo; registrar pantalla, fuente y resultado, sin datos privados. Clientes/retención sigue aplazado por el usuario. Desglose de closer requiere fuente enlazada, no filas inventadas.

Servidor local configurado con credencial de servidor existente comprobada contra el proyecto actual, solo en 127.0.0.1:3100; credenciales solo en memoria del proceso, nunca en archivos del worktree ni navegador. Esta configuración permite verificar APIs antes bloqueadas por configuración local. No imprimir variables ni payloads.

## Relevo prioritario — auditoría transversal de dashboards, 28-sep cierre

El usuario solicita subir y fusionar lo validado y continuar el resto con otro agente. Rama `codex/dashboard-consistency`, PR #278. Leer primero esta sección y `docs/DASHBOARD_VISUAL_AUDIT.md`; los párrafos históricos posteriores no certifican el estado actual. No cambiar datos de negocio ni usar «Ver como».

### Correcciones de este lote

- Ventas/Ranking/Actividad: consultas por tenant, estados de error, reservas excluidas mediante contrato existente; agendas canónicas. Embudo muestra actividad independiente, no conversiones de personas no enlazadas. Ofertas explícitamente declaradas.
- Tendencias: total del periodo completo, comparación solo con periodo anterior explícito; eliminado cálculo que partía la serie en dos. Ejes monetarios más anchos y variaciones neutrales.
- Meta: no sumar alcance único entre días/campañas; sin comparación inventada. Funnels reutiliza recuentos CRM canónicos y bloquea conversiones/pérdidas no demostrables.
- Cohortes financieras: ventanas inmaduras sin porcentaje definitivo; excluidos cobros de ventas no elegibles y futuros. VSL sin muestra no presenta tasas cero ni diagnóstico de caídas.
- P&L: nombres y alcance del libro interno explícitos, resultado con signo. Gastos registrados diferenciados del total P&L. Colaboradores distingue cobros de facturación, excluye reservas y respeta signo de ajustes de comisión.
- E2E actualizado al selector conjunto Facturación/Cash Collected y sección Asistencia; no se elimina cobertura de interacción/móvil.

### Plan pendiente, en orden

1. **Verificación del cierre:** consultar PR #278 y SHA actual; confirmar Quality, Build, Smoke E2E y despliegue. No usar verde de un SHA anterior. Si no está fusionado, resolver checks antes de merge. No asumir que producción ya cambió.
2. **Analítica general (prioridad alta):** `components/metrics/PanelGrowth.tsx`, `lib/metrics/consulta.ts`, `agregados.ts`, API `evergreen/metricas/brief`. Se observó Health máximo con cobertura insuficiente, denominadores contradictorios de métricas disponibles y cash del libro interno etiquetado como consolidado. Unificar con reconciliación canónica y bloquear conclusiones si falta fuente, periodo, madurez o población. Cash ROAS requiere atribución real: no dividir todos los cobros entre gasto publicitario. Añadir regresiones de fuentes incompletas, reservas, cero frente a desconocido y cobros de ventas anteriores.
3. **Atribución (NO incluida en este lote):** conserva implementación previa. Mezcla totales históricos con agendas del periodo; RPC debe seguir aislando tenant. Rediseñar consulta autorizada/paginada con mismo periodo, exclusión de reservas, deduplicación y distinción fuente de ingesta/canal. Conservar prueba `tests/atribucion-aislamiento.test.mjs`; adaptar al nuevo contrato solo demostrando aislamiento equivalente. Un borrador descartado está en `/tmp/growthops-attribution-pending.patch` de esta máquina; es referencia incompleta, NO aplicar sin revisión. Primer/último toque y calidad necesitan alcance temporal explícito.
4. **Colaboradores y comisiones:** completar paginación/detección de truncado, deduplicación de contactos/citas. Explicar comisión por fecha de creación frente a periodo de liquidación/P&L; no reasignar roles ni forzar igualdad entre poblaciones distintas. Validar devoluciones/ajustes negativos.
5. **Finanzas:** aclarar origen de cobros del libro interno frente a consolidado en resumen. Proyección/morosidad sin planes no prueban inexistencia de deuda: mostrar cobertura. Verificar desglose de comisiones por tipo, gasto publicitario sin duplicar, primer cobro de venta nueva y cuotas de ventas anteriores. Cash Collected medio sigue siendo SOLO primera transacción de ventas nuevas (corrección previa `05c304d`).
6. **Revisión visual después del build/despliegue:** Unit Economics, Embudo, Ranking, Actividad, Funnels, Marketing/Meta, Atribución, Colaboradores, VSL, resumen/P&L/cohortes/proyección/morosidad/gastos/comisiones. Escritorio y móvil 390 px; probar selector, periodo, granularidad, filtros, tooltip, errores y vacíos. Esta sesión inspeccionó pantallas anteriores al último lote; aún NO certifica cada pantalla corregida.
7. **Instagram y resto:** alcance agregado de reels no es personas únicas; aclarar periodo y etiquetas. Completar revisión de ventas/registro, cobros/conciliación y dashboard principal. Contenido editorial vacío se verificó; no necesita métricas ficticias. Clientes se mantiene pendiente de definición del usuario.

### Entorno y criterios de aceptación

Checkout local `/tmp/growthops-dashboard-consistency`, puerto 3100. Runtime Node en caché Codex. Solo variables públicas de Supabase en servidor local; endpoints que requieren credencial privilegiada pueden fallar localmente. Revisar esos endpoints en preview/producción autenticada; NO inyectar secretos en logs/docs. No hay cambios de BD/migraciones en este lote.

Mismo tenant, periodo, zona horaria, población y fuente deben dar mismo KPI en todas las vistas. Fuentes fallidas/truncadas son desconocidas, no cero. No comparar poblaciones distintas como conversiones. Diagnóstico obligatorio: definición → fuente → completitud → periodo → madurez → asignación → cálculo → benchmark. No publicar cifras reales ni nombres de clientes en este repositorio público. Usar fixtures sintéticos.

Validación local del lote final: quality PASS (1.135 unitarias, 3 omitidas y 778 métricas); dead-code informativo ejecutado. Build local PASS antes del último ajuste de paginación del embudo. Verificación autenticada detectó lectura truncada; se sustituyó por fetchAllRows con orden estable. La causa adicional era users.tenant_id inexistente; Embudo/Ranking/Actividad ahora filtran usuarios mediante tenant_members!inner, como el dashboard principal. Quality repetida PASS después del ajuste. El build/Smoke definitivo debe pasar en CI. CI del SHA subido debe confirmarse en el PR antes de fusionar. Smoke anterior fallaba por selector antiguo, no por autenticación: actualizado, pendiente resultado del nuevo CI. No declarar la auditoría completa.

## ✅ Producción desbloqueada: builds de Vercel vuelven a desplegar + logo de la marca anterior 404 (PR #280, 28-sep tarde)

**Diagnóstico (5× `BUILD_EXCEEDED_MAXIMUM_TIME`, 10:37Z-15:16Z):** los builds de Vercel expiraban
en la fase «Linting and checking validity of types» (el compile de Next acababa en 3,2 min):
ESLint 9 (#262) + Tailwind 4 (#263) dispararon la carga de tipos que en CI exige 6 GB de heap, y
la instancia de build de Hobby no llega. **Producción estuvo congelada desde 06:26Z** (f18e336):
todo el trabajo del día (PRs #271-#277) seguía fuera.

**Fix (`44dcecc`):** `next.config.js` salta typecheck/eslint SOLO en la build de Vercel
(`process.env.VERCEL`); CI de GitHub sigue siendo el gate de tipos/lint de cada SHA (4 jobs, 6 GB).
**Resultado verificado en producción:** el deployment de `44dcecc` pasó a READY en **~7 minutos**
(los builds pre-fix seguían expirando a los ~45-50 min — `d07bb45` murió exactamente igual mientras
el fix esperaba cola: control experimental involuntario).

Verificación en vivo tras el despliegue: el logo de la marca anterior → **404** (borrado desplegado;
la marca anterior ya no queda accesible públicamente), home 200, hero.mp4 825.608 bytes y poster
WebP 17.598 con etags = MD5 del repo, PNG viejo 404, HTML de la home sin ninguna referencia a la
marca anterior. Riesgo asumido declarado: un push directo a main sin PR desplegaría sin typecheck (no
existe tal workflow hoy; si aparece, retirar el flag).

Nota: **ojo con la sección siguiente** («Dashboard WDC… deployment pendiente») — su pendiente de
despliegue quedó resuelto por este mismo deployment (`44dcecc` es descendiente de esos commits).

## CODEX — consistencia y rediseño de dashboards (28-sep, en curso)

Ampliación activa: auditoría visual de todos los dashboards departamentales y contraste con contratos existentes. Reclama `app/[tenant]/analitica/*`, `components/os/TrendChart.tsx`, sus tests y documentación; misma rama/PR. Amplía reclamación a `components/os/MetaAds*`, `lib/meta/funnels.ts`, VSL (solo estados sin muestra), cohortes financieras y etiquetas P&L; correcciones de madurez y presentación sin escrituras de negocio. Incluye `lib/funnels/{queries,compute,types}.ts` y página Funnels para reutilizar recuentos canónicos del CRM y bloquear conversiones no enlazadas. Reclama también Atribución y Colaboradores (lecturas/etiquetas/KPI) para exclusión canónica de reservas, periodo explícito y fuentes completas. Primera discrepancia reproducida: embudo comercial cuenta reservas y ofertas de poblaciones distintas; tendencia parte el periodo por la mitad sin fuente anterior explícita. No modificar datos persistentes. Inventario y evidencia se registran en DASHBOARD_AUDIT.md.

Corrección tras localizar `docs/SOURCE_OF_TRUTH.md`: se retiró íntegramente el intento no validado de redefinir adquisición. Lote actual se ciñe a `METRICS.md` §1/2/6 y MONEY D8: CAC por contactos únicos (no primeras compras), ventas activas/partial_refund, reservas excluidas de series; IA reutiliza SOURCE_REGISTRY. Nombres corregidos en dashboard, gráficos, pagos, gestoría y alta de cobro; se identifica libro interno bruto sin confundirlo con caja consolidada. No modifica datos ni decisiones A3. Quality final PASS (1133 unitarias, 3 omitidas; 765 métricas), cuatro nuevas de paridad contractual. Build PASS; smoke local confirma las etiquetas, servidor activo en 3100. Dead-code ejecutado como informe informativo. Coherencia global NO certificada: siguen discrepancias documentadas entre registros de caja, cohortes de tasas y documentación histórica.

Ampliación solicitada: coherencia transversal de términos y cálculos KPI en toda la app. Auditoría en `DASHBOARD_AUDIT.md`, sección revisión transversal 28-sep. Reclama revisión de registros `lib/metrics/registro.ts`, `lib/ai/metrics/registry.ts`, agregadores y consumidores de métricas; no aplicar cambios de contrato financiero ni CAC hasta resolver las definiciones contradictorias. La revisión visual anterior NO certifica coherencia global.

Terminología corregida a petición del usuario: Facturación (precio pactado) y Cash Collected (canonicalCash.net), también en selectores, evolución y tabla comercial. Finanzas muestra Facturación, Cash Collected y Devoluciones; elimina el KPI bruto redundante. No modifica fórmulas, fechas ni fuentes. Quality y build PASS. Producción pendiente.

Revisión solicitada con `.agents/skills/data-visualization-pro/SKILL.md`: conserva composición aprobada, añade tabla desplegable de valores a cada tendencia (incluye ausencia explícita), ajusta conectores y skeleton del embudo compacto a su altura y respeta movimiento reducido. Quality PASS (1133 unitarias, 3 skip; 761 métricas) y build PASS. No cambia cálculos ni fuentes. Verificado en navegador local: tabla desplegable con valores, embudo conectado en escritorio (1536 px) y composición móvil (390 px); viewport restaurado. Producción pendiente.

Rama `codex/dashboard-consistency`, base inicial `16d484c`; integrado main `d07bb45`. Rediseño visual aprobado por el usuario: resumen de negocio y bloques Marketing, Operación comercial, Ventas, Finanzas y Clientes; selectores de métricas y datos reales, sin cifras de maqueta. Reclama también components/os/DepartmentDashboard.tsx. Reclama unit-economics, resumen financiero, componentes KPI/funnel y acceso VSL con sus pruebas. Alcance: error VSL, periodo/población de embudos, trazabilidad de cash y señales KPI neutrales. No modifica datos financieros ni migraciones. Checkout aislado; WIP de navegación ajeno preservado.

Ajuste visual tras comparación con la maqueta aprobada: KPIs compactos específicos de esta vista, acento de marca en selectores/gráficas, cabeceras y notas compactas, barra segmentada de estados, funnel comercial de tres etapas con indicadores laterales, tabla de closer y matriz de cohortes con estado sin datos explícito. No inventa tasas ni clientes. Verificado con sesión local en escritorio (1536 px) y móvil (390 px, main.scrollWidth == clientWidth); restaurado viewport normal. Pendiente completar fuentes del desglose por closer/cohortes y comprobación de producción; no afirmar paridad de datos con los ejemplos.

Rediseño aplicado en código (verificación autenticada inicial realizada): cabecera de negocio con seis indicadores; evolución con selector; bloques Marketing, Operación comercial, Ventas, Finanzas y Clientes; barras por canal y estado, funnel existente y desglose de fuentes de cash. Mantiene marca/tipografía y cálculos canónicos. Métricas de la maqueta no cargadas por esta página (gastos, vencimientos, retención, primer contacto) no se inventan: acceso al detalle o estado explícito. Controles nativos con foco y aria-pressed; gráficos sin animación de geometría. Revisión React realizada. Tests estáticos adaptados al nuevo layout y smoke E2E de selectores/agrupación/móvil añadido (ejecución pendiente). Quality local PASS: 1133 unit + 761 métricas, 3 skips. Build local PASS; dead-code informativo ejecutado. Build servido en puerto 3100. Revisión local autenticada: se reprodujo RangeError de moneda al pintar ejes (Recharts pasa índice como segundo argumento); corregido envolviendo tickFormatter con un único valor numérico. Pantalla y cambio Facturación/Cobrado y Día/Semana verificados en navegador. No publicado en producción; revisión móvil y E2E completos aún pendientes.

Implementado: ambos embudos leen el mismo agregado del periodo; asistencia por estado confirmado y reservas excluidas mediante cuentaComoVenta. Sin conversiones de cohorte inferidas de totales independientes. LTV:CAC descriptivo, variaciones de gasto neutrales. Resumen separa cobros registrados brutos de consolidado Stripe/interno y expone diferencia sin tocar P&L ni crear cobros. Tests de periodo, reservas, asistencia y aislamiento de consultas.

VSL: POSTGRES_URL ausente en runtime. Tras autorización y acceso al Dashboard, credencial validada con el pooler oficial (conexión SQL y tablas VSL correctas); restaurada como secreto de producción en Vercel por stdin, sin mostrarla ni guardarla en temporales. Falta activación y comprobación HTTP: despliegues bloqueados en cola tras un build prolongado. Se canceló exclusivamente nuestro redespliegue del código antiguo al aparecer nuevo main; el despliegue Git de main posterior a la restauración debe recoger la variable. No afirmar VSL reparado hasta verificar la pantalla y endpoints.

PR #278, commit de código 97094a3. Validación: quality local PASS (1133 unit, 3 skips; 757 métricas); build local y CI PASS, quality CI y secretos PASS. Smoke E2E: 10 PASS, contrato adjunto agota 20 s con carga en curso; reintento del job solicitado, sin modificar pruebas. Preview en cola. Verificación visual pendiente. Nuevo main c28327f revisado: cambios en dashboard principal, sin sobrescribirlos. Siguiente: revisar E2E reintentado, desbloquear/verificar despliegue Git y VSL, luego integrar PR y comprobar pantallas. No fusionada.

### Punto de relevo solicitado por el usuario

Trabajo preservado en PR #278 y rama `codex/dashboard-consistency`; sin fusionar ni afirmar despliegue. El usuario pide pasar a otras tareas mientras queda este seguimiento pendiente. No repetir la recuperación de credenciales ni modificar datos para cuadrar métricas.

- **Validaciones por commit:** los resultados anteriores corresponden al código `97094a3`. Los commits posteriores solo actualizan/formatean este relevo. En la última consulta del head `aa59553`, Vercel seguía pendiente y no se mostraba una nueva ejecución de Quality/E2E; no confundir los resultados anteriores con validación del head actual.
- **VSL:** configuración restaurada y conexión SQL probada; pantalla y endpoints de producción todavía NO verificados. No volver a pedir la credencial ni guardarla en archivos. Primero comprobar si el despliegue Git posterior a la restauración ya terminó.
- **Al retomar:** leer main y reclamaciones nuevas; comprobar el SHA del despliegue activo y la cola de Vercel; validar VSL con sesión existente (sin «Ver como»); revisar el fallo/reintento E2E de contratos; actualizar la rama desde main sin sobrescribir trabajo ajeno; integrar solo tras checks relevantes y verificar Unit Economics y resumen financiero.
- **Criterio de cierre:** VSL carga sin error de conexión, PR integrada con checks aprobados, métricas del periodo coherentes y distinción de fuentes de cash visible en producción. Mantener el orden diagnóstico de KPI del usuario: definición, fuente, completitud, periodo, maturity, asignación, cálculo y finalmente benchmark.

## ⏳ Dashboard WDC alineado con el filtro temporal — código en `main`, deployment pendiente (28-sep tarde)

**No repetir el desarrollo.** Los cambios están publicados directamente en `main` en los commits
`c28327f` y `d07bb45`:

- El bloque financiero de `/[tenant]/dashboard` usa todo el rango seleccionado, no solo el primer
  mes. La facturación se fecha por `sale_date` y el cash por `collected_at` (MONEY D1), incluyendo
  cobros del periodo correspondientes a ventas anteriores.
- La gráfica «Facturación vs cash cobrado» usa exactamente el filtro global: detalle diario hasta
  45 días y mensual para rangos mayores. Ya no está fijada a «últimos 6 meses».
- Analítica/Métricas generales reutiliza las series canónicas de `/metricas/brief`; no se creó una
  segunda fórmula ni otra consulta financiera.
- Con un único producto activo, la cuarta KPI muestra **Cash collected medio** por venta cobrada.
  Con varios productos muestra **Ticket medio por cliente**, agrupando varias ventas del mismo
  contacto (una venta sin contacto cuenta como cliente independiente).
- Administradores/directores no ven las tarjetas de comisión personal en la vista agregada. Al
  seleccionar una persona sí aparecen con su nombre; closers, setters y colaboradores conservan
  su resumen propio.
- El estado vacío de «Objetivos de empresa» ofrece a liderazgo un enlace a
  `/[tenant]/kpi/templates?tab=objetivos`; esa URL abre directamente la pestaña Objetivos.
- Regresión añadida en `tests/metrics/dashboard-period-finance.test.mjs` (4 casos).

**Validación ejecutada antes del push:** format PASS, lint PASS con avisos preexistentes,
typecheck PASS, `test:metrics` 756/756 PASS y build real de producción PASS. La suite general
equivalente dio 1.130 PASS, 3 SKIP y 1 fallo preexistente de compatibilidad del arnés con Node 26
(`apify-retry-scenario`: parameter properties de TypeScript); no está relacionado con este cambio.

**Único pendiente:** comprobar el deployment y hacer smoke autenticado cuando Vercel libere la
cola. Deployment esperado:
`https://growthops-preview-3003-dp26vx2di-app-b1af.vercel.app` (`production`, estado `Queued` al
cerrar esta sesión). `https://app.scalixsystems.com` seguía apuntando al deployment READY de unas
8 horas antes, por lo que todavía no mostraba estos cambios. No lanzar otro deploy duplicado ni
cancelar los trabajos en cola sin identificar primero sus commits; Claude Code también estaba
publicando. Comandos de continuación:

```bash
vercel inspect https://growthops-preview-3003-dp26vx2di-app-b1af.vercel.app --wait --timeout 5m
vercel inspect https://app.scalixsystems.com
```

Cuando el deployment quede READY, verificar en WDC Dashboard: cambio de rango, totales y gráfica
coherentes, nombre de la cuarta KPI según número de productos, ausencia de comisiones en vista
admin agregada, enlace de objetivos y gráfica financiera dentro de Analítica/Métricas generales.

## 📋 Documento de decisiones para Alex: `docs/DECISIONES-PENDIENTES-ALEX.md` (28-sep tarde)

Las 3 decisiones que bloquean el resto de la auditoría FASE A (A5 clawback/refunds acumulados,
doble firma concurrente, onboarding de alumno sin outbox) con estado real verificado hoy, opciones
A/B/C, recomendación y coste estimado. Esperando la respuesta de Alex en formato
«A5: X · Firma: X · Onboarding: X».

## ✅ Último P1 de crons cerrado: presupuesto real del sync de pagos Stripe (PR #277, 28-sep tarde)

El deadline del sync de pagos Stripe (30 s cron / 45 s manual) **solo gobernaba la paginación**
dentro de `stripeList`. Después venían, sin presupuesto alguno: (1) el bucle de fees —una llamada
`charges/:id?expand[]=balance_transaction` POR PAGO, secuencial, cada una con timeout de hasta
20 s— y (2) el upsert al final. **Worst-case medido con mock: 2.000 pagos = 20 páginas + hasta
2.000 llamadas de fee ≈ 400 s solo de fees** (>6× el maxDuration=60 de Vercel): la función moría
sin escribir la página leída y el reintento empezaba de cero. Arreglado en
`lib/finance/stripeFees.ts` + `lib/finance/stripePaymentsSync.ts`:

- **Bucle de fees deadline-aware** (`fetchStripeFeesForChargeIds`): consulta el reloj antes de
  cada llamada con margen de 5 s para responder; tope duro de 200 fees por turno.
- **Upsert garantizado antes del corte**: el dinero de la página leída se persiste SIEMPRE;
  el reintento nunca empieza de cero.
- **Corte honesto**: `truncated || deadlineReached` y `fees_pendientes` en el detail del run
  (cron y ruta manual).
- **Fee bueno no se pisa con NULL**: si la lectura falla o el presupuesto se agotó, la clave
  `stripe_fee` se omite del payload → PostgREST no toca la columna en el conflicto (conserva el
  fee del espejo); filas nuevas quedan NULL con el fallback del motor (comportamiento declarado).
- **Fee inmutable no se re-pide**: una lectura previa del espejo (`stripe_fee IS NOT NULL`)
  ahorra el bucle entero cuando no hay pagos nuevos (caso común): 0 llamadas de fee.

Tests: `tests/stripe-fees-deadline.test.mjs` (7 con mock de Stripe: reloj, corte parcial que
no pierde el dinero, conservación de fee, NULL honesto, cero re-lecturas, guardas estáticas).

## ✅ Documentación de lecciones y deudas actualizada (28-sep tarde, Freebuff/Buffy — petición de Alex)

Cierre de la petición «actualiza todos los md con las lecciones y deudas». **Solo docs/markdown;
sin código.** Qué cambió:

- **`AGENTS.md`** — nueva sección «Reglas de código aprendidas a golpes (26–28-sep, auditoría
  FASE A)»: helpers UTC de fechas solo-día (`plan-cuotas.ts`), `{ error }` de supabase-js SIEMPRE
  (incluido el gotcha TS de filtrar unión types), claim atómico antes de efectos externos
  irreversibles, presupuesto de cron ≪ `maxDuration` + esqueletos antes del bucle, consumir los
  booleanos de helpers de escritura, error de carga ≠ estado vacío en UI, resets de formularios
  comparando valores, clases Tailwind solo de la escala existente y tests `.mjs` sin sintaxis TS.
- **`PENDIENTES.md`** — 🧱 Deuda técnica con 6 entradas nuevas: firmas concurrentes sin CAS
  (requiere decisión del responsable de contratos), onboarding de alumno sin outbox (carril F1),
  webhook GHL no-objeto (carril F1), refunds acumulados + clawback (A5 de Alex), semántica refunds
  `pending`/`rejected` en cash canónico (la deuda de los globs que la arrastraba la cerró en
  paralelo la PR #274). «Hecho recientemente» con el cierre de la FASE A (26–28-sep).
- **`CAPABILITIES.md`** — postdata 28-sep: la tabla NO se re-mide; lista lo resuelto con evidencia
  (10 hallazgos, PRs #236–#273) y los abiertos con su bloqueo real.
- **`CHANGELOG.md`** — entradas 26–28-sep: #269, #270, #271, #272, #273, reglas de AGENTS.md y
  escalado de dependencias del carril Claude Code (#261/#262/#263).

Validación: markdown puro — `prettier --check` en verde; el `paths-ignore` solo exime los pushes
a `main`, NO las PRs: esta pasó CI completo (4 jobs en verde).
Abiertos para Alex (decisión, no trabajo de agentes): A5 clawback/refunds, semántica de doble
firma, y los dos del carril F1 (onboarding outbox, webhook no-objeto) pendientes de coordinación.

## ✅ Bugs sin decisión de Alex cerrados: SeQura fail-closed + cash canónico verificado (PR #273, mergeada 28-sep tarde)

**MERGEADA** (squash `8586ebb` en `main`). CI verde completo (Quality 2m15s, gitleaks, Build 3m5s,
Smoke E2E 5m17s). Quality gate local en arnés: unit 1085/1089 (1 fallo = apify-retry-scenario,
conocido de node 26) y metrics 754/754.

- **SeQura (P2, «un hueco no es un cero»):** `searchAllOrders` asignaba `total=0` ante un listado
  sin `of N total` legible y `syncDelinquents` marcaba 'recuperado' a TODOS los morosos ausentes.
  Ahora listado ilegible o página corta vs total anunciado LANZA (`SequraApiError`), el run del
  cron falla y reintenta (sync idempotente por upsert); la salida vacía válida sigue pasando.
  `marcarRecuperados` extraída como función pura: lectura fallida no colapsa a `[]` y el update
  de 'recuperado' fallido propaga (antes `if (!error) recovered++` se lo tragaba).
- **Cash canónico (P1 parcial):** `canonicalCash` y `serieCanonicaCash` ya filtraban refunds a
  'processed' pero sin test (la serie ni siquiera tenía cobertura): 5 casos nuevos de regresión
  lo dejan verificado, paridad con `repNetCash` desde #269.
- **Deuda cerrada (PR #274, mergeada):** los 3 ficheros de `tests/canonical/` (que no encajaban en
  los globs de `npm test` ni `test:metrics` — no se ejecutaban en CI desde que se crearon) se
  reubicaron a `tests/`: la suite pasó de 1089 a 1127 tests y la capa canónica ya es red real.
- **Siguen abiertos SOLO los que requieren decisión de Alex/carriles ajenos:** clawback y refunds
  acumulados (A5), semántica de doble firma concurrente (responsable de contratos) y onboarding de
  alumno sin outbox (coordinación con carril F1 para el GHL webhook). **El Stripe fees/upsert P1
  quedó cerrado en PR #275 (sección de arriba).**

## Auditoría estática FASE A (26-sep) — estado al 28-sep (tarde)

**Qué es:** consolidación del informe de auditoría estática del 26-sep (inspección de código, sin
reproducción HTTP/DB ni acceso a producción). Al 28-sep **10 de los hallazgos abiertos están
resueltos y fusionados** (PRs #269/#270/#272/#273, CI verde completo en cada una); quedan los que
requieren decisión de negocio (detalle en la sección de arriba).

### Resueltos en `main` — informe original + tandas del 28-sep

- Informe original (PRs #236, #238, #239, #240, #244, #245, #249, #256, #259, #260; además `my-status` y `BusinessContextCard`): disputed ≠ cash; PATCH collections→cuota; approve-review recuperable; tools IA y detectores sin fabricar ceros/anomalías; historial del agente; crons monthly/reminders fail-ruidoso; allowlist de complete-reservation; sales/delete compensable; proyección con guards; webhook GHL con writes verificados; my-status propagando error; BusinessContextCard con try/finally.
- **#269 (tanda dinero):** el alta de venta consume el booleano de `recordCollection` (estado parcial, contrato de acceso bloqueado si el cobro falló, toast honesto); `repNetCash` solo resta refunds `processed`; `collections/record` fail-ruidoso si el count previo falla (no reenvía `venta.registrada`); `appointments/create` manual valida que el contacto es del tenant.
- **#270 (efectos externos):** cron Reels con presupuesto real (45 s) y esqueletos persistidos ANTES del bucle (si el runtime corta, nada se pierde); backfill de YouTube con claim atómico `pending→uploading` y espejo post-upload verificado (sin re-publicaciones).
- **#272 (UX/estados):** home con error explícito + reintento (no «cero subcuentas»); Setting AI tolera storage no disponible; devoluciones y follow-ups sin loaders eternos; ContactForm resincroniza por VALORES al deshacer; P&L, cohortes, proyección y gestoría declaran la fuente ilegible en vez de pintar sumas parciales.

### Abiertos — dinero y estados

- **P1 — clawback y refunds acumulados.** `refunds/create` no consulta refunds previos (dos parciales válidos pueden superar lo cobrado) y no tiene idempotency key; `calculateNegativeCommissionsForRefund` limita cada fila contra SU positiva, no el total del participante. **Requiere la decisión A5 de Alex** antes de tocar.
- **P1 — los tramos descuentan refunds no `processed`… parcialmente resuelto:** `repNetCash` ya filtra (PR #269), pero el cash canónico (`lib/canonical/cash.ts`) debe reverificarse contra refunds en `pending`/`rejected` cuando existan filas en esos estados.

### Abiertos — crons e integraciones

- **P2 — SeQura puede cerrar morosos con un listado ilegible o truncado** (`searchAllOrders` asigna `total=0` si no matchea `of N total`). Tests: salida vacía válida vs truncada, >100 pedidos.
- **P2 — webhook GHL: `JSON.parse` válido pero no-objeto lanza 500 antes de guardar el sobre.** Carril F1: coordinar. Test: cuerpo `null`/`[]`.

### Abiertos — aislamiento y contratos (requieren decisión/QA de firmas)

- **P1 — dos firmas concurrentes con el mismo token pueden pisar PDF/hash:** el UPDATE final no condiciona por el estado leído (sin CAS) y el storage sube con `upsert: true`; en firma de alumno el evento a GHL se emite antes del UPDATE. La propia auditoría condiciona el fix a decidir la semántica ante doble submit con el responsable de contratos (impacto jurídico/financiero).
- **P2 — onboarding de alumno sin outbox:** fallo de GHL → contrato firmado con `accesos_enviados_at: null` pero sin reintento automático (409 impide volver a firmar); fallo del UPDATE tras GHL aceptado → evento repetible sin dedupe visible.

**Cobertura y límites:** sin P0 identificado; siguen abiertos el barrido de escrituras restantes, el
contraste tipos↔esquema vivo, la RLS efectiva y el smoke E2E autenticado. Todo hallazgo sigue
siendo **estático hasta reproducirse** con mocks/QA.

## ✅ Assets hero en producción verificados (28-sep mañana, Freebuff/Buffy)

Cierre del pendiente de la noche del 27-sep («falta verificar el deployment que sirva los assets
nuevos»). Producción ya los sirve desde el deployment production READY `dpl_5EodtVe7` (commit
`f18e336`, PR #259, 28-sep 06:26Z — descendiente del `b7a77f9` de los assets; los builds propios
habían quedado CANCELED en cola de Vercel Hobby y quedaron cubiertos por los merges posteriores:
no hizo falta redeploy manual).

Verificación en vivo sobre `https://app.scalixsystems.com`:

- `/panel/hero.mp4` → HTTP 200, `content-length: 825608` (806 KB), etag `38f30eb7…` = MD5 byte a
  byte del fichero comprimido del repo.
- `/panel/hero-poster.webp` → 200, `content-type: image/webp`, 17,6 KB, etag = MD5 local.
- `/panel/hero-poster.png` → 404 (ya no existe ni se referencia).
- Home HTTP 200; su HTML solo referencia `hero-poster.webp` y `hero.mp4` (cero refs al PNG).
- Ahorro real por visitante nuevo, ya en producción: 6,70 MB → 0,82 MB (−88%).

**Borrado ejecutado el 28-sep con ok de Alex** (commit `05e05d1`): el logo de la marca anterior en
`public/brand/` (1,47 MB, 0 referencias en código, único resto de esa marca) eliminado del repo;
además, producción lo servía públicamente (200, 1.539.785 bytes) — tras el despliegue esa URL pasa a 404. Queda vivo: las 12 credenciales de `integration_settings`
(esperando que Alex pegue valores; Meta ya verificada en vivo).

## ✅ UX/a11y: clases Tailwind fuera de escala y botones de icono sin nombre (PR #265, mergeada)

**MERGEADA** (squash `9eda4b0` en `main`, 28-sep). CI verde completo en la rama
(run 36391898185: Quality 1m43s, gitleaks, Build 2m14s y Smoke E2E 4m13s ✓). Fila del tablero
retirada; rama `audit/bughunt-visual` eliminada.

- **Bugs visuales:** `w-4.5 h-4.5` (BusinessContextCard, GrowthContextForm) y `h-18` ×2
  (modal de reels de Instagram) NO existen en la escala de Tailwind (sin extensión de
  `spacing` en el config): el icono caía a 24px por defecto dentro de una caja de 36px y la
  miniatura perdía su altura. Corregidos a la convención del repo (`w-4 h-4`, `h-14`).
- **A11y:** 14 botones solo-icono sin `aria-label`/`title` anunciaban «botón» a secas
  (contratos, plantillas, recursos, productos, KPI, Header, Sidebar, calendar-popover).
- Barrido sistemático post-fix: 0 utilidades fuera de escala, 0 botones de icono sin nombre.
- Descartados como no-bugs en el mismo barrido: `parseFloat` sobre importes (todos en
  `type="number"` con `min` salvo conciliación, cuyos negativos son movimientos legítimos),
  `key={index}` en esqueletos estáticos, `target="_blank"` (noopener implícito en
  navegadores modernos, pendiente como endurecimiento) y charts recharts (todos con
  `ResponsiveContainer`, sin API privada tras la major #261).

## ✅ Fechas solo-día del plan de cuotas ancladas a UTC (PR #264, mergeada)

**MERGEADA** (squash `04e3720` en `main`, 28-sep). CI verde completo en la rama
(run 36389161157: Quality 2m0s, gitleaks, Build 2m42s y Smoke E2E 5m12s ✓). Fila del tablero
retirada; rama `fix/cuotas-fechas-tz` eliminada.

- **Bug:** las fechas solo-día de cuotas/ventas se construían con `Date` a medianoche LOCAL —
  el default de «primera cuota del resto» nacía como el último día del mes actual, la fecha de
  venta se guardaba como ayer en la ventana 00:00-01:59 y `setMonth` desbordaba el día 29-31
  (30 ene + 1 mes = 2 mar).
- **Fix:** helpers canónicos `parseFechaDia`/`addMonthsUTC`/`addDaysUTC`/`aFechaDia` en
  `lib/sales/plan-cuotas.ts` (anclado UTC + clamp al último día del mes destino), aplicados a
  `buildRestInstallments`, al calendario SeQura de la página de venta y al fin de programa de
  students. Tests de regresión (`tests/cuotas-fechas-utc.test.mjs`) con guardas estáticas
  contra el patrón eliminado.
- **Sin backfill:** los vencimientos ya persistidos no se reescriben.

## ✅ E2E smoke del contrato Radix de los modales migrados (PR #258, mergeada)

**MERGEADA** (squash `e07f8f0` en `main`, 27-sep noche). CI verde en el SHA final `9e35b46`
(run 36348650627: Quality, gitleaks, Build y Smoke E2E 5m16s ✓). Rama `feat/r4-e2e-modales`
eliminada y fila del tablero retirada.

- `tests/e2e/modales-dialog.spec.mjs` (solo lectura): «Nueva agenda» y «Nuevo gasto» abren su
  modal, afirman `getByRole('dialog', { name })` visible y que Esc lo cierra.
- **Lección para specs de modales:** Radix `@radix-ui/react-dialog` 1.1.23 NO emite `aria-modal`
  (verificado en su dist: emite `role="dialog"`, `aria-labelledby`, `aria-describedby` y
  `data-state`; el aislamiento de foco lo hace `hideOthers`, no el atributo). Un assert de
  `aria-modal` falla siempre — el contrato correcto es dialog accesible por nombre + Esc.
- Los "failures" intermedios de CI eran cancelaciones del concurrency group global
  `e2e-tenant-qa` (merges paralelos), no fallos del spec: el único run que cuenta es el del
  último SHA de la rama.

## ✅ RESULTADO (27-sep, noche): cierre de las 12 ramas de Claude Code — 2 obsoletas descartadas, resto en cola (Claude Code)

Instrucción de Alex: "todo lo que ya esté listo mejor mergearlo... sino tendremos cientos de ramas".
Mientras se esperaba la CI de PR #245 (varias horas de reloj), otros agentes concurrentes fusionaron
#246-#254 en `main` — dos de las 12 ramas quedaron **superseded por contenido más completo** y
mergearlas sería un RETROCESO. Verificado archivo por archivo antes de descartar, no solo por nombre:

- **`chore/ux04-formato-moneda-fuente-unica` — NO MERGEAR.** `main` (vía PR #249) ya usa
  `formatCurrency` (2 decimales, canónico) en `ColaboradorDashboard.tsx`; mi rama volvía a
  `formatNumber` con `maximumFractionDigits: 0` y de paso borraba los campos `tipo`/`exento` de
  `FilaFutura` que #249 añadió. Cerrarla sin PR.
- **`feat/port-pr225-ads-filter-nuevo-recurrente` — NO MERGEAR.** Las 3 piezas del port de PR #225
  del propio Alex ya están en `main` por otra vía (#249): `lib/finance/nuevo-vs-recurrente.ts`,
  filtro de cuentas ads en `lib/metrics/consulta.ts`, y el dual chart (`tests/unit-economics-dual.test.mjs`).
  Mi versión de `commissions/future/route.ts` y `comisiones/page.tsx` es más VIEJA que la de `main`:
  le falta el veto `pays_commissions=false` (exención, MONEY D9) y el fail-closed en
  `resolverScopeColaborador` que #249 ya tiene. Mergearla borraría ambos. Cerrarla sin PR. **PR-R2.1
  del roadmap queda resuelta — no requiere más decisión de Alex, el port ya ocurrió.**

Ramas que SÍ seguían vigentes (verificadas contra el código actual, no por nombre) y su estado:

| Rama                                             | Estado                                                                                                                                                                                     |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `fix/collections-patch-sync-cuota`               | Ya en `main` (PR #244) — hecha antes de este barrido                                                                                                                                       |
| `docs/a3-alertas-deprioritizadas`                | Ya en `main` (PR #242) — hecha antes de este barrido                                                                                                                                       |
| `docs/relevo-sesion-27sep-r4-y-ramas-pendientes` | Redundante (su contenido ya está en `main`, señalado por Freebuff más abajo) — no mergear                                                                                                  |
| `fix/collections-approve-review-recuperable`     | **PR #245, mergeada (squash) esta sesión** — 2 reruns de CI por cancelación de concurrency global (no fallos reales)                                                                       |
| `fix/disputed-no-es-cash`                        | **PR #256, abierta, en cola de CI**                                                                                                                                                        |
| `fix/ai-tools-lectura-fallida-no-es-cero`        | Pendiente, verificada vigente (`getSales` en `main` sigue sin comprobar `error`)                                                                                                           |
| `fix/ai-agent-historial-orden`                   | Pendiente, verificada vigente (`ai/agent/route.ts:62` sigue con `ascending: true`)                                                                                                         |
| `chore/recharts-3-major`                         | Pendiente, verificada vigente (`package.json` sigue en `^2.12.7`)                                                                                                                          |
| `chore/eslint-9-config-next-16`                  | Pendiente, verificada vigente (`eslint` sigue en `^8`, `eslint-config-next` en `^15.5.25`)                                                                                                 |
| `chore/tailwind-4-major`                         | Pendiente, verificada vigente (`tailwindcss` sigue en `^3.4.1`) — **revisar solape con tailwind.config.ts del lote 3 de taste (REQ-UX-03, tokens `text-3xs`/`text-2xs`) antes de mergear** |

**Lección para próximas sesiones:** con varios agentes concurrentes fusionando en `main` a lo largo
de horas, una rama abierta hace tiempo puede quedar SUPERSEDED sin que nadie la cierre. Antes de
mergear una rama "pendiente" del inventario, diffear sus ficheros clave contra `main` actual — no
asumir que sigue vigente solo porque nadie la tocó.

## 📋 "¿Qué falta para el 100%?" — resumen pedido por Alex (27-sep)

Fuera del barrido de ramas, esto es lo que falta según `RECOVERY_ROADMAP.md`, en orden:

1. **Bloqueadores de Alex** (desbloquean todo lo demás): credenciales Supabase read-only en el
   entorno de agentes; rotar `ANTHROPIC_API_KEY`/`GROQ_API_KEY`/token Management Supabase/GHL secret;
   `SEQURA_MERCHANT_REFERENCE` en Vercel (cron de morosos en fallo recurrente); pixel en
   womendigitalclosers.com + UTMs; reconexiones GHL con cabecera secreta; Railway worker; retención
   legal de raw_events/transcripciones. **PR #225 ya no bloquea nada — ver arriba, el port ya está en `main`.**
2. **Datos/métricas** (fase R3): clasificación de llamadas desde datos canónicos (no IA); gate de
   columnas fantasma en CI; verificar % shows/reservas con el golden dataset.
3. **UX/frontend** (fase R4): el lote 3 de taste (PR #250) ya cerró REQ-UX-02/03 completos y
   REQ-UX-05 parcial (6/14 modales) — queda backlog de 8 modales y la revisión visual de dashboards
   autenticados (bloqueada por falta de credenciales de sesión en sandbox).
4. **Features nuevas** (fase R5, deliberadamente al final): resto del contrato de métricas F3;
   creación de usuarios desde Config › Subcuentas; % VSL desde el reproductor; alertas A3
   (deprioritizada por Alex); rate limiting de login. **Fase 2 del VoC mining sobre Conversaciones**
   (pedida por Alex, acordada, no arrancada — prompt de research ya lo tiene pegado en el handoff de arriba).
5. **Legacy** (fase R6): rename Afiliados→Colaboradores; tipado `Database` completo; quitar
   `?secret=` del webhook de onboarding.

El núcleo de dinero/comisiones está saneado (P1 de la auditoría FASE A cerrados + barrido de
escrituras sin comprobar error en #251/#252). Lo que queda es sobre todo credenciales/decisiones de
Alex, no código bloqueado.

## ✅ RESULTADO (27-sep, noche): taste lote 4 — REQ-UX-05 completo (PR #255)

Rama `feat/r4-ux-lote-4` (squash `2183bc2` sobre `origin/main` `930d219`, rama eliminada). Los ~14 modales
con overlay casero que quedaban tras el lote 3 pasan a `components/ui/dialog` (Radix): campanas ×3,
marketing/contenido ×2 (nueva pieza + tarjeta de detalle, título editable intacto), setting-ai ×3 (las
funciones `Modal`/`ModalHead` ahora envuelven Radix conservando los tamaños big/normal), instagram ×2,
instagram/competencia ×2, gastos ×2, subcuentas ×1 (confirmación de archivado: Radix aporta el
`aria-modal`/foco que el `role="dialog"` manual emulaba) y agendas ×1. `MetaFunnelAssigner` y `ScriptQueue`
(lote 3) entran en el invariante. Foco atrapado, Esc, click-fuera y X accesible gratis; −946 líneas de
boilerplate. **Intencionales preservados:** el click-catcher `z-30` del dropdown de columnas (contenido),
los overlays no-modales de `ContactsAllView` (z-10, dropdown) y los hexes de email/`#0866FF`/recharts del
lote 3.

**Validado:** `npm run quality` completo en local (format:check, lint, typecheck, `npm test` 1027/0/3 skips
sin credenciales, `test:metrics` 752/0) y build local ✓; CI del SHA final `6581eb5` (run `36344012044`):
Quality 1m14s, Build 2m54s, gitleaks y **Smoke E2E 5m18s en verde**. `tests/taste-public-pages.test.mjs`
ahora 9 invariantes (nuevo: nada de overlays `fixed inset-0 z-50` ni `bg-black/60` a mano en los 10
ficheros del lote 4). **Nota CI:** el E2E se canceló dos veces por la concurrency GLOBAL `e2e-tenant-qa`
compartida con la rama docs paralela de Claude Code (`docs/relevo-27sep-ramas-obsoletas-y-que-falta`,
hoy PR #257, CI success); re-lanzado con 2 commits vacíos documentados (`7015f15`, `6581eb5`) hasta que
su run terminó. Los specs E2E que usan `getByRole('dialog')` siguen
válidos: Radix emite ese rol. **No verificado:** navegación de dashboards autenticados (falta
`E2E_PASSWORD`, igual que lotes 1-3).

## ✅ RESULTADO (27-sep, noche): PRs #251-#254 — barrido de dinero, fixes de Instagram y arranque de Conversaciones (Claude Code)

Sesión completa: 4 PRs mergeadas en `main`, producción verificada sirviendo el HEAD tras liberar un
build zombi que bloqueaba la cola. Quality Gate en `main` tras el último merge: typecheck 0, lint sin
errores nuevos, `npm test` 1023 pass / 0 fail / 3 skips (falta de credenciales Supabase en vivo).

- **PR #251 y #252 — continúa el barrido de "~92 escrituras sin comprobar `{ error }`"** (criterio
  fijado en §Seguridad más abajo): `webhooks/calendly` (UPDATE de estado de cita en cancelación/
  reprogramación ahora responde 500 en vez de silencio, Calendly reintenta la entrega) y
  `api/track/[site]` (log del error real sin cambiar el comportamiento ya correcto) en #251;
  `sales/update` (sync de depósito en ventas "reserva" — hueco real, se desincronizaba en silencio),
  `collections/[id]` (estado de cuota tras editar/borrar un cobro), `payments/mark` (dos ramas de
  idempotencia devolvían `ok:true` aunque la escritura fallara) y `stripe-backfill/registrar`
  (rollback de venta huérfana sin comprobar) en #252. `audit_logs.insert` secundarios en varios
  endpoints ahora se loguean si fallan en vez de perderse.
- **PR #253 — Instagram, dos bugs reportados por Alex con el mismo síntoma:**
  1. _Conversaciones no cargaban_ ("Instagram tardó demasiado en responder"): el reintento con
     página más pequeña en `fetchIgConversationsWithMessages` nunca se ejecutaba porque el timeout
     de cada llamada (`IG_TIMEOUT_MS`=15s) era MAYOR que el presupuesto total para reintentar (12s)
     — cuando el primer intento expiraba, el presupuesto ya estaba agotado. Fix: `graphGet`/
     `graphGetAll` aceptan timeout explícito; el primer intento del listado usa uno más corto (7s)
     que deja margen real para el reintento.
  2. _Panel de Integraciones mentía_: `lib/ops/sync-health.ts` declaraba `instagram` con
     `scheduler:'vercel'`, así que comprobaba si `cron/instagram` estaba en `vercel.json` — pero ese
     cron se movió a GitHub Actions (`cron-instagram.yml`, diario 02:30 UTC) cuando se sacó de Vercel
     por el límite de 2 crons del plan Hobby. El panel decía "nadie la ejecuta" aunque SÍ corre a
     diario. Cambiado a `scheduler:'manual'` con `manualReason`, mismo patrón ya usado para
     `stripe-payments`/`calendly-citas` en el mismo fichero.
- **PR #254 — primera fase del panel de métricas de Conversaciones** (pedido explícito de Alex:
  "esta sección debería llamarse Conversaciones... panel de métricas e insights... saber cuál
  [plataforma] genera más leads, agendas"). Alcance acordado antes de codificar (3 preguntas al
  usuario): solo Instagram por ahora (Facebook/TikTok sin integración de mensajería, sin
  credenciales ni cliente API — quedan "próximamente" en el mismo panel); cruce con datos reales
  cuando sea posible, fallback a la propia conversación cuando no. Implementado:
  `lib/instagram/conversation-metrics.ts` (función pura, 6 tests) cruza el username del participante
  con `contacts.instagram` (normalizado) y, si encaja, comprueba cita/venta REAL en BD — nunca
  `false` sin evidencia (queda `null`, no determinable), nunca cuenta un enlace de Calendly en el
  texto como agenda confirmada (se expone aparte, `enlaceAgendaEnTexto`). Endpoint
  `/setting-ai/conversations/metrics` reutiliza el snapshot ya guardado (no duplica llamadas a la
  Graph API). Panel de 3 tarjetas en `ConversacionesTab` siempre visible.
  **Pendiente (fase 2, acordada con Alex, no arrancada):** motor VoC (Voice of Customer mining) sobre
  estas conversaciones para pains/hooks/objeciones/clusters — Alex pegó un prompt de research
  completo para esto; primero como informe puntual sobre datos reales, después como feature.
- **Build zombi de Vercel, otra vez:** el deploy de producción de #253 (`b1e9151`) se quedó colgado
  ~43 min sin nuevas líneas de log tras el paso de lint, bloqueando en cola el deploy de #254. Mismo
  patrón que los builds de `out_of_memory`/timeout vistos antes hoy — cancelado con
  `mcp__Vercel__cancel_deployment` (autorización explícita de Alex de sesiones anteriores:
  "solucionalo por api... como sea"), lo que liberó la cola. **Sigue sin fix estructural — solo
  mitigación reactiva cada vez que aparece.** Si vuelve a repetirse con frecuencia, vale la pena abrir
  un ticket con soporte de Vercel (proyecto en Hobby, single build-concurrency slot).
- **Verificado en vivo:** `app.scalixsystems.com` (alias de producción) sirve `63d7062` (HEAD de
  `main` tras #254, `aliasError: null`). 2 builds de preview obsoletos de la propia rama ya mergeada
  cancelados (limpieza, no bloqueaban nada).
- **Siguiente paso natural:** fase 2 del VoC mining cuando Alex confirme, y seguir el barrido de
  escrituras sin comprobar error (quedan candidatos en `appointments/*`, `contracts/*`,
  `webhooks/onboarding`, `instagram/transcribe`, `lib/tenants/provision.ts`,
  `lib/contracts/team-contract.ts` — recuento exacto pendiente, identificados con escaneo estático +
  verificación manual archivo a archivo para descartar falsos positivos, mismo método que #251/#252).

## Assets hero comprimidos: −88% de bytes por visitante nuevo — 27-sep noche (Freebuff/Buffy)

**hero.mp4 5,28 MB → 806 KB** (re-encode H.264 1080p CRF 26, sin audio, +faststart; SSIM 0,9947
contra el original — visualmente idéntico, verificado con comparador lado a lado + zooms 2× en
`.freebuff/asset-compare.html`) y **hero-poster.png 1,42 MB → hero-poster.webp 17 KB** (q82).
Referencias actualizadas en `app/page.tsx` y `app/panel.css`; test del panel adaptado al WebP
(7/7 verde en arnés; build verde). Descarga por visitante nuevo: 6,70 MB → 0,82 MB (−88%);
página total a networkidle −26%. Bonus: el re-encode elimina los metadatos C2PA (procedencia IA)
que pesaban dentro del mp4 original. **Asset muerto detectado: el logo de la marca anterior en `public/brand/`
(1,47 MB) no tiene NI UNA referencia en el código — borrado el 28-sep, commit `05e05d1`, con ok de
Alex (producción lo servía públicamente; su URL pasará a 404 al desplegar).** Pendiente de decidir (Fase 2, no ejecutada): mover el vídeo a Bunny Stream (ya
conectada) si el tráfico de la landing crece; a escala actual no ahorra dinero (Vercel Hobby
gratis, 100 GB/mes) y la compresión ya resuelve el problema.
**→ Verificado en producción el 28-sep** (deployment `dpl_5EodtVe7`, commit `f18e336`): hero.mp4
806 KB 200, poster WebP 17 KB 200 con etags = MD5 del repo, PNG 404, home 200 solo con refs
nuevas. Detalle arriba.

## ✅ RESULTADO (27-sep): taste lote 3 — deuda UX R4 (REQ-UX-02/03/05) + revisión visual (PR #250)

Rama `feat/r4-ux-lote-3` (commits `be8e8a8` + merge `f81e410` sobre `origin/main` `2d8e18c`). Quality Gate local
del árbol fusionado en verde: format:check, lint, typecheck, `npm test` (1015/0), `test:metrics` (752/0) y build.
La integración con `origin/main` resolvió el solape con el PR upstream #249 («unificación de formato/color»),
que tocaba 14 de los mismos ficheros: se combinaron ambas intenciones (mis tokens zinc/`text-3xs`+`text-2xs` y
sus `formatDateTime`; en Sidebar prevaleció la conversión zinc del lote sobre la equivalente a tokens semánticos).

- **REQ-UX-02:** Sidebar sin hexes → zinc con paridad exacta (7 conversiones); layout del shell con
  `AlertTriangle` (lucide) en lugar de 2 SVG dibujados a mano; `VslDashboard` `text-[#e2e8f0]` → `text-zinc-200`.
  Intencionales preservados y documentados: hexes del HTML de email, `#0866FF` (marca Meta), fills de
  data-viz recharts, `#22c55e`/BLUE de VslDashboard y fallback de color de proveedor de integraciones.
- **REQ-UX-03:** tokens `text-3xs` (10px) y `text-2xs` (11px) en `tailwind.config.ts` con paridad exacta
  (solo font-size); barrido mecánico de `text-[10px]`/`text-[11px]`: 256 sustituciones en 81 ficheros, 0 restantes.
- **REQ-UX-05:** triage de los 14 overlays caseros — todos son modales reales (falso positivo descartado:
  click-catcher de columnas en `marketing/contenido`). Migrados a `components/ui/dialog` (Radix): 6 modales
  en `tasks` (2), `csm-events`, `contratos`, `drops`, `biblioteca`. El resto queda en backlog R4 por volumen.
- **Revisión visual:** el preview gestionado se re-apuntó temporalmente al build de producción del worktree
  (restaurado después a su config original). Verificado por SSR/HTTP sobre home, `/ver-como/entrar`,
  `/firmar/*`, login y gates de dashboard: 200s, cero `neutral-*`, cero hexes en clase, cero
  `text-[1[01]px]`; tokens compilados comprobados en el CSS del build (`.text-3xs{font-size:10px}`,
  `.text-2xs{font-size:11px}`), zinc del shell incluido. Playwright headless fue imposible en sandbox
  (Chromium sin librerías de sistema; no se instalan paquetes fuera del proyecto sin permiso).
- **Test:** `tests/taste-public-pages.test.mjs` ampliado a 8 invariantes (shell zinc sin hexes ni SVG a
  mano, tokens en config con barrido global, modales migrados sin overlays caseros).
- **No verificado:** navegación de dashboards autenticados (sandbox sin credenciales de sesión), igual que
  en los lotes 1-2. **Nota CI:** el run de la PR fue cancelado externamente (~14:41, sin push propio; la
  concurrency group es por ref) — se re-lanza con el push de este commit de documentación.

## 🔎 CONSOLIDADO (27-sep, tarde): revisión total del proyecto y del handoff (Freebuff/Buffy)

Auditoría de coordinación sin cambios de código: `origin/main`, ramas remotas, PRs abiertas, crons,
worktrees y tablero, cruzados con el relevo de Claude Code de más abajo.

- **Estado de `main`:** `4a4ea62` (#251, webhook Calendly/pixel) con CI success por SHA. Fusionados y
  verificados hoy: #244, #245, #249, #251 y los tres lotes de taste (#247/#248/#250).
- **PRs abiertas a cierre:** #225 (`feat/money-25sep`, del usuario, con decisión pendiente propia) y 5
  de Dependabot (#227-230, #235). Según el relevo de Claude Code, los majors ya están investigados en
  las chores `recharts-3`, `eslint-9-config-next-16` y `tailwind-4` (artefacto real verificado, falta
  vistazo visual en preview); #229 (ESLint 10) crashea de verdad con `eslint-config-next@16` — cerrar
  las de Dependabot como superseded al mergear las chores.
- **Las 12 ramas de Claude Code siguen sin PR.** 4 de sus piezas ya entraron en `main` por otra vía:
  `PATCH reversed/disputed` (#244), `approve-review recuperable` (#245) y 2/3 del port de #225 dentro
  de #249 (filtro de cuentas ads + nuevo-vs-recurrente canónico). Quedan íntegras por contenido
  (verificado contra el código de `main`): `fix/disputed-no-es-cash` (sin tratamiento de `disputed` en
  `lib/sales/plan-cuotas.ts`), `fix/ai-agent-historial-orden` (`ascending: true` sigue en
  `lib/ai/agent/tools.ts`), `fix/ai-tools-lectura-fallida-no-es-cero`, `fix/collections-patch-sync-cuota`,
  `docs/a3-alertas-deprioritizadas` y las 3 chores de majors. **La rama
  `docs/relevo-sesion-27sep-r4-y-ramas-pendientes` (`6b09094`) es REDUNDANTE: su contenido completo ya
  está en `main` (secciones «CONCURRENCIA» y «RELEVO») y le falta el lote 3 — no fusionarla, procede
  cerrarla.** Su inventario de UX R4 (REQ-UX-02/03/05) quedó resuelto por #250: leer ese bloque antes
  de re-ejecutar su plan.
- **Checkout raíz (`fix/money-path-silent-writes`, carril de Claude Code):** 2 commits locales sin push
  (`6160dc3` baseline de gates + `9453e67` formato del relevo) y WIP sin commitear en este mismo
  handoff (+176 líneas del informe FASE A). Intacto a propósito — pendiente de su agente: commitear y
  pushear o descartar.
- **Crons GHA:** `stripe-payments` success; `sequra-morosos` FAILURE recurrente (último 14:38Z) por
  `{"error":"Falta configurar SEQURA_MERCHANT_REFERENCE"}` — mismo bloqueo de usuario ya registrado en
  USER ACTION REQUIRED. El resto de crons sin cambios.
- **Carril producto (Freebuff):** lote 3 cerró REQ-UX-02/03 y REQ-UX-05 parcial (8 modales restantes,
  lista en el bloque ✅ del lote 3) + revisión visual de dashboards autenticados pendiente de sesión
  real (bloqueo de credenciales de los lotes 1-3).
- **Tablero:** las 2 filas activas refieren lo mismo (migración `20260922100000` en producción,
  encargo P1 a Claude Code del 25-sep) — siguen vigentes hasta que se aplique.

## Sentry activo + crons reanimados + rotación de secretos — 27-sep (Freebuff/Buffy)

**Sentry (javascript-nextjs, org scalix-52):** DSN obtenido vía MCP (`find_dsns`) y subido como
`NEXT_PUBLIC_SENTRY_DSN` (Production+Preview) → redeploy → **DSN horneado verificado en el chunk
`main-app-*.js` de app.scalixsystems.com** (y el ref de Supabase sigue horneado en el suyo). En
Sentry solo hay 1 issue (JAVASCRIPT-NEXTJS-1), el evento de prueba del proyecto; la app aún no ha
enviado errores reales — el usuario dio la verificación end-to-end por suficiente. `SENTRY_ORG` /
`SENTRY_PROJECT` ya estaban. `SENTRY_AUTH_TOKEN` sigue sin existir: los builds suben source maps
solo si Alex lo añade (dryRun mientras tanto, ver next.config.js).

**Causa raíz del fallo de los crons desde el 26-sep (2 incidentes encadenados, ambos resueltos):**

1. Los 9 workflows de cron llamaban a `https://growth-ops-weld.vercel.app` — host borrado en la
   limpieza de Storage del 26-sep (404 desde entonces; solo quedan `growthops-preview-3003` y
   `go-prod` en el equipo). Fix: variable de repo **`CRON_APP_URL=https://app.scalixsystems.com`**
   (los workflows ya traían el override `vars.CRON_APP_URL || default`).

2. **Error propio del relevo del 26-sep, corregido:** al restaurar envs desde el `.env.local` del
   clon, `CRON_SECRET` y `TRACKING_INGEST_KEY` eran la máscara `[ SENSITIVE ] ` que `vercel env
pull` escribe para variables _sensitive_ — quedaron guardadas literalmente y todo cron daba 401
   (canario: workflow sequra-morosos → HTTP 401). Lección anotada en el código (`lib/vsl/db.ts`
   comprueba `=== '[SENSITIVE]'` exactamente por esto): **nunca poblar envs de Vercel desde un
   `.env.local` descargado con el CLI**. Rotación: nuevo valor en Vercel (delete+post: las envs
   _sensitive_ no aceptan PATCH de tipo) y **el mismo valor en `gh secret set CRON_SECRET`**.
   `TRACKING_INGEST_KEY` rota también en Vercel (nada externo lo consumía: la ingesta legacy
   acepta la clave de la config en BD).

**Paridad Fase 1.1 aplicada (Vercel, Production+Preview salvo que se diga):** restaurado `preview`
en las 8 envs del incidente (lo habían perdido); creadas `NEXT_PUBLIC_SITE_URL=https://
app.scalixsystems.com` (antes los emails/embeds caían a `http://localhost:3000`) y
`CONFIG_ENC_KEY` nueva (production). **Credenciales cifradas en `integration_settings` (`enc:v1:`) indescifrables sin la clave vieja**
(desde el 26-sep no había ninguna `CONFIG_ENC_KEY`). **Ya regrabadas (27-sep tarde) y verificadas
en vivo:** `META_ACCESS_TOKEN` → dispatch de `cron-meta-daily` con HTTP 200, run `ok` en
`integration_sync_runs` y 166 días sincronizados sin fallos (las subcuentas sin token se omiten
honestamente); también `APIFY_API_TOKEN` e `INSTAGRAM_ACCESS_TOKEN`. **Pendientes de regrabar
(12):** `STRIPE_SECRET_KEY` (la crítica: espejo de pagos), `GHL_API_TOKEN`, `GHL_WEBHOOK_SECRET`,
`CALENDLY_API_TOKEN`, `CALENDLY_WEBHOOK_SECRET`, `META_APP_SECRET`, `RESEND_API_KEY`,
`YOUTUBE_CLIENT_SECRET`, `DEEPSEEK_API_KEY`, `GROQ_API_KEY`, `FATHOM_API_KEY`,
`BUNNY_STREAM_API_KEY` — desde Integraciones con el valor del gestor de contraseñas (la única
copia restante murió con los envs del 26-sep). Fail-closed mientras tanto: error controlado, no
ceros silenciosos. Sin valores
reales disponibles (no subir máscaras): `GEMINI_API_KEY`, `ANTHROPIC_API_KEY`, `POSTGRES_*`,
`SUPABASE_URL`/`SUPABASE_SECRET_KEY`, `SEQURA_MERCHANT_REFERENCE`, `SENTRY_AUTH_TOKEN` —
pedirlas a Alex / dashboard Supabase.

**Fase 1 de optimización Vercel ejecutada (27-sep tarde, con ok explícito de Alex):** borrado el
proyecto huérfano `go-prod` (creado 19-sep, 0 deployments en toda su vida, sin git, solo su dominio
automático — verificado vacío en el mismo comando del DELETE) y purgados los 32 deployments
muertos de `growthops-preview-3003` (28 CANCELED + 4 ERROR, 32/32 borrados, guard de ningún READY).
Quedan los 72 READY (casi todo de ayer/hoy). **Política de retención a partir de ahora:** los
CANCELED/ERROR se pueden purgar sin preguntar; los READY de producción viejos (>14 días) y los
previews de PRs ya cerradas son candidatos a purga; nunca borrar el deployment con el dominio
asignado (comprobar alias antes). Verificado tras la limpieza: dominio 200, deployment que sirve
intacto, solo queda 1 proyecto en el equipo.

**Crons verificados en vivo (27-sep 14:40 UTC, tras el build de las 13:36 que ya horneó las envs
nuevas):** `cron-stripe-payments` → **HTTP 200** `{ok:true}` con informe por subcuenta (omitidas
honestamente: "Stripe no está configurado en esta subcuenta" — las credenciales cifradas son
indescifrables hasta regrabarlas); `cron-sequra-morosos` → ya no 401, sino **HTTP 500** con
`{"error":"Falta configurar SEQURA_MERCHANT_REFERENCE"}` (fallo ruidoso esperado; credencial de
negocio pendiente de Alex). El resto de crons usan la misma cadena CRON_APP_URL + CRON_SECRET.
Verificado también: el deployment vigente es el build de GitHub de `2d8e18c` (READY/PROMOTED,
alias en app.scalixsystems.com) y el DSN de Sentry sigue horneado en su chunk.

## INCIDENTE PRODUCCIÓN RESUELTO — app.scalixsystems.com caída por envs borradas de Vercel — 26-sep (Freebuff/Buffy)

**Síntoma:** tras borrar Alex un deployment bloqueado por Function Storage (10 GB), el dominio servía
HTML pero toda ruta caía en el `global-error` ("No se ha podido abrir la aplicación").

**Causa raíz:** el proyecto Vercel `growthops-preview-3003` quedó **sin NI UNA variable de entorno**
(los borrados en masa del storage las eliminaron). Los builds desde GitHub se hacen sin `.env`
local, así que el cliente de Supabase (`lib/supabase/client.ts`) se construía con `undefined` y
lanzaba `supabaseUrl is required` al hidratar en cada ruta. El SSR no tocaba ese módulo: por eso el
HTML llegaba bien y el crash era solo cliente. El último deployment funcional (aliasado desde 33
min antes) ya estaba roto: la app llevaba caída desde el build de GitHub de esa tarde.

**Cierre (verificado en navegador):** 8 variables restauradas en Production+Preview vía API Vercel
(`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `RESEND_FROM`, `CRON_SECRET`, `TRACKING_INGEST_KEY`;
valores del `.env.local` del clon `/tmp/growthops-preview-3003` tras verificar que sus
package-lock coincidían byte a byte con HEAD). Dos redeploys: el primero horneó la URL pero la anon
key aún no estaba (CLI de Vercel traga el valor de `NEXT_PUBLIC_*` en un prompt interactivo — usar
la API REST v10 para esas); el segundo (`s9rlinuu0`) dejó URL + anon key horneadas en el bundle,
sin refs runtime restantes, y el login y la raíz renderizan. **Ojo:** si un build limpio de GitHub
vuelve a salir roto, revisar primero que las envs siguen ahí.

**Pendiente del incidente:** falta de paridad un puñado de variables runtime de servidor
(GEMINI_API_KEY, ADMIN_SESSION_SECRET, CC_SESSION_SECRET, CONFIG_ENC_KEY, GHL_WEBHOOK_SECRET,
APIFY_API_TOKEN/APIFY_WEBHOOK_SECRET, POSTGRES_*, SUPABASE_URL/SUPABASE_SECRET_KEY y otras que
enumera `.env.local.example`) — la app funciona con lo crítico, pero los flujos que las lean
devolverán undefined. Completarlas en Vercel es la Fase 1.1 del encargo de optimización.

## Buffy (Freebuff) — merge de origin/main + PR #224 + auditoría de dashboards — 25-sep

**Hecho (pedido de Alex: fusionar PR #224 con merge commit, borrar rama remota, actualizar main local).**

- **PR #224 fusionada** con merge commit `c60f7cb` (checks todos en verde: Build, Quality, gitleaks, Smoke E2E, Vercel). Rama remota `feat/e2e-seed-canonica` **eliminada** (verificado con `ls-remote`: 0 refs).
- **`main` local actualizado a `origin/main`** con merge commit propio `c4bfb9a` (resuelve la serie local sin pushear con 30 commits upstream). Conflictos resueltos: `pays_commissions` por la implementación canónica upstream (`usuariosSinComision`), conservando el **desglose nuevo-vs-recurrente** local en `commissions/future` y el listado de exentos con importe 0 (contrato de la UI). `tests/commissions-exencion.test.mjs` eliminado a petición de Alex (probaba la implementación descartada). **HUECO ABIERTO: upstream no tiene tests de `pays_commissions`; añadir cobertura sobre `usuariosSinComision`.** Validado: tsc 0, prettier CI OK, 948 unit + 752 metrics pass / 0 fail (sobre el árbol del merge, en clon aislado).
- **NO pusheado** (no se pidió): `main` local va 10 commits por delante de `origin/main`; pushear es el siguiente paso natural cuando toque.
- **Auditoría de dashboards/métricas** (encargo previo de Alex, siguiendo su brief de 58 puntos): entregables en `docs/DASHBOARD_AUDIT.md` (matriz + scorecards) y `docs/DASHBOARD_CORRECTION_PLAN.md` (P1→P4). Hallazgo principal **P1**: cash dividido — `collections` congelada desde 19-sep vs espejo `stripe_payments` completo; la capa canónica `lib/canonical/cash.ts` solo la consume unit-economics → Dashboard/Embudo/Ranking/Resumen/P&L subcuentan septiembre. Fix commiteado en local como `45f7710` (25-sep tarde; Quality Gate completo + build en verde, validados en arnés aislado `/tmp/qa-gate` por la degradación EPERM del sandbox — el repo sigue sin poder ejecutar node en su cwd): cohortes «Clientes» = contactos únicos (`lib/finance/cohortes.ts` + `tests/cohortes.test.mjs`, 5/5, adaptado al predicado `cuentaComoVenta` post-#221) y `tenant_id` en los 2 inserts de gastos (bug 23502 verificado en preview). Sigue sin pushear: `main` local va 11 commits por delante de `origin/main`. Respaldo completo del estado pre-merge en rama `backup-pre-merge-20260925` (`e784fbe`), borrar cuando se confirme.
- **USER ACTION**: decidir P1-1 del plan (consumir `canonicalCash` en las pantallas) ANTES de leer números de septiembre; marcado `result`/`offered` en Agenda sigue a 4/610 y 3/610 (NOT_TRACKED, no bug).

## Relevo 25-sep — hebra Freebuff 194f9eda (preview 3003)

## ✅ RESULTADO (27-sep): taste lote 2 — /ver-como a zinc y veredicto audit de marketing (PR #248)

Fusionada en `main` (`31d18da`), quality/gitleaks/build/Smoke E2E de la PR en verde (quality 1m45s,
build 2m49s, Smoke E2E 4m59s). La petición fue «/ver-como y pantallas de marketing": audit-first de
las 8 pantallas de `marketing/**` (~5.100 líneas) + `/ver-como/entrar` + banner/shim de ver-como.

- **Veredicto «preservar» en marketing (decisión documentada, no omisión):** el esmeralda que
  aparece es la convención de la casa para datos positivos/dinero (dashboard, finanzas y métricas lo
  usan igual) y rotación deliberada de color en data-viz; los `uppercase tracking` son labels de
  formulario y cabeceras de tabla funcionales, no eyebrows decorativos; cero emojis; las flechas de
  CTA son el idioma de la casa (misma gramática que la landing). Reescribirlo rompería el vocabulario
  visual de la app (redesign-preserve, §11).
- **Banner «Ver como»:** ámbar como señal coherente de sesión de suplantación (color de estado, no
  acento de página) — preservado.
- **Fix real: `/ver-como/entrar`** — era la ÚNICA página de la app en la familia `neutral-*` (§4.2:
  una paleta de grises); alineada a `zinc-*` y con anillo de foco visible en el botón Volver. La
  página usa botón nativo (fuera del shell de shadcn), por eso le faltaba.
- **`global-error.tsx` auditado:** limpio (zinc-950, un acento, foco visible, copy español).
- **Test:** `tests/taste-public-pages.test.mjs` ampliado a 5 invariantes (nuevo: ver-como en zinc,
  foco visible y cero `neutral-` en `app/`).
- **Verificado:** suite focal 5/5 · quality local completo (979 unit / 0 fail / 3 skips
  preexistentes, 740 métricas) · CI de la PR verde. **Nota operativa:** el status de Vercel de la PR
  se quedó congelado en "pending" ~20 min (sin updated_at); se fusionó con los 4 jobs de CI reales
  en verde y el mismo árbol construido por el job Build (2m49s) — status de la integración, no del
  código. **No verificado:** review visual con navegador (sandbox sin sesión).

## ✅ RESULTADO (27-sep): pase de la skill taste a las superficies públicas (PR #247)

Fusionada en `main` (`8cc6966`), CI de la PR en verde (quality 1m48s, gitleaks 6s, build 2m57s,
Smoke E2E 4m43s, Vercel) y rama borrada. Petición de Alex: «todo ajustado con /taste?» — aplicación
explícita de la skill `design-taste-frontend` (#241) con Design Read y audit-first (§0/§11):

- **Audit primero:** la landing `/` ya es intencional (terminal cinematográfico, 0 eyebrows, un
  acento por tarjeta, foco visible, reduced-motion) y NO se tocó. Los dashboards de datos siguen
  fuera de la skill (§12) y los 7 ficheros de hex de REQ-UX-02 quedan en su fila (Claude Code).
- **Login:** el monograma era una `S` fija — la inicial de OTRA marca — en el login de todas las
  subcuentas; ahora se deriva de `resolveTenantBranding` (inicial real, aria-hidden).
- **`/firmar`:** la página interactiva era zinc-900 pero el checkbox de consentimiento usaba
  `accent-emerald-600` (dos sistemas de acento en una página); ahora `accent-zinc-900`, el
  esmeralda queda solo en el estado firmado. El check de texto pasa a `CheckCircle2` (lucide).
- **`/firmar-alumno`:** emoji de celebración (§3.D) → `CheckCircle2`, misma gramática de éxito que
  registro de colaborador y recover; copy «¡Ya eres un Winner!»/«la Academia» (vocabulario de una
  subcuenta concreta) → neutro.
- **Foco de teclado:** verificado en las 5 pantallas — shadcn `Input`/`Button` ya traen
  `focus-visible:ring-brand-500`; sin cambios necesarios.
- **Test:** `tests/taste-public-pages.test.mjs` (4 invariantes estáticos, patrón webhook-ghl).
- **Verificado:** suite focal 4/4 · quality local completo (978 unit / 0 fail / 3 skips
  preexistentes, 740 métricas) · CI de la PR verde · rama borrada. **No verificado:** review visual
  con navegador (sandbox sin sesión).
- **Pendiente de taste para un próximo lote:** `/ver-como`, pantallas de marketing y el resto del
  inventario R4 de Claude Code (tokens/tipografía/modales), que exige navegador.

## ✅ RESULTADO (27-sep): Paridad VSL II — carga, customización, thumbnails y métricas (PR #246)

Fusionada en `main` (`405821f`), CI en verde tras re-disparo (quality 1m32s, build 2m42s, Smoke E2E
5m18s; el primer run salió CANCELADO por la cola e2e-tenant-qa, no es fallo). Segunda pasada de la
petición de Alex — lo más importante de Wistia/PandaVideo/Vidalytics, todo SIN migración:

- **Velocidad de carga**: HLS fast-start (`startLevel 0`, ABR conservador) para el primer frame ya,
  y preload selectivo (auto solo con autoplay). Se suma al preconnect/preload del embed existente.
- **Customización**: botón play central y pantalla completa configurables por vídeo (por defecto
  visibles). Con #241: colores, barra, autoplay, lockSeek, fakeProgress, loop, prueba social,
  exit hook y CTA programado.
- **Thumbnails dinámicos**: `derivadosDeSource()` (en `lib/vsl/types.ts`, módulo puro, porque
  `bunny.ts` arrastra `node:crypto` y lo importa el dashboard en cliente) deriva thumbnail.jpg,
  preview.webp animado y storyboard.vtt de la URL de Bunny sin API ni migración; las tarjetas del
  dashboard muestran miniatura + preview animado al hover (lazy).
- **Métricas conectadas**: nuevo `/vsl/resumen` (KPIs agregados de la subcuenta, mismos criterios
  que las métricas por vídeo, `requirePantalla`, filtro tenant en todas las subconsultas) pintado
  como fila superior de KPIs del dashboard de VSL.
- **Verificado:** suite focal 11/11 (el test importa la función pura real vía alias-loader) ·
  quality completo (971 unit / 0 fail / 3 skips, 740 métricas) · CI verde · rama borrada. **No
  verificado:** review visual con navegador (sandbox sin sesión).
- **Anotado:** scrub con thumbnails en el player (storyboard ya derivado) y `cta_clicks` requieren
  migración/decisión; pendientes del próximo lote.

## ⚠️ CONCURRENCIA (27-sep, tarde): Codebuff corriendo la skill "taste" — no tocar UI sin comprobar antes

Alex tiene a **Codebuff ejecutando la skill `taste`** en paralelo a esta sesión. Esa skill es de
diseño/UX visual — el mismo terreno que el bloque de "R4 pendiente" de más abajo. **Antes de tocar
cualquier fichero de `app/**/page.tsx` o `components/ui/*` por temas de tokens de color, tipografía
o modales, comprueba primero**:

1. `git log --all --oneline -20` y `git branch -r` — si ya existe una rama de Codebuff sobre estos
   mismos ficheros, no la pises: extrae lo útil, no la sobrescribas (regla de siempre: DIFF →
   UNDERSTAND → CLASSIFY → PORT, nunca merge a ciegas).
2. Esta sección del tablero (más abajo) — si Codebuff ha reclamado fila, respétala.
3. Si no hay rastro de Codebuff en git pero Alex dice que sigue corriendo, es probable que su
   resultado llegue como PR o rama nueva DESPUÉS de que leas esto: vuelve a mirar `git branch -r`
   justo antes de empezar a escribir código, no solo al principio de la sesión.

## 📋 RELEVO (27-sep, tarde): 12 ramas de Claude Code sin PR + inventario detallado de UX R4

**Contexto:** sesión completa de Claude Code (torre.alex97) trabajando sobre el informe de auditoría
FASE A (26-sep) + puesta al día de Dependabot + arranque de UX R4. Nada de esto se ha mergeado
todavía (salvo lo que ya diga "✅ RESULTADO" más abajo) — son 12 ramas remotas, cada una con su
propio quality gate local en verde, esperando revisión/PR. Alex prefirió revisar antes de abrir PRs.

**Ramas pendientes de PR** (todas verificadas: format+lint+typecheck+tests+build en verde en su día;
re-verificar contra `main` actual antes de abrir PR, puede haber avanzado):

**Hallazgos P1 del informe FASE A (dinero/seguridad), cierran el hilo abierto en la sección de
arriba de PR-R2.2b:**

- `fix/disputed-no-es-cash` — `disputed` dejaba de tratarse como cash confirmado en
  `lib/sales/plan-cuotas.ts`, `payments/mark` y la ficha de venta (`ventas/registro/[id]`, donde
  además inflaba el importe prellenado de una devolución). Docs/MONEY.md D5.
- `fix/collections-patch-sync-cuota` — `PATCH` de `collections/[id]` con status `reversed`/`disputed`
  no llamaba a `syncInstallmentStatus` (solo lo hacía `DELETE`): la cuota quedaba `collected` para
  siempre, bloqueada para recobrarse.
- `fix/collections-approve-review-recuperable` — `approve-review` limpiaba el flag de revisión
  ANTES de garantizar la comisión; si `generateCommissionsForCollection` fallaba después, el cobro
  quedaba aprobado sin comisión y sin poder reintentar (el propio guard respondía 400). Ahora lee la
  venta primero, verifica errores, y revierte el flag si la generación falla.
- `fix/ai-tools-lectura-fallida-no-es-cero` — `getSales`/`getBusinessOverview`/`getFunnel` (tools del
  agente IA) y `detectAnomalies` presentaban un fallo de lectura como "0 ventas"/"ROAS cayó". Ahora
  devuelven `error` explícito y `detectAnomalies` se salta la comparación en vez de inventar una
  anomalía sobre un cero fabricado.

**Otros, fuera del informe FASE A pero de la misma sesión:**

- `fix/ai-agent-historial-orden` — el historial del agente mandaba los MAX_HISTORY mensajes más
  ANTIGUOS de la conversación (bug de `order(ascending:true) + limit`), no los recientes.
- `feat/port-pr225-ads-filter-nuevo-recurrente` — port manual (no rebase) de 2 de las 3 piezas de tu
  PR #225 (`feat/money-25sep`, todavía abierta, tuya): filtro de cuentas ads en `consultarMetricas`
  (agente/brief) + nuevo-vs-recurrente canónico cableado en comisiones futuras. **Queda 1/2**: el
  gráfico dual facturación-vs-cash de unit-economics (más abajo, sección propia).
- `docs/a3-alertas-deprioritizadas` — solo documentación: registra que las 5 alertas A3 (impago,
  vencimiento, lead sin contactar, no-show, onboarding/engagement) están DEPRIORIZADAS por decisión
  de Alex (no bloqueadas por canal), con el criterio para cuando se retomen (detección separada del
  envío). Sin riesgo, se puede mergear sola en cualquier momento.

**Dependabot majors — investigados de verdad (peer deps + build real), no aceptados a ciegas. Las 5
PRs de Dependabot (#227-230, #235) deberían cerrarse como CLOSED/superseded una vez esto se mergee:**

- `chore/recharts-3-major` — recharts 2.12.7→3.10.1. Sin conflicto de peer deps. Único cambio real:
  tipo de `labelFormatter` en `app/[tenant]/instagram/page.tsx` (`ReactNode` en vez de
  `string | null`). Build limpio en los 9 ficheros que usan recharts.
- `chore/eslint-9-config-next-16` — eslint 8→**9** (NO 10) + `eslint-config-next` 15→16, migrado a
  flat config (`eslint.config.mjs`, sustituye `.eslintrc.json`). **ESLint 10 crashea de verdad**:
  `eslint-plugin-react@7.37.5` (dependencia de `eslint-config-next@16`) llama a una API de contexto
  de regla que ESLint 10 quitó (`getFilename is not a function`) — verificado ejecutando `next lint`
  real, no en documentación. ESLint 9 resuelve limpio. Las 4 reglas nuevas de
  "React Compiler readiness" de `eslint-plugin-react-hooks@7` (`set-state-in-effect`, `purity`,
  `immutability`, `incompatible-library`) se desactivan EXPLÍCITAMENTE en el config con el motivo
  escrito: penalizan `useEffect(() => fetchX(), [...])`, patrón válido de React 18 en 109 sitios de
  esta app — adoptarlas es decisión de arquitectura para cuando se migre a React 19, no algo que
  deba colar en un bump de linter. **Si algún día se migra a React 19**: revisar si esas 4 reglas
  deben reactivarse antes de reescribir esos 109 sitios.
- `chore/tailwind-4-major` — tailwindcss 3.4.1→4.3.3. `postcss.config.js` → `@tailwindcss/postcss`
  (autoprefixer desinstalado, ya lo hace Lightning CSS). `globals.css`: `@tailwind base/components/
utilities` → `@import 'tailwindcss'` + `@config '../tailwind.config.ts'`. Un error real de tipos:
  `darkMode: ['class']` (sintaxis v3) no tipa en v4 (`DarkModeStrategy` exige `'class'` a secas o el
  par `['class', selector]`) — cambiado a `darkMode: 'class'`, misma semántica (la app usa
  `classList.toggle('dark', ...)`). **Verificado en el CSS COMPILADO** (no solo que el build no
  reviente — el primer intento con `| tail` ocultó un fallo real por la trampa del exit-code de
  `tail`, ojo con eso si se repite el build en background): el sistema de color de marca por tenant
  (`hsl(var(--brand-NNN) / <alpha-value>)`, 114 líneas de tokens) resuelve igual, incluidos los
  modificadores de opacidad vía el `color-mix()` nuevo de v4; `tailwindcss-animate` (usado por
  dialog/alert-dialog/sheet/popover/select, TODA la capa de overlays) sigue generando
  `animate-in/out`, `fade-in-0`, `zoom-in-95`, `slide-in-from-*`.
- **Los tres de arriba comparten la misma advertencia**: verificado el artefacto real (CSS
  compilado / build / lint ejecutado), no solo que compile — pero **sigue pendiente un vistazo
  VISUAL en preview desplegado** antes de mergear a main. Esta sesión no tuvo navegador. Mínimo:
  dashboard, finanzas, comisiones, y abrir un modal/dropdown cualquiera (Dialog/Select/Popover) para
  confirmar que la animación de entrada/salida se ve.

**UX R4 — arrancado, 1 de 4 hecho:**

- `chore/ux04-formato-moneda-fuente-unica` — HECHO. Barrido completo de la app: solo había un
  duplicado real de `formatCurrency`/`Intl.NumberFormat` inline (`ColaboradorDashboard.tsx`), ahora
  reusa `formatNumber` de `@/lib/utils`. Los otros 2 sitios con `style: 'currency'` fuera de
  `lib/utils.ts` (`components/metrics/KpiCard.tsx`, `settings/integraciones/page.tsx`) YA reusaban
  correctamente el helper — no tocar, no son duplicados.

### UX R4 — lo que queda, inventariado con precisión para no redescubrirlo

**REQ-UX-02 (paleta duplicada → tokens) — 7 ficheros con hex hardcodeado en vez de los tokens de
marca (`bg-brand-*`, `hsl(var(--...))`), grep exacto para reproducir:**
`grep -rEo "#[0-9a-fA-F]{6}\b" --include="*.tsx" app/ components/ | grep -v "components/ui/"`
→ `components/os/Sidebar.tsx` (8), `components/settings/EmailTemplatesPanel.tsx` (3),
`components/vsl/VslDashboard.tsx` (2), `app/[tenant]/layout.tsx` (2),
`components/os/MetaAdsDashboard.tsx` (1), `app/[tenant]/settings/integraciones/page.tsx` (1),
`app/[tenant]/instagram/page.tsx` (1). Antes de tocar cada uno: comprobar si el hex es intencional
(p. ej. un color de marca de un proveedor externo como Instagram/Meta que no debe seguir el sistema
de tokens propio) o si debería ser un token — no convertir a ciegas.

**REQ-UX-03 (escala tipográfica, falta `text-2xs`) — mucho más grande de lo que sugería el registro:
80 ficheros, cientos de usos de `text-[10px]`/`text-[11px]` en vez de un token. Grep exacto:**
`grep -rc "text-\[1[0-1]px\]" --include="*.tsx" app/ components/ | grep -v ":0$"` (top 10 por
volumen: `setting-ai/page.tsx` 22, `marketing/contenido/page.tsx` 22, `ContactsAllView.tsx` 11,
`recursos/testimonios/page.tsx` 11, `instagram/reels/page.tsx` 11...). Plan sugerido, NO ejecutado:
(1) añadir `text-2xs` (probablemente `0.6875rem`/`11px`, a decidir con Alex si hay dos tamaños o
solo uno) a `tailwind.config.ts` → `theme.extend.fontSize`; (2) sustituir mecánicamente
`text-[10px]`/`text-[11px]` por el token nuevo, fichero a fichero, con verificación visual — es
demasiado volumen para un solo PR, dividir en varios.

**REQ-UX-05 (migrar 6+ modales caseros a `components/ui/dialog.tsx`) — 14 candidatos encontrados
(el registro decía "6+", hay más). Grep exacto:**
`grep -rl "fixed inset-0" --include="*.tsx" app/ components/ | grep -v "components/ui/" | xargs grep -L "from '@/components/ui/dialog'\|from '@/components/ui/sheet'\|from '@/components/ui/alert-dialog'"`
→ `tasks/page.tsx`, `recursos/biblioteca/page.tsx`, `settings/subcuentas/page.tsx`,
`setting-ai/page.tsx`, `marketing/contenido/page.tsx`, `marketing/adquisicion/campanas/page.tsx`,
`instagram/page.tsx`, `instagram/competencia/page.tsx`, `csm-events/page.tsx`, `contratos/page.tsx`,
`finanzas/gastos-facturas/gastos/page.tsx`, `drops/page.tsx`, `components/os/MetaFunnelAssigner.tsx`,
`components/os/ScriptQueue.tsx`. **`components/os/Sidebar.tsx` salió en el grep pero es
probablemente un falso positivo** (drawer de navegación móvil, no un modal) — triar antes de tocar.
Cada uno: confirmar que es de verdad un overlay modal (backdrop + cierre) antes de migrar, y probar
visualmente que el foco/cierre con Esc/click-fuera sigue funcionando tras migrar a Dialog (Radix ya
lo da gratis, pero hay que confirmarlo).

**Por qué esta sesión no llegó más lejos en R4**: REQ-UX-02/03/05 exigen criterio visual (qué es
intencional vs qué debería ser un token, cómo se ve el resultado) que no se puede verificar sin
navegador — esta sesión no tuvo uno. El siguiente agente con `browser-testing-with-devtools` o un
preview desplegado puede ejecutar el plan de arriba con mucha más confianza que intentarlo a ciegas.

**Nota (post-merge de esta misma actualización):** el PR #241 de abajo (skill taste + paridad VSL)
ya se fusionó MIENTRAS se escribía este relevo — confirma que el aviso de concurrencia de arriba
era necesario, no teórico. Comprobar `git branch -r` de nuevo antes de reclamar cualquier fichero de
UI: puede haber más trabajo de Codebuff en curso que este documento todavía no registre.

---

## ✅ RESULTADO (27-sep): skill taste instalada + paridad VSL (PR #241)

Fusionada en `main` (`fef2673`), CI en verde (quality 1m49s con dead-code, gitleaks 7s, build 2m14s,
Smoke E2E 3m39s). Petición de Alex: instalar la skill taste para el diseño y completar las
funcionalidades de Vidalytics/PandaVideo/Wistia que "se avanzaron" y no están (el trabajo "VSL V1/V2"
de una hebra perdida nunca llegó a main — confirmado por el registro de peticiones).

- **Skill taste**: `.codebuff/skills/design-taste-frontend/SKILL.md` (taste-skill v2 de
  Leonxlnx/taste-skill, MIT) + puntero de uso obligatorio en `AGENTS.md` (design read, dials,
  bans anti-slop, pre-flight check; respeta #2563EB y copy en español; no reescribe dashboards).
- **CTA programado con auto-pausa** en `VslPlayer` (el clásico de Vidalytics): aparece al cruzar
  un % configurable, pausa el vídeo opcionalmente, cerrable (ctaOnce), URL saneada (solo relativa
  o http(s)), evento 'cta' en el latido, accesible (role/aria/foco/contraste).
- **Hitos de visión 25/50/75/95/100** en métricas (paridad reporting Vidalytics/Wistia),
  derivados de `max_position` de `vsl_sessions` — SIN migración: la config nueva es JSONB
  fusionada por `mergeConfig` y los vídeos existentes quedan con CTA desactivado.
- **Dashboard**: tarjeta "Hitos de visión" + editor del CTA (texto/URL/%/pausa/cerrable).
- **% VSL directo del reproductor (WISHLIST 4/REQ-WISH-04): ya existía** — `syncContactWatchPct`
  copia el % exacto a `contacts.vsl_watch_pct` en cada latido; lo que faltaba era el reporting de
  hitos, añadido. El webhook `vsl.progress` de la landing sigue como vía complementaria.
- **Verificado:** suite focal 6/6 (`tests/vsl-cta-paridad.test.mjs`) · quality local completo
  (966 unit / 0 fail / 3 skips, 740 métricas) · CI verde · rama borrada. **No verificado:** review
  visual del overlay/editor con navegador (sandbox sin sesión).
- **Anotado (requiere migración):** `vsl_sessions.cta_clicks` para contar clicks del CTA, con el
  lote de migraciones pendientes (misma lección de `20260922100000`).

## ✅ RESULTADO (27-sep): PR-R2.2b — allowlist de campos en `sales/complete-reservation` (PR #240)

Fusionada en `main` (`c8d70b2`), CI de la PR en verde (quality 1m30s con dead-code, gitleaks 8s,
build 2m47s, Smoke E2E 5m8s). Hallazgo P1 #1 del informe FASE A del 26-sep:

- **Allowlist del `patch`** (commit de Claude adoptado, verificado campo a campo contra la UI):
  exactamente los 24 campos de `ventas/registro/nueva`; campo fuera de la lista → 400 antes de
  tocar la base. Cerraba la escritura arbitraria de columnas de `sales` por service role desde
  roles no directivos (manager/closer/setter/cobros).
- **Extensión de esta unidad:** el insert del calendario de cuotas también recibía spread del
  cuerpo del cliente; ahora filas copiadas campo a campo contra `ALLOWED_INSTALLMENT_FIELDS`,
  400 ante campo no previsto y `sale_id`/`tenant_id` sellados por servidor (p. ej.
  `is_monitoring=true` escondía cuotas del motor de morosidad).
- **Delete de cuotas verificado** antes del insert (un fallo duplicaba el calendario) — parte
  del commit adoptado.
- **Test:** `tests/sales-complete-reservation-allowlist.test.mjs` (6 invariantes estáticos).
- **Verificado:** suite focal 6/6 · quality local completo (960 unit pass / 0 fail / 3 skips
  preexistentes, 740 métricas) · CI verde · rama borrada.
- **Sigue del informe FASE A (unidad siguiente):** `approve-review` (limpia el flag antes de
  garantizar la comisión y el retry responde 400), PATCH `reversed` sin devolver la cuota a
  pendiente, `disputed` tratado como cobrado (contradice D5 de MONEY.md).

## ✅ RESULTADO (27-sep): PR-R0.1 y PR-R0.2 del RECOVERY_ROADMAP fusionadas en main

- **PR-R0.1 — PR #237** (`579a379`): port de `docs/BASELINE_QUALITY_2026-09-26.md` desde la rama
  local `6160dc3` (único contenido no fusionado según la auditoría). Byte-idéntico salvo la
  realineación de la tabla por Prettier (texto verificado palabra por palabra). Docs-only, CI no
  corre por paths-ignore. La rama local NO se borra: conserva WIP ajeno sin commitear.
- **PR-R0.2 — PR #238** (`94e2a4d`): crons `monthly`/`reminders` sin escrituras silenciosas. En
  `monthly`, las lecturas de `tenant_members`/`users`/comisiones/plantillas se comían el error
  como "lista vacía" (sueldos del mes ausentes con `ok`); ahora verifican `{ error }`, el recorte
  de paginado (`truncated`) tumba el run y una subcuenta que falla responde 500 al trigger (rerun
  idempotente por `(auto_source, period)`). En `reminders`, la lectura de ventas fuera de ventana
  y la aprobación de comisiones verifican, el flag de limpieza de Calendly no se baja
  fire-and-forget y un fallo de subcuenta responde 500. Presupuesto 45 s repartidos entre
  subcuentas (lección 504 de calendly-ghl); el corte se declara (`cortado`) y no cuenta como
  fallo. Test estático nuevo: `tests/cron-monthly-reminders.test.mjs`.
- **Verificado:** suite focal 29/29 · quality local completo (946 unit pass / 0 fail / 3 skips
  preexistentes sin credenciales, 740 métricas) · CI de la PR verde (quality 1m39s con dead-code,
  gitleaks 8s, build 2m22s, Smoke E2E 5m9s, Vercel) · ramas borradas en remoto y local.
- **Siguiente unidad del patrón:** barrido del resto (recuento pendiente del próximo barrido); la
  R0.3 (drift ledger) sigue BLOCKED_USER sin credenciales Supabase.

## ✅ RESULTADO (27-sep): PR-R2.2 — borrado compensable de ventas y comisiones futuras verificadas (PR #239)

Fusionada en `main` (`cc2c021`), CI de la PR en verde (quality 1m25s con dead-code, gitleaks 6s,
build 2m54s, Smoke E2E 5m7s, Vercel), rama borrada. Criterio #231/#236/#238 aplicado a las dos
rutas del foco P2 del 26-sep:

- **`sales/delete`:** el snapshot de auditoría (única vía de reconstrucción tras borrar) se
  construía de 6 lecturas sin comprobar — un fallo daba un snapshot incompleto y un borrado
  irrecuperable; ahora verifican y un snapshot roto no llega a borrar. Los 5 desenlaces se
  comprueban uno a uno. El borrado del dinero (comisiones → devoluciones → cobros → venta)
  COMPENSA: si un paso falla, se restauran las filas completas del snapshot en orden inverso
  (respetando la FK `commissions.collection_id`); si la compensación también falla, el 500 ordena
  NO repetir el borrado y apunta al snapshot en `audit_logs`.
- **`commissions/future`:** las 7 lecturas se tragaban el error como "lista vacía" — fallback del
  % a 5/10, veto `pays_commissions` (MONEY D9) saltado y previsión FIFO falsa; ahora responden
  500 con motivo. Sin cambios de cálculo (`comisiones-futuras-desglose.test.mjs` en verde).
- **Test estático nuevo:** `tests/sales-delete-atomico.test.mjs` (snapshot íntegro, orden inverso
  de restauración con filas completas, mensaje anti-reintento ciego, guards de las 7 lecturas).
- **Verificado:** suite focal 24/24 · quality local completo (954 unit pass / 0 fail / 3 skips
  preexistentes, 740 métricas) · CI verde · rama borrada.
- **Anotado como unidad propia (no incluido):** `repNetCash`/`loadTramoContext` del motor de
  comisiones tragan errores por dentro; `resolverScopeColaborador` es fail-open ante fallo de BD
  (contradice el fail-closed declarado en `scope.ts`), 9 llamadores.

## PROJECT RECONCILIATION — auditoría total 27-sep-2026 (Freebuff/Buffy)

Auditoría de reconciliación completa (236 PRs, todas las fuentes de petición históricas, ramas, CI y
código). **Entregables**: `PROJECT_RECONCILIATION.md`, `FEATURE_REQUEST_REGISTER.md`,
`BRANCH_RECONCILIATION.md` y `RECOVERY_ROADMAP.md` en la raíz del repo. Resumen de estado:

### VERIFIED COMPLETE

Multi-tenancy/RLS · money path (ventas/reservas/cobros/Stripe/comisiones/socios) · F1+F2 (event core +
conectores) · webhook GHL endurecido · Calendly · funnels · Fathom + cola · grabaciones · GA4 ·
facturas IA · contratos · colaboradores · RAG/skills · aprovisionamiento · Data Health · Smoke E2E CI.

### PARTIAL

Escrituras silenciosas (crons #238 y `sales/delete`+`commissions/future` #239 cerrados el 27-sep;
queda el barrido del resto + helpers compartidos anotados) · F3 resto de fases · rename
Afiliados→Colaboradores · filtros globales (pnl/finanzas/cohorts) · deuda UX (tokens, tipografía,
formatos, modales) · Sequra monitorización · clasificación canónica de llamadas.

### BROKEN

Nada bloqueante en main (CI success 27-sep). Crons `ai-insights`/`stripe-payments` fallan en schedule
(preexistente, ajeno). `sequra-morosos` 500 por `SEQURA_MERCHANT_REFERENCE` (USER).

### IMPLEMENTED NOT MERGED

PR #225 (`feat/money-25sep`, 9 commits, 34 ficheros — del propio Alex): base 14 commits atrás con
solapes (#207–#236). NO fusionar a ciegas: rebase + resolución + quality (PR-R2.1). Doc único sin
fusionar: `docs/BASELINE_QUALITY_2026-09-26.md` (rama local) → SAFE TO PORT (PR-R0.1).

### LOST / REGRESSED

Nada perdido en ramas remotas (no existe ninguna aparte de main). Los 40 PRs CLOSED sin merge:
Dependabot superado + `codex/qa-fixes` #4 (superseded, contenido llegado por otras vías) + #210 duplicado.

### NOT IMPLEMENTED

Rate limiting login · restore drill/PITR · alertas A3 (necesitan canal) · tipado Database Supabase ·
crear usuarios desde Subcuentas · auditoría visual completa (167 reglas).

### USER ACTION REQUIRED

1. Credenciales Supabase read-only en el entorno (desbloquea drift-ledger + 3 tests) · 2) decisión sobre
   PR #225 · 3) rotaciones (Anthropic/GROQ/Management/GHL secret) · 4) SEQURA_MERCHANT_REFERENCE en Vercel ·
2. pixel + UTMs en la web real · 6) reconexiones de proveedores y workflows GHL · 7) Railway worker ·
3. retención legal (F6) · 9) majors Dependabot. Detalle: `RECOVERY_ROADMAP.md`.

### NEXT PRS IN ORDER

PR-R0.1 (port baseline doc) → PR-R0.2 (crons monthly/reminders fail-ruidoso) → PR-R0.3 (drift ledger,
BLOCKED_USER credenciales) → PR-R2.1 (port #225 con Alex) → PR-R2.2/2.3 → R3 (datos) → R4 (UX).

### CONCURRENCY NOTES

⚠️ **27-sep (Buffy): 6 ramas `claude/*` remotas son linajes HUÉRFANOS** (`git merge-base origin/main <rama>`
vacío: `claude/{comisiones-reservas-fix, app-continuation-lpbupf, socios-reparto-beneficio,
ltgp-cac-aproximado, objetivos-prevision-f65, growth-context-coste-entrega}`). Sus puntas describen
trabajo que YA ESTÁ en main vía #201/#208/#211–#213 (anterior al repunto del 19-sep). **NO fusionar
NI rebasar** (regla «sin merge-base no hay merge», caso #210); verificado contenido a contenido.
Solo `claude/socios-flecos-finales` tiene base legítima (`5114973`) — pero su hermana
`socios-reparto-beneficio` (mismo tema) ya llegó a main por #213: tratarla como superseded salvo
verificación inversa. El clon del worktree tiene refspec de rama única (`origin/main`): para
inspeccionar ramas remotas, fetch con refspec explícito.

Checkout raíz (`fix/money-path-silent-writes`) conserva WIP ajeno sin commitear (informe FASE A del
26-sep en `docs/ACTIVE_HANDOFF.md`, +176 líneas: sus hallazgos de crons/sales-delete/commissions-
future/Correo-Drops ya están resueltos por #238/#239/#233 — cerrarlos en el doc antes de publicarlo;
stash@{0} del checkout raíz es copia redundante del mismo diff): NO tocado, NO borrado.
Rama local conservada por contener ese WIP (borrar la ref no borra el working tree). `gh run list
--commit` usado para diagnóstico de CI (un run cancelled no es fallo). Sin migraciones, sin deletes,
sin merges de ramas antiguas durante la auditoría.

## ✅ RESULTADO (27-sep): webhook GHL sin escrituras silenciosas — PR #236 fusionada en main

La unidad «Escrituras silenciosas — webhook GHL» está FUSIONADA: PR #236 (merge `a595298`), CI de la
PR en verde (quality 1m54s con dead-code incluido, gitleaks, build 2m47s, Smoke E2E 4m18s, Vercel) y
rama borrada en remoto y local. El bloqueo de credencial GitHub de la tarde del 26-sep se resolvió
solo: la App volvió a mintear credenciales y la rama se publicó sin intervención manual.

- **Qué entró:** update de `appointments`, `lead_status` (ambos caminos), insert/update de
  `contact_attributions`, cualificación y `audit_logs` de citas del webhook GHL verifican ahora el
  `{ error }` y responden 500 para que GHL reintente la entrega idempotente; `last_seen_at` y
  `set_source` se degradan a warn a propósito (reintentar no los arregla). Tests estáticos nuevos
  en `tests/webhook-ghl.test.mjs` fijan el criterio: ninguna escritura de estado de negocio
  fire-and-forget.
- **Verificado:** tests dirigidos de la ruta y su capa raw 131/131; suite completa 937 pass (3 skip
  sin credenciales Supabase, preexistente) + 740 métricas; CI de la PR en verde.
- **Siguiente unidad del patrón (~76 escrituras restantes):** crons `monthly`/`reminders` (confluyen
  con los P1 del relevo del 26-sep), después `commissions/future` y `sales/delete`.

## Revisión integral: bugs de dinero (fase 1) — 2026-09-26 (Freebuff/Buffy)

**PUBLICADO: PR #231 (`fix/money-path-silent-writes`, commit `fcb6457`) abierta contra `main` con CI
en verde (quality 1m47s, gitleaks, build 2m18s, Smoke E2E 4m54s, Vercel). Fila de tablero cerrada al
publicar; el barrido de los ~88 escritos restantes queda como siguiente relevo.**

**Fila de tablero (CERRADA — publicada en #231):** Freebuff/Buffy — revisión integral de bugs y
seguridad; carril producto (cobros/comisiones/gastos). Ficheros: `app/api/[tenant]/
evergreen/collections/[id]/route.ts`, `app/api/[tenant]/evergreen/payments/mark/route.ts`,
`app/api/[tenant]/evergreen/afiliados/registro/route.ts`.

**Hallazgo estructural confirmado (el backlog lo avisaba, sin fila):** los inserts/updates de
supabase-js que no comprueban `{ error }` siguen siendo el patrón dominante — contados ~92 escrituras
`await` sin comprobar en `app/api`+`lib`. Los más caros ya corregidos (todo de dinero):

1. **DELETE de cobro (`collections/[id]`)**: el borrado de comisiones y del cobro se hacía con `await`
   plano. Un fallo silencioso dejaba **comisiones huérfanas apuntando a un cobro ya borrado** — el
   invariante exacto que S0-5 cerró. Ahora: se comprueba el error del delete de comisiones, se
   verifica con `.select('id')` que el cobro realmente se borró, y el `audit_logs` de update/delete
   ya no es fire-and-forget (un cambio de dinero sin rastro de auditoría devuelve 500 con motivo).
2. **`payments/mark`**: las tres escrituras de `sale_expected_installments` (paid/monitoring/delinquent/
   unflag) iban sin comprobar; "marcar pagada" devolvía `ok` aunque la cuota no quedara cobrada.
   Ahora cada escritura se verifica y devuelve 500 con el motivo.
3. **`afiliados/registro` (alta pública)**: el upsert de `users` tras invitar al usuario en Auth iba
   sin comprobar; un fallo dejaba **cuenta huérfana en Auth con correo enviado y sin perfil, ni código
   de tracking, ni forma de cobrar comisiones**. Ahora revierte con `deleteUser` (mismo patrón que la
   ruta de invitación) y avisa.

**Verificado local:** typecheck OK · format:check OK · 928/928 unit (3 skips de credenciales, como
en el baseline) · 740/740 métricas · 21/21 y 46/46 en suites focales de aislamiento/comisiones/
webhook GHL. E2E Playwright no ejecutable en este sandbox (sin `E2E_PASSWORD`); corre en CI.

**Seguridad (spot-check, inspeccionado no probado en vivo):** webhooks GHL/contract/onboarding
comparan secreto con `timingSafeEqual` (`lib/webhooks/verifySecret.ts`); Stripe verifica firma sobre
el body crudo; Resend svix fail-closed; `ver-como` exige OTP + coincidencia de sesión y audita. Sin
nuevo hallazgo P0. El invariante de esquema vivo (`esquema-tenant-invariante.test.mjs`) corre en CI;
aquí se salta sin credenciales.

**Desfase confirmado (no corregido, fila de Claude Code):** `lib/types/database-generated.ts` NO
contiene las 9 columnas de `20260922100000` (invoice__, paid_at, paid_from_account,
payment_reference, counterparty__). La pantalla de gastos usa tipos a mano en la propia página, por
eso typecheck no lo caza: es otra señal de que **la migración sigue sin aplicar en producción**.

**Queda (priorizado):** (1) el barrido de los ~88 escritos sin comprobar restantes, empezando por
webhook GHL (`contact_attributions`, updates de citas) y crons; (2) smoke con navegador cuando haya
preview/credenciales E2E; (3) regenerar tipos tras aplicar la migración pendiente; (4) pulido UX/UI
global (F3/Taste) — explícitamente DESPUÉS de estabilizar.

## MONEY.md v1 en main + relevo de la PR #210 — 2026-09-25 (Freebuff/Buffy)

**Estado real del vocabulario financiero (F3):** `MONEY.md` v1 está en `main` desde #209 (`43f78e5`):
booked/collected mapeados a Contracted Revenue y Cash Collected; billed y recognized declarados
abiertos (A1/A2) sin cálculo a medias; mecánica bruto/atribuible SIN modo oficial (D1); EUR por
tenant con FX a la fecha del hecho (D2); IVA bruto para negocio (D3); fees solo en P&L (D4);
refunds cuando ocurren y disputas a cola de revisión (D5); cash manual deduplicado por
`payment_reference` (D6); comisiones, cuotas y financiación neta (D7). La auditoría de Claude Code
(#212/#213) añadió encima D8 (reservas no comisionan hasta completar), D9 (`pays_commissions` veto
absoluto) y D10 (token compartido nunca sincroniza "todas" sin selección) — compatible, no conflicto.

**PR #210 cerrada como sustituida (no fusionada).** Su rama `docs/money-v1-cierre` era un linaje
huérfano (sin merge-base con `main`, exactamente el caso de las reglas de trabajo del 21-sep): lo
único exclusivo que contenía era este texto de relevo, que entra ahora por esta PR. Verificado antes
de cerrarla: ni `MONEY.md` ni ningún otro fichero del linaje tenía contenido que no estuviera ya en
`main` (comparado commit a commit).

**Pendiente de Alex:** validar las decisiones y desbloquear las que quiera (sobre todo A3 — el modo
oficial del consolidado — y A5 clawback). Ninguna bloquea código hoy. El tablero queda con la
migración `20260922100000` como única fila activa (prioridad 1 de Claude Code).

## Auditoría financiera: reservas, comisiones, socios y gasto de Meta — 2026-09-25 (Claude Code)

**Fusionado en `origin/main`:** PR #211 (`1bb4e5b`), #212 (`5114973`), #213 (`2d73520`). Origen: Alex pidió auditar comisiones/reservas/gastos tras sospechar errores reales (no una tarea de roadmap). Se encontraron y corrigieron 4 bugs de negocio distintos, todos con impacto real en producción:

- **Reservas comisionaban al instante.** `saleNeedsCommissionReview` (`lib/commissions/generate.ts`) ahora bloquea la comisión de un cobro de reserva (`plan.method === 'reserva'`) mientras `reservation_completed_at` siga null; se reabre y reconcilia al completar la reserva. Una reserva abierta tampoco cuenta ya como venta/cliente (`esReservaAbierta`, `lib/metrics/agregados.ts`).
- **`users.pays_commissions` existía en producción (sin migración en el repo) pero ningún código la leía.** Ahora se respeta en `calculateCommissionsForCollection`, en el Dashboard de Comisiones y en `commissions/future` (proyección). Un socio marcado así puede seguir comisionando por error si algo nuevo genera comisiones sin pasar por estos puntos — grep de `pays_commissions` antes de tocar el motor de comisiones.
- **`resolveMetaConfigs` trataba "sin cuenta seleccionada" como "sincroniza todas las que vea el token."** Un token de Meta Business Manager que ve cuentas de OTRO negocio mezclaba 164 campañas / ~190.081 € de gasto / 16.552 € ya en `expenses` de este tenant. Corregido: exige selección explícita o `META_AD_ACCOUNTS_ALL` puesto a propósito. Datos ya limpiados en producción.
- **No existía ningún sitio para ver las ganancias reales de un socio en €** (solo el % configurado en `/settings/socios`, que además no estaba enlazada en el menú). Nuevo `/finanzas/socios` + `lib/finance/socios.ts` (puro): reparte el Pre-Tax Profit del periodo entre socios activos. Un socio vinculado por `partners.user_id` (columna nueva) ve su propia ganancia en el Sidebar sin necesitar rol de dirección.

**Corrección de datos en producción (con confirmación explícita de Alex en cada decisión):** reclasificada una venta de 50€ importada mal desde Stripe como la reserva que era; eliminadas 3 comisiones de reserva nunca completada; **eliminadas las 43 comisiones históricas de closer de una socia marcada `pays_commissions=false`** (1.992,20€, decisión explícita: nunca representaron dinero transferido, su compensación es el reparto de socios); limpiados los 164 campañas/gasto ajeno de Meta.

**Documentado para que no se repita:** `docs/MONEY.md` D8 (reservas no son venta ni comisionan hasta completar), D9 (`pays_commissions` es veto absoluto, en generación y lectura), D10 (integración con token compartido nunca sincroniza "todas" sin selección explícita). `PROJECT_CONTEXT.md` §14 tiene el resumen operativo de los 4 patrones de bug (regla de negocio "a medias", columna sin migración que nadie lee, "vacío" como default peligroso, fix de código que no repara datos ya escritos).

**Verificado:** CI de las 4 PRs en verde (quality, build, Smoke E2E — un fallo de Smoke E2E en #211 confirmado como flake ajeno, tests/e2e/contacto-ficha, re-run verde). Local: typecheck exit 0, 902/905 unit (3 fallos preexistentes de esquema Supabase en vivo, sin relación), 719/719 métricas (incluye tests nuevos de `lib/finance/socios.ts` y los de Meta reescritos a la nueva política de selección de cuentas).

**Queda pendiente, no abordado en esta auditoría:** claridad de pagos/impagos por cliente y KPIs personales en tiempo real — revisados (`ventas/pagos`, `ventas/registro/[id]`, Dashboard de Comisiones) y ya cubren bien lo pedido, no se tocó código ahí.

## F3 trozo 1: contrato de métrica versionado — 2026-09-24 (Freebuff/Buffy)

**Fusionado en `origin/main`:** PR #202 (squash `48e32be`, rama `feat/f3-metric-definitions` borrada). `lib/metrics/definiciones.ts`: `DefinicionVersionada` (version, grain period/cohort, ventana de maduración, muestra mínima, lineage) construida DESDE el registro canónico, y `evaluarDefinicion` que etiqueta cada resultado (`muestra_insuficiente`, `en_maduracion`) sin sustituir el valor. MER y refund_rate declaradas con fórmula y motivo, sin cálculo a medias. 14 tests con golden fixtures deterministas (show_rate 70.59, close_rate 25, CAC 1249.99, ROAS) en `tests/metrics/f3-definiciones.test.mjs`.

**Verificado:** CI de la PR y de `main` (run 36069960953) en verde; local: 693/693 métricas, 894/897 unit, typecheck exit 0.

**Queda de F3:** `MONEY.md` (decisión financiera: booked/billed/collected/recognized, bruto vs atribuible, FX, IVA, fees — requiere validación de Alex; el plan dice "si bruto vs atribuible no está decidido, implementar ambos y NO marcar ninguno como oficial") y cablear `MetricaPublicada` en consumidores de UI/API. Conectado con #201 (anotaciones, más abajo): las marcas describen periodos, no fechas — el grain del contrato ahora lo hace declarable por métrica.

**Incidente CI en `main` (2026-09-25):** el run del squash de #203 (`67d3ae5`, run 36070984980) falló SOLO en Smoke E2E: `TimeoutError: page.waitForURL` en `tests/e2e/global-setup.mjs:48` — el login del global-setup no navegó a `**/qa-e2e/dashboard` en 30s tras crear el tenant. No es regresión de código: el mismo árbol pasó el mismo E2E en la PR #204 (cuyo HEAD incluía #203 vía merge). Sin permiso para `gh run rerun`, la validación verde del árbol idéntico quedó en la PR #205 (run 36098777163, Smoke E2E 4m52s). Ojo con el mecanismo: los pushes docs-only a `main` no crean run (paths-ignore) — un commit de docs NO re-lanza el CI de main; el commit vacío solo funciona como workaround en ramas de PR. Conclusión: flakiness transitorio del login del global-setup; si se repite, añadir reintento/timeout ahí, no revertir #203. Hallazgo añadido al diagnosticar el incidente: la concurrencia del workflow es GLOBAL (un solo run a la vez en todo el repo, no por rama) — un push de cualquier PR cancela los runs en marcha de las demás (pasó con esta misma nota: su primer run fue cancelado a mitad de build por el push de `claude/growth-context-coste-entrega`; cancelled ≠ fallo). Al coordinar en paralelo: no pushear encima del run ajeno en marcha y re-disparar con commit nuevo cuando la ventana esté libre.

## Anotaciones en gráficos + limpieza de tipos — 2026-09-24 (Claude Code)

**Fusionado en `origin/main`:** PR #201 (squash `72fe57b`). Cierra tres pendientes de la sesión
anterior:

- **#66** — tabla `annotations` (fecha, título, descripción, categoría, autor) para marcar
  picos/valles en `TrendChart`. Migración `20260924222339_annotations.sql` con RLS calcada de
  `ai_business_facts` (el equipo lee y anota, el autor o admin/director corrige o borra,
  aislamiento por tenant vía `auth_tenant_ids()`). API en `/anotaciones` y `/anotaciones/[id]`,
  componente `AnotacionesInspector`, wiring de ejemplo en `analitica/embudo`.
- **#54** — eliminados los `any` restantes de `setting-ai`, `carruseles/*` y `VslPlayer`. De paso
  corrigió un bug real: el contador `convo` de las correcciones automáticas de setting-ai nunca se
  guardaba (el panel mostraba "CNaN" en vez del número de conversación).
- **#53** — verificado que ya estaba resuelto por trabajo previo (`cascada-sesion.test.mjs`,
  17/17). Sin cambios de código, solo confirmación.

**Migración aplicada y verificada en producción** vía el conector MCP de Supabase, sin depender de
red local (ver "Puedo hacer mejor que Freebuff" más abajo): 5 políticas RLS confirmadas por SQL
directo contra `pg_policies`, `get_advisors` sin hallazgos nuevos.

**CI se puso rojo, causa raíz encontrada y arreglada sin reabrir el PR**:
`tests/esquema-tenant-invariante.test.mjs` falló porque `lib/types/database-generated.ts` no traía
la tabla nueva. `npm run tipos:bd` no pudo correr en este sandbox (sin red real a Supabase,
`.env.local` con placeholders); se añadió el bloque `Annotations` a mano siguiendo el patrón
mecánico del generador (todo opcional/nullable, igual que el resto del artefacto) y se verificó
1:1 contra las 111 tablas reales del esquema vivo vía el conector — 0 faltan, 0 sobran. CI en
verde tras el push; PR mergeado.

**Extra — `CRON_SECRET` creado en Preview** (Vercel, proyecto `growth-ops`). Llevaba desde el
21-sep como bloqueo abierto ("CRON_SECRET existe solo en Production... bloquea el staging que F1
necesita") sin que nadie lo tocara; verificado hoy que seguía faltando. Es aditivo, no toca
Production ni sustituye ningún valor existente: cualquier disparo manual de cron sobre un preview
deja de devolver 401 por falta de secreto.

**Verificado hoy — estado real de los bloqueos de hace 3 días (nada ha cambiado salvo lo de
arriba)**:

- `RESEND_API_KEY` sigue marcada `readable-secret` en Vercel. No se puede rotar desde aquí: hace
  falta que Alex regenere la clave en el dashboard de Resend primero.
- El repo sigue público (decisión ya tomada, no es una regresión).
- El proyecto `go-prod` de Vercel sigue existiendo, vacío (`live: false`). No lo he borrado sin
  confirmación explícita de hoy — es una acción destructiva sobre infraestructura compartida y la
  aprobación de la sesión del 21-sep no cuenta como vigente.
- `growth_context` (bloqueo de #57): **parcialmente relleno, no vacío como se creía**. Tiene
  `business_type` = "Formación B2C", `offer_price_eur` = 1996.97, `target_monthly_revenue_eur` =
  30000, `target_cash_roas` = 4.00. **Faltan**: `target_ltgp_cac`, `capacity_calls_per_week`,
  `capacity_active_clients` — sin esos tres, el motor de objetivos/previsión (#65, en curso) sigue
  sin poder calcular ritmo ni capacidad aunque el código (`lib/metrics/series.ts`) ya esté listo.

## F2 completa: Stripe sobre el contrato — 2026-09-24 (Freebuff/Buffy)

**Fusionado en `origin/main`:** PR #199 (squash `9f8ba50`, rama `feat/stripe-conector-f2` borrada). El conector de Stripe completa el alcance de F2 (GHL #185, Meta #187, Stripe #199). Envuelve el webhook y el sync ya probados sin reescribir semántica económica: `normalize` delega en `derivarStripe` (`lib/eventos/stripe.ts`), `backfill` en `syncStripePayments`, salud con `GET /v1/balance` del cliente existente. Fixture sanitizado + 7 tests nuevos en la suite de contrato; el marcador `pendientesDeMigrar` ya no lista Stripe.

**Verificado:** CI de la PR en verde (quality 1m28s, gitleaks, build 2m54s, Smoke E2E 4m40s, Vercel) y CI de `main` en verde sobre el squash (run 36061066607, los 4 jobs). Validación local previa: 30/30 en contrato+arquitectura, 894/897 unit (0 fallos, 3 skips), 679/679 métricas, typecheck exit 0.

**Queda de F2:** nada de código. Los conectores restantes del catálogo (Calendly y demás) no formaban parte del alcance declarado del plan ("solo GHL, Stripe y Meta"); migrarlos sería decisión de relevo, no deuda.

## Lote facturas IA + comisiones lote + contratos externos — 2026-09-23 (Freebuff 7a08c143)

**Hecho y dónde está.** La unidad **desglose nuevo vs recurrente en comisiones futuras** está
commiteada en local como `d219974` (pathspec, 7 ficheros: route `commissions/future`,
`comisiones/page.tsx`, `ColaboradorDashboard`, `% efectivo` en `CommissionsTable`,
`lib/finance/nuevo-vs-recurrente.ts` y 2 ficheros de tests). Vive en la **serie local sin pushear**
(`1ec1447 … d219974`, 7 commits) montada sobre una base vieja de `origin/main` — no pushear tal
cual, ver "siguiente acción".

**Qué se validó de verdad.**

- **Verificado en preview** con la sesión QA WDC (fixture de pruebas): pestaña Futuras con **48
  cuotas, todas `recurrente`** (correcto: ninguna venta activa queda sin cobros recogidos), KPI
  "Futuras (por cobrar)" **6.777,13 € = desglose del endpoint al céntimo** (`nuevo 0 · recurrente
6.777,13`), badges emerald/sky por fila y desglose respetando filtros. El badge "Nuevo" no tiene
  caso en los datos actuales; aparecerá con la próxima venta sin cobrar.
- **Probado** vía arnés `/tmp/qa-gate` (árbol exacto local reconstruido con `git archive` + parche
  del WIP): format, lint y typecheck **verdes**; **881/882 tests**. El único fallo
  (`esquema-tenant-invariante`, tipos generados vs BD viva: falta `Annotations`) es **preexistente
  y ambiental** — la unidad no toca `database-generated.ts` ni ese test.

**Hallazgos que el relevo debe conocer.**

1. **`origin/main` avanzó y SOLAPA** (`b27edac` → `949637f`, ≥15 commits: #208–#221). El **#211 ya
   implementa la exención** `pays_commissions` con su migración `_repo_sync` (el `1ec1447` local es
   probablemente descartable al rebase, comparar diffs) y el **#213 tocó comisiones futuras**
   (conflicto esperado en el route con `ce57c3b`+`d219974`).
2. **Doble sesión QA en el navegador de preview**: una cookie httpOnly heredada de otra cuenta QA
   de un hilo anterior convivió con el login browser-side; los APIs server-side resolvían el
   usuario equivocado → 404 "Subcuenta no encontrada" en endpoints correctos. Diagnosticado
   comparando el `sub` del JWT de la cookie server-side con el usuario del email en `auth.users`.
   Lección: antes de diagnosticar la app (o declarar una anomalía de datos como Adspend=0),
   verifica que la sesión que ve el server es la cuenta que crees — un 0 pintado puede ser solo
   una página que no llegó a cargar sus datos.
3. **El clon `/tmp/growthops-preview-3003` está disputado**: un agente Claude Code trabajaba en él
   durante esta sesión (escribió ficheros en vivo) y mezcla `origin/main` avanzado con
   experimentos — **no es fuente de verdad**. La validación se hizo en `/tmp/qa-gate` (efímero,
   borrable; su `node_modules` está enlazado al del clon).
4. **Sandbox degradado**: node/npm no arrancan con cwd en el repo (EPERM `uv_cwd`, degradación
   progresiva hasta bloqueo casi total); git/tar/sed/launchd sí funcionan. Receta que funcionó:
   `git archive HEAD | tar -x -C /tmp/qa-gate`, `git diff > /tmp/wip.patch` + `git apply` en el
   arnés, `node_modules` enlazado y Quality Gate vía job launchd efímero (ya retirado).

**Siguiente acción exacta**: rebase de la serie local sobre `origin/main` — (a) comparar `1ec1447`
con el #211 y descartarlo si es equivalente; (b) adaptar el desglose nuevo/recurrente (`ce57c3b` +
`d219974`) al route de futuras que dejó #213; (c) regenerar tipos (`npm run tipos:bd`) para calmar
el invariante; (d) Quality Gate verde → push y PR.

**Hipótesis Adspend=0 en unit-economics: CERRADA Y REFUTADA (25-sep).** Sonda SQL de solo-lectura
(`.claude/tmp/ref-adspend-cero.mjs`, consolidada y re-ejecutable): las 3 campañas de septiembre de
`act_2204892919779781` EXISTEN en `campaigns` (3/3) con el `account_id` bien guardado, la cuenta
está seleccionada en `META_AD_ACCOUNT_ID`, hay gasto real (919,68 € en la daily de sept;
3.711,50 € acumulado en `campaigns.adspend`, 10/10 campañas del tenant en esa cuenta), el JOIN
diario↔campaña cuadra y nada se trunca (160 filas vs cap 49.999; daily al día). Si la UI llega a
pintar 0, la causa es de entorno de visualización (sesión/auth equivocada — ver hallazgo 2 — o
preview con código/`env` desfasado), no de datos. Siguiente comprobación natural: ver el CAC en
unit-economics con sesión limpia de QA WDC (≈919,68 € de gasto sept).

**Sigue pendiente** (backlog en `PENDIENTES.md`): dual facturación vs cash en unit-economics
(CAC solo donde haya adspend del periodo, sin inventar ceros).

**WIP sin commitear**: `.freebuff/run.md`, `.gitignore` y este documento.

## Cierre de consolidación — 2026-09-22

**Estado publicado:** `origin/main` está en `c2c3e6a33a847b9d3220b9783a01106dc87f73c8`, commit squash de la PR #173 (`docs: consolidate handoff and user blockers`). Contiene la PR #172 (`269754f`) de custom fields/hardening y la PR #171 (`24a9646`) de coordinación. Las tres ramas remotas fueron eliminadas. Los checks de código de #171 y #172 (quality, gitleaks, build y Smoke E2E) terminaron en verde; #173 solo cambió documentación y no generó un workflow nuevo por `paths-ignore`. No se aplicó manualmente ninguna migración en producción.

**Regla de verdad:** el checkout compartido `claude/constitucion-y-fases` sigue en `2af651a` y conserva WIP local de varias áreas; no se ha publicado ni mezclado automáticamente. No debe afirmarse que "todo" el trabajo de las hebras está en `main` hasta separar cada bloque, probarlo y fusionarlo como PR atómico. No hacer `git reset`, `git clean`, `git add -A` ni copiar desde `/tmp` sobre esa carpeta.

**Aprendizajes incorporados:** verificar siempre `origin/main` y el merge-base antes de editar; una sola rama/PR por unidad; pathspec explícito al commitear; diagnosticar CI por SHA final y no por runs cancelados; comprobar esquema vivo antes de escribir SQL o queries; ejecutar `BEGIN … ROLLBACK` funcional antes de aplicar migraciones; no convertir fallos de fuente en ceros; no guardar PII, tenants, clientes o credenciales en código/documentación; y distinguir inspeccionado, probado y verificado en producción.

**Bloqueo conocido:** sigue pendiente el dry-run SQL en QA de `cleanup_custom_field_values()` tras revocar `EXECUTE` público: comprobar trigger, limpieza JSONB y rechazo de RPC directa. La migración no se ha aplicado manualmente en producción.

**Trabajo de las hebras referenciadas que NO se puede declarar publicado sin un PR/SHA verificable:** integraciones Hotmart/TikTok/Instagram DM, VSL V1/V2, callback OAuth de YouTube, trazabilidad IA de facturas, comisiones por lote, adjuntos de contratos, custom fields del WIP compartido y cualquier migración creada localmente. Revisar cada bloque contra `git log origin/main`, no confiar en mensajes de sesiones anteriores.

**Siguiente relevo:** trabajar únicamente desde un checkout limpio de `origin/main`; reclamar el área en el tablero; separar primero seguridad/migraciones, después integraciones con credenciales reales y por último UX; cada bloque debe incluir regresión, quality/build proporcional, CI por SHA y evidencia de deploy si aplica.

## Candidato aislado de custom fields — 2026-09-22

Checkout creado desde `origin/main` (`2ec86f5`), sin commit ni push. El diff intencionado contiene únicamente: aislamiento de cuotas/cobros/comisiones por `sale_id` y `tenant_id` en la ficha, regresiones focales de custom fields, y la migración `20260922130000_revoke_custom_field_cleanup_execute.sql`. La migración canónica `20260921200000_contact_custom_fields.sql`, la API y los tipos ya existen en `origin/main`; no se duplican.

Quedan expresamente fuera contratos, colaboradores, RAG, facturación, IA, integraciones, dashboards, archivos generados y secretos. Validación pendiente: ejecutar tests, typecheck, formato y un dry-run QA de la revocación antes de abrir PR. No afirmar que la revocación está aplicada en producción hasta verla en la lista de migraciones y confirmar que el trigger sigue limpiando `contacts.custom_fields`.

> **Lee esto entero antes de tocar nada.** Este documento es el punto de coordinación entre los
> agentes que trabajan en el proyecto (Claude Code, Freebuff, Codex, Copilot). Debajo de la sección
> "Estado" hay un histórico por hebras que se conserva como registro; lo vigente es lo de arriba.

## CODEX — DASHBOARD & METRIC AUDIT

**2026-09-25 — EN CURSO, NO CERTIFICADA.** Base `7a150cc`; rama única `codex/dashboard-metric-audit`. Matriz: [DASHBOARD_AUDIT.md](../DASHBOARD_AUDIT.md). Plan: [DASHBOARD_CORRECTION_PLAN.md](../DASHBOARD_CORRECTION_PLAN.md). No confundir inspección de código con revisión visual completa.

### COMPLETED

- Skills de marketing/copywriting y sales-engineering del proyecto, MONEY/METRICS y contratos existentes revisados.
- Inventario por rutas; trazabilidad de métricas críticas de dashboard, analytics, funnels, marketing, CRM, ventas, comisiones, finanzas, delivery y Ask.
- Consultas de producción de solo lectura: cobertura, asignación, estados, monedas y jobs. Evidencia real comunicada privadamente; documentos sin datos de tenant.
- Prueba de lectura RLS con rol autenticado de colaborador y rollback: scope excesivo demostrado (F01). Endpoints privilegiados revisados (F02); HTTP por rol pendiente.
- Reproducciones sintéticas: reserva abierta, cobro pendiente, moneda ignorada y refund de cobro antiguo. No se modificaron datos, roles, políticas ni integraciones.
- Quality local PASS: format/lint/typecheck, unit 902 pass / 3 skipped / 0 fail, métricas 729 pass. Build PASS; knip informativo ejecutado. Sin E2E ni browser del build modificado. Producción aún anterior.
- Browser admin: paneles principales, campañas/Meta, Instagram, CRM/ventas/comisiones, finanzas/cohortes, alumnos/CSM/bajas, Data Health, contenido/Setting AI. Interacciones y pendientes exactos en DASHBOARD_AUDIT.md.
- Incidente Ver como: contrato ocultó retorno; salida dejó cookie auth HttpOnly. Se eliminó únicamente sesión local defectuosa, usuario volvió a iniciar sesión y dashboard admin verificado. No repetir impersonación. F21 código pendiente.

### SAFE FIXES APPLIED

- `lib/ai/agent/tools.ts`: HEAD de contactos devuelve count, no filas; Ask ahora conserva total/0/null. Test nuevo `tests/metrics/agent-overview-count.test.mjs` falló en 12 y 0 antes, pasa después.
- F19: filtros tenant en dashboard/unit-economics/finanzas resumen,P&L,cohortes,proyección; usuarios por membresía. F20: CTR multiplicado por 100. Regresiones en tests/metrics/dashboard-tenant-scope.test.mjs (dos tenants y n=0).
- Documentos actualizados F01–F25. Correcciones en rama, sin despliegue. CRM/alumnos/selectores globales y seguridad siguen pendientes.

### USER ACTION REQUIRED

- Admin ya operativo. Roles restantes requieren acceso existente de prueba; no firmar contratos ni ampliar permisos.
- Confirmar setters y mapping real de citas/ventas sin asignar; confirmar enlaces venta-cita y asistencia provisional con evidencia. Preparar lotes privados, jamás IDs reales en Git.
- Indicar inicio esperado de histórico por fuente/cuenta para poder cuantificar huecos; primer registro importado no demuestra completitud.

### EXTERNAL BLOCKERS

- Colaborador bloqueado en UI por contrato; no omitirlo. Mobile, exports y otros roles siguen sin validar.
- Conversaciones orgánicas sujetas a acceso del proveedor. Logs de timeout y éxito mezclados requieren revisión por job, no un diagnóstico global de integración rota.

### BUSINESS DECISIONS REQUIRED

- Pendientes de MONEY (modo bruto/atribuible y fuente FX, billed/recognized/clawback cuando se activen).
- Grano clientes únicos vs ventas en cohortes, close rate total vs cualificado y ventanas de maduración por oferta/canal. No sustituir definiciones por benchmark.

### FINDINGS BY PRIORITY

- **P0 F01–F02:** colaborador lee equipo por RLS; APIs Funnels/VSL usan privilegio sin scope de rol suficiente. Coordinar carril de seguridad antes de migrar.
- **P1 F03–F10,F13:** reservas contadas de forma distinta; FX ausente; refunds/fechas y cash heterogéneos; filtros del resumen; población del funnel; diagnóstico sin gates; cohortes inmaduras; capa AI divergente; errores como cero financiero.
- **P2 F11–F12,F14–F18:** mapping/asistencia/histórico; fronteras temporales; proyección/morosidad; filtros atribución; control Data Health usa name no seleccionado; delivery no acredita retención.
- **P0 F19:** datos de otra subcuenta en panel seleccionado, fix local parcial. **P1 F20:** CTR, fix local. **P2 F21–F23:** retorno de sesión, ratios sin muestra, webhook sin actividad.
- **P3:** desktop revisado parcialmente; gastos tiene etiquetas recortadas y dashboard prioriza tabla de comisiones sobre KPIs. Responsive pendiente.

### DATA GAPS

Asignaciones y enlaces incompletos, notas provisionales, fuentes de vídeo/conversaciones sin datos y fecha histórica esperada sin acreditar. Alcance exacto en plan. **Ningún hallazgo clasificado como problema real de negocio fuera de KPI.** Orden obligatorio: definición → fuente → completitud → periodo → maduración → asignación → cálculo → benchmark orientativo.

### NEXT RECOMMENDED WORK

1. Resolver P0 con dry-run y contrato por rol; no confiar en UI.
2. Funnels desktop/móvil ya observado: F24 ancho=1 cuando primera etapa cero; F25 HTTP400 con sintaxis NOT sospechosa. Sin fix aún. Unit-economics móvil solo cabecera/filtros (sin overflow); viewport restaurado. Continuar eventos/socios/Brief/integraciones/recursos/Person360, roles/exports. Sesión admin activa, no Ver como.
3. Corregir P1 en unidades pequeñas, comparar UI/API/AI con mismo scope y datos sintéticos.
4. Obtener mappings/fechas humanas y ejecutar backfill auditado en unidad separada.
5. Actualizar scorecard y cerrar solo al verificar todos los módulos/roles críticos. La auditoría permanece abierta.

### CONCURRENCY NOTES

Checkout alternativo antiguo conservado intacto: WIP de comisiones, dashboard de colaborador, clasificación nuevo/recurrente y documentación de otros agentes. Migración/gastos `20260922100000` y tipos BD reclamados por Claude Code: no tocados. No reset, stash, rebase ni force push. No se desplegó ni fusionó este trabajo.

## Resultado — PR #364 (5-oct): bandeja cruza sola cuotas y suscripciones de Stripe

Fusionado `fix/bandeja-cruce-automatico` (merge `6d5ef15`, CI success para `96c7b08`, rama borrada).
Responde a la petición repetida del propietario: en la bandeja de cobros ya no hay que seleccionar a
mano que un pago es una cuota. Sin Price ID mapeado, el GET de la bandeja enriquece cada venta
abierta del contacto con su siguiente cuota pendiente según `planCuotasDeVenta` (calendario real o
derivado FIFO, una sola query `in`) y `suggestPayment` propone `existing` con la cuota exacta cuando
el importe coincide (±0,01 €) con una única venta; recurrente + única venta abierta se propone aunque
el importe no encaje (con aviso); varias cuotas exactas = ambigüedad nombrada, no se elige. La
evidencia Stripe incluye ahora estado vivo de la suscripción (`status`, `cancel_at_period_end`,
periodo en curso) también para checkouts de suscripción, y la UI muestra «Suscripción en Stripe:
activa hasta X / termina el X / cancelada» y «Cuota reconocida: nº N de M». La sugerencia nunca
registra sola; resolve valida identidad e importe en vivo como hasta ahora.

Verificado localmente (EPERM: arneses /tmp/go-clone y /tmp/qa-close): payment-recognition 17/17 (7
tests nuevos), 9 suites vecinas Stripe/pagos/reservas 54/54, suite completa 1383/1387 (único fallo:
apify-retry, ambiental del node local 26 — parameter properties sin transform — reproducido idéntico
sobre main), test:metrics 783/783, tsc limpio, prettier canónico, eslint limpio en los ficheros
tocados. Pendiente NO confirmado: deployment de Vercel (rate-limited desde el 4-oct; comprobar que
main tiene deployment READY antes de afirmar despliegue). Pendiente de datos: `stripe_price_map`
sigue vacío — mapear los Price IDs reales eliminaría el último tramo manual (venta nueva de una
suscripción). La venta sin closer del 3-oct sigue requiriendo corrección manual.

## Tablero de reclamaciones (en curso AHORA)

**CODEX — DASHBOARD & METRIC AUDIT (25-sep):** COMPLETADA — la auditoría y el plan corregido ya
están en `main` ([DASHBOARD_AUDIT.md](DASHBOARD_AUDIT.md),
[DASHBOARD_CORRECTION_PLAN.md](DASHBOARD_CORRECTION_PLAN.md)); la rama `codex/dashboard-metric-audit`
no existe en local ni remoto. Retirada de reclamación activa el 24-oct.

Carriles y reglas en `AGENTS.md` › "Trabajo en paralelo". **Antes de empezar, añade tu fila; al
fusionar, bórrala.** Si lo que vas a tocar está aquí a nombre de otro, no lo toques.

| Agente      | Qué                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Rama                                                                              | Toca                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Desde  |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Buffy       | **Seguimiento: carga progresiva de 20 en 20 en la vista Tabla** — FUSIONADO Y DESPLEGADO (PR #889, merge `2fe13adb`; CI completo en verde: calidad, build y Smoke E2E). La vista Tabla muestra 20 filas y crece de 20 en 20 con el botón «Mostrar 20 más», con prueba de regresión. El bloqueo de CI era deriva de tipos ajena (tablas nuevas ya aplicadas en producción desde la rama de recobros): resuelto con los PR #894 (9 tablas de calidad de clases y gamificación) y #895 (4 tablas de reseñas, vídeos y referidos), ambos fusionados tras verificar en producción RLS activa, `tenant_id` NOT NULL y política `*_tenant_isolation` RESTRICTIVE. Deployment de producción `Ready` y `https://app.scalixsystems.com/` responde 200. No verificado visualmente en navegador.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `fix/pipeline-tabla-progresiva`, `fix/tipos-bd-drift-p3`, `fix/tipos-bd-drift-p5` | `app/[tenant]/crm/seguimiento/page.tsx`, `tests/crm-kanban.test.mjs`, `lib/types/database-generated.ts`, `tests/fixtures/tablas-con-subcuenta.json`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 22-dic |
| Buffy       | **Producto P1 (ficha del alumno y su formación + hub de recursos)** — HECHO. El alumno sigue saliendo de `sales` + `contacts` (sin duplicar identidades ni inventar ventas). Migración `20261222180000_student_formations_hub.sql` aplicada y registrada en producción (dry-run y sonda con rollback 11/11: alta, token, unique por venta, CHECK https, recurso, FK cruzada, borrado de etapa → `step_id` null, cascade, privilegios, RLS restrictiva por subcuenta e índices); tipos y fixture de tablas regenerados. `student_formations` guarda programa, edición, cohorte, fecha, plataforma, enlace https, token UUID privado y acceso activo; `student_hub_resources` guarda recursos https por etapa del journey, ordenados y con `ON DELETE SET NULL (step_id)`. APIs de gestión con `autorizaAlumnos` y filtro de tenant: listado/alta/edición/borrado, regenerar token, recursos (posición automática y preservada en PATCH) e importación CSV idempotente por `sale_id` o email único (rechaza sin venta o email ambiguo, errores por fila, máx. 200). Hub público `/hub/<token>` con API sin sesión, rate limit, `Cache-Control: no-store`, sin datos internos y 404 genérico si el acceso está inactivo, la venta cancelada o el acceso revocado. Pantalla `/students/formaciones` con KPIs, búsqueda/filtros, alta/edición, recursos agrupados, enlace/copiar/regenerar e importar CSV; enlace desde Alumnos; ruta pública en middleware, ítem de nav y permiso. El listado pagina todas las lecturas con `fetchAllRows` (ventas sin tope de 500, orden estable por fecha e id) y declara `muestra_completa`/`ventas_truncadas`; la pantalla avisa si una lectura agota el máximo de páginas para no presentar KPIs parciales como completos. Code review: corregidos tipos del recurso y validador CSV, `no-store` en 429, enlace «Volver» con objetivo táctil de 44 px en móvil; sin fugas de token/email en el hub público. Revisión de aislamiento: todas las lecturas de P1 filtran `tenant_id` también en las relaciones (`sales`, `contacts`, `products`, `payment_plans`) y el mapeo de gestión y el hub público verifican que la venta y el contacto sean de la misma subcuenta; auditoría de producción: 0 ventas con producto, plan o contacto de otra subcuenta. INSPECTED: ruta pública y de gestión, RLS, CSV, aislamiento y UI revisados. Barrido de referencias heredadas de marcas anteriores: 0 coincidencias en código, tests, migraciones (solo comentarios) y documentación; `docs/PORTABILIDAD_MODULOS.md` sustituye al documento anterior. TESTED: tests acotados 76/76 (P1, students-journey, aislamiento-cierre-tenant, esquema-tenant-invariante, ghl-conversaciones, instagram-conversation-metrics y lanzamiento-calidad), prettier/eslint en tocados, `tsc --noEmit` y `npm run build` OK. (El aviso de muestra parcial no se re-verificó visualmente en navegador.) VERIFIED en navegador real con admin QA y QA temporal ya limpiado (0 formaciones, 0 recursos, 0 contactos y 0 pasos): alta de formación desde la UI, recursos por etapa, importación CSV (1 creada + 1 actualizada y luego 2 actualizadas, sin duplicar), regenerar token (viejo 404 / nuevo 200), acceso desactivado 404 / activado 200, venta revocada 404 / restaurada 200, API sin sesión 401 y página admin 307 a login; escritorio 1440×900 y móvil 390×844 sin desbordes por métricas DOM. Capturas locales de P1 retiradas tras la revisión para no dejar datos de subcuentas; QA temporal limpiado. | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261222180000_student_formations_hub.sql`, `lib/students/formaciones.ts`, `lib/students/formaciones-servidor.ts`, `app/api/[tenant]/evergreen/students/formations/**`, `app/api/public-hub/[token]/route.ts`, `app/[tenant]/students/formaciones/page.tsx`, `app/[tenant]/students/page.tsx`, `app/hub/[token]/page.tsx`, `components/students/HubAlumnoPublico.tsx`, `middleware.ts`, `lib/nav.ts`, `lib/auth/permissions.ts`, `lib/types/database-generated.ts`, `tests/student-formaciones-hub.test.mjs`, `tests/fixtures/tablas-con-subcuenta.json`, `tests/ghl-conversaciones.test.mjs`, `tests/instagram-conversation-metrics.test.mjs`, `lib/launch/{calidad,lanzamientos,webhook}.ts`, `docs/PORTABILIDAD_MODULOS.md`, `docs/A0-CIERRE-AUDITORIA.md`, `docs/HANDOFF_LANZAMIENTOS_COLD_CALLING.md`, `CHANGELOG.md`, comentarios de `supabase/migrations/{20261023100000_lanzamientos,20261031120000_launch_content,20261221120000_recobros}.sql`, `docs/ACTIVE_HANDOFF.md` | 22-dic |
| Buffy       | **Cold calling CC-5 (fix sincronización con gasto de nómina)** — HECHO. Decisión: la factura de comisiones adjunta a un gasto de nómina (`auto_source = salary:<persona>`) SÍ debe sincronizarse, porque la ruta canónica le adjunta la factura cuando ese gasto existe y es el que Finanzas puede marcar pagado. La migración `20261222170000_cold_calling_facturacion_gasto_nomina.sql` reemplaza `sincronizar_gasto_factura_comision` para reconocer `commission_invoice:%` y `salary:%`: al pagar el gasto de nómina marca la factura `pagada` (con revisor/pagador si no constaban); al devolverlo a pendiente la revierte a `aprobada`/`recibida`; no toca facturas rechazadas; mantiene la protección `app.factura_comision_interna`. Además, `POST /commissions/invoices` rechaza con 409 adjuntar una factura a un gasto de nómina ya pagado antes de llamar a la IA. Migración aplicada y registrada en producción (dry-run y sonda con rollback 7/7: pago, reversión, rechazada intacta, aislamiento por persona y regresión `commission_invoice:`; post-aplicación 7/7 y `prosrc` instalado verificado). INSPECTED: trigger, ruta y permisos revisados. TESTED: tests acotados 89/89, prettier/eslint en tocados, `tsc --noEmit` y `npm run build` OK. VERIFIED: efecto en catálogo de producción y sonda; QA temporal limpiado (0 filas). Sin cambios de UI.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261222170000_cold_calling_facturacion_gasto_nomina.sql`, `app/api/[tenant]/evergreen/commissions/invoices/route.ts`, `tests/cold-calling-facturacion.test.mjs`, `docs/ACTIVE_HANDOFF.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 22-dic |
| Buffy       | **Cold calling CC-5 (facturación por caller)** — HECHO. Extiende el flujo canónico `commission_invoices` + `expenses` sin segundo sistema: la cold caller ve su informe real del mes (llamadas, seguimientos y ventas) en `/comisiones`, se congela en `caller_report` al enviar la factura y dirección lo ve en la tabla; aprobar / rechazar (con motivo) / pagar pasan por `PATCH /commissions/invoices` y la RPC transaccional `revisar_factura_comision` (service_role), que actualiza factura, gasto vinculado (`needs_review`, `pagado`/`paid_at`), metadatos y `audit_logs`; es idempotente. Migración `20261222160000_cold_calling_facturacion.sql` aplicada y registrada en producción (22-dic; dry-run OK y sonda rollback 29/29: transiciones, motivo obligatorio, idempotencia sin auditoría duplicada, gasto vinculado, sync desde Gastos, trigger contra updates authenticated, CHECK de estado, tenant ajeno y permisos). Revisión de código (INSPECTED): corregido error de red en revisión y ajustados estados/badge y línea de informe sin cortes; permisos admin/director y triggers protectores. Checks (TESTED): tests nuevos y de comisiones/roles 88/88, eslint y prettier en tocados, `tsc --noEmit` y `npm run build` OK. Revisión visual en navegador real con QA temporal ya limpiado y rol restaurado (VERIFIED; capturas ignoradas en `verificacion-visual-cc/cc5-admin-antes.png`, `cc5-admin-rechazo-form.png`, `cc5-admin-rechazada.png`, `cc5-admin-aprobada.png`, `cc5-admin-pagada.png` y `cc5-caller-informe.png`; móvil 390×844 sin desbordes por métricas DOM): informe 7 llamadas / 3 seguimientos / 0 ventas, rechazo con motivo visible, aprobación y pago con toast y gasto en `pagado`, y vista de la caller con informe y estado; QA en 0 filas y rol `closer` restaurado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261222160000_cold_calling_facturacion.sql`, `lib/commissions/factura-revision.ts`, `lib/cold-calling/facturacion.ts`, `app/api/[tenant]/evergreen/commissions/invoices/{route,reporte/route}.ts`, `components/commissions/CommissionInvoicePanel.tsx`, `components/collaborators/PanelVisual.tsx`, `tests/cold-calling-facturacion.test.mjs`, `docs/ACTIVE_HANDOFF.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 22-dic |
| Buffy       | **Cold calling CC-4 (atribución tardía)** — HECHO. Añade `sales.attributed_launch_id` (FK a `launches` con `ON DELETE RESTRICT`, índice parcial) y RPC transaccional `atribuir_venta_lanzamiento` (service_role) que exige motivo 1–2000, venta activa, lanzamiento activo y asignación de cold calling; actualiza la venta e inserta `audit_logs` (`entity_type='sale'`, `action='attribute_launch'`, antiguo/nuevo y motivo) en la misma transacción; es idempotente y un trigger bloquea cambios directos de `authenticated`. El informe del lanzamiento y la lista de ventas del panel usan la atribución explícita (incluidas ventas de contactos no apuntados y excluidas del lanzamiento de origen); fechas, importes y comisiones no cambian (`sincronizarComisionesColdCalling` y panel de la cold caller siguen con el lanzamiento de origen). Migración `20261222150000_cold_calling_atribucion_venta.sql` **aplicada y registrada en producción** (22-dic; dry-run OK y sonda de comportamiento con rollback 17/17 OK: validaciones, idempotencia sin auditoría duplicada, auditoría antigua/nueva, fechas/importe intactos, trigger contra UPDATE authenticated, permisos y FK RESTRICT). Revisión de código (INSPECTED): corregido desborde horizontal de la tabla en el panel pasando las ventas a lista apilada con botón táctil de 44 px, y «Necesitan atención» sigue ocultando contactos con venta aunque se atribuya a otro lanzamiento. Checks (TESTED): tests de cold calling, atribución y lanzamiento 70/70, eslint y prettier en tocados, `tsc --noEmit` y `npm run build` OK. Revisión visual en navegador real con QA temporal ya limpiado (VERIFIED; capturas ignoradas en `verificacion-visual-cc/cc4-antes.png`, `cc4-motivo.png`, `cc4-despues-anterior.png`, `cc4-activo-ventas.png` y `cc4-movil.png`; escritorio 1280×720 y móvil 390×844 sin desbordes): motivo deshabilitado/obligatorio, atribución real con toast, venta movida del lanzamiento anterior al activo, badge «Atribuida a este lanzamiento», auditoría en BD y API del informe 0→1 mientras la comisión sigue en 50 €; limpieza QA con 0 filas restantes y rol temporal restaurado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261222150000_cold_calling_atribucion_venta.sql`, `lib/cold-calling/{atribucion,comisiones,panel}.ts`, `lib/launch/conversiones.ts`, `lib/launch/informe-datos.ts`, `app/api/[tenant]/evergreen/cold-calling/manager/route.ts`, `app/[tenant]/cold-calling/page.tsx`, `components/cold-calling/tipos.ts`, `lib/types/database.ts`, `tests/cold-calling-atribucion.test.mjs`, `docs/ACTIVE_HANDOFF.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | 22-dic |
| Buffy       | **Cold calling CC-3 (reagenda con trazabilidad)** (plan 2026-12, `docs/PLAN_MEJORAS_IAWINERS.md`): la cold caller reagenda desde la ficha del lead reutilizando la reagenda canónica (`appointments/reschedule` + `calendly/availability`), sin duplicar ruta. Autorización de `cold_caller` (lead de su cartera) y `cold_calling_manager`; la cita se actualiza en una transacción (`registrar_reagenda_cita`) que guarda fecha/estado anteriores y nuevos en `audit_logs`, reinicia la confirmación de cold calling del lead y deja `calendly_cleanup_pending` marcado antes de cancelar el evento viejo (el cron diario reintenta si falla). Migración `20261222140000_cold_calling_reagenda.sql` **aplicada y registrada en producción** (22-dic; dry-run y sonda de comportamiento con rollback 13/13 OK: fecha/estado anteriores y nuevos en `audit_logs`, reset de confirmación con evento, `calendly_cleanup_pending` y condición de concurrencia). Revisión de código aplicada (INSPECTED): permisos de cartera, RPC transaccional, cancelación Calendly con 3 intentos y reintento por cron, modo manual cuando no hay Calendly y fecha manual segura. Checks (TESTED): tests de cold calling 56/56, eslint y prettier en tocados, `tsc --noEmit` y `npm run build` OK. Revisión visual en navegador real con QA temporal ya limpiado (VERIFIED; capturas ignoradas en `verificacion-visual-cc/cc3-escritorio.png` y `cc3-movil.png`; escritorio 1440×1000 y móvil 390×844 sin desbordes): reagendar cita manual desde la ficha, toast y cita actualizada, ficha refrescada y confirmación reiniciada a «Hablado» (`confirmed_at` null, evento y auditoría en BD); la cancelación real contra Calendly no se ejecutó (sin token QA), cubierta por sonda y tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261222140000_cold_calling_reagenda.sql`, `lib/cold-calling/reagenda.ts`, `lib/cold-calling/{panel,policy}.ts`, `app/api/[tenant]/evergreen/appointments/reschedule/route.ts`, `app/[tenant]/llamadas/page.tsx`, `components/cold-calling/*`, `tests/cold-calling-reagenda.test.mjs`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 22-dic |
| Buffy       | **Cold calling CC-2 (capturas de llamada)** (plan 2026-12, `docs/PLAN_MEJORAS_IAWINERS.md`): tabla `cold_calling_evidences` y bucket privado `capturas-llamadas` con ruta idempotente `<tenant_id>/<assignment_id>/<evidence_id>.<ext>`. La cold caller sube capturas desde la ficha del lead con enlace firmado; solo hay una captura pendiente por lead y reintentar la subida reutiliza la misma fila y ruta. El estado `pendiente` bloquea el cambio de estado del lead; al confirmar pasa a `subida` y se revisa a mano (aprobada/rechazada, sin IA) desde el panel del equipo. Migración `20261222120000_cold_calling_evidencias.sql` **aplicada y registrada en producción** (22-dic; dry-run y sonda con rollback OK: unique pendiente por lead, checks de estado/ruta/tamaño/revisión, bucket privado, RLS restrictiva sin grants a anon/authenticated y FKs con índice líder). Revisión de código aplicada: sin código muerto; las pendientes se leen siempre aunque superen el límite de 200; la carrera de preparación (23505) reutiliza la pendiente y limpia la ruta anterior; el error del trigger se responde 409; reasignar borra también los objetos pendientes; el gestor puede quitar pendientes atascadas (acción `captura_descartar` y botón «Quitar»). Migración `20261222130000_cold_calling_evidencias_endurecimiento.sql` **aplicada y registrada en producción** (22-dic; dry-run y sonda con rollback OK): bucket con límite 8 MB/4 MIME, sin políticas propias de `storage.objects`, y trigger `cold_calling_assignments_evidencia_pendiente` que bloquea el cambio de estado con captura pendiente sin estorbar la reasignación. Revisión visual en navegador real (escritorio 1440×1000 y móvil 390×844, con datos QA ya limpiados; capturas ignoradas en `verificacion-visual-cc/cc2-*`): subida real con enlace firmado (PUT 200 + confirmar 200), Ver con URL firmada 200, bloqueo del estado el pendiente y desbloqueo al «Quitar», y revisión manual en panel (Aprobar/Rechazar/Quitar/Ver); la ficha cabe sin desbordes y la tabla del panel cabe en escritorio y mantiene scroll horizontal en móvil. Pruebas enfocadas: 52/52; prettier, eslint, tsc y `npm run build` OK.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261222120000_cold_calling_evidencias.sql`, `supabase/migrations/20261222130000_cold_calling_evidencias_endurecimiento.sql`, `lib/cold-calling/{evidencia-reglas,evidencias,operaciones,panel}.ts`, `app/api/[tenant]/evergreen/cold-calling/{route,manager/route}.ts`, `app/[tenant]/{llamadas,cold-calling}/page.tsx`, `components/cold-calling/tipos.ts`, `tests/cold-calling-capturas.test.mjs`, `tests/fixtures/tablas-con-subcuenta.json`, `docs/ACTIVE_HANDOFF.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 22-dic |
| Buffy       | **Cold calling CC-1 (arreglos de uso)**: reparto sin leads duplicados (últimos 9 dígitos de teléfono + email, contra lo ya asignado y dentro de la tanda); nota y estado en una sola petición idempotente (repetir el mismo estado no suma intentos ni eventos); orden estable de la lista con desempate fijo; móvil con botones de 44 px y campos de 16 px en las pantallas de llamadas y del equipo. Sin migración.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `feat/recobros-base-csv`                                                          | `lib/cold-calling/{reparto,operaciones,orden,panel}.ts`, `app/api/[tenant]/evergreen/cold-calling/route.ts`, `app/[tenant]/{llamadas,cold-calling}/page.tsx`, `components/ui/{search-box,sheet}.tsx`, `tests/cold-calling-uso.test.mjs`, `docs/ACTIVE_HANDOFF.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 21-dic |
| Buffy       | **Recobro con agencias (plan 2026-12, RC-1 a RC-5)**: núcleo común para cualquier agencia (tablas `recovery_agencies`, `recovery_cases`, `recovery_case_items`, `recovery_events`, `recovery_exports` con RLS por subcuenta), lógica pura de deuda vencida/transiciones/CSV, rutas API y pestaña Recobro dentro de Morosidad. Migración `20261221120000_recobros.sql` **aplicada y registrada en producción** (21-dic; dry-run OK). RC-2 CSV (exportación e importación con vista previa). RC-3: envío del informe CSV por correo, manual y por cron `cron/recobros-email` (lunes 09:00 UTC). RC-4: canal API genérico por agencia (URL HTTPS, rutas y token cifrado en `recovery_agencies.config`, nunca atado a una empresa), interfaz `exportar` / `sincronizarEstado` / `importarResultado`, interruptor por subcuenta `RECOBROS_API_ACTIVA` en Integraciones (apagado por defecto), reclamo atómico y reversión si falla, sincronización diaria `cron/recobros-api` (08:15 UTC) con presupuesto y una única puerta de aplicación (`aplicarFilasResultado`, compartida con CSV). Migración `20261221130000_recobros_api.sql` **aplicada y registrada** (21-dic): CHECK de `recovery_exports.tipo` ampliado, `external_id` único por subcuenta+agencia e índice de casos abiertos por agencia. RC-5: al confirmar «recuperado» se registra el cobro en `collections` con referencia única `recobro:<caso>` (solo si importe > 0 y moneda EUR; comisiones canónicas del cobro), la comisión de la agencia (campo «Comisión de la agencia (%)» en la agencia) va a `expenses` con `auto_source` único `recobro:<subcuenta>:<caso>`, y se restaura el acceso si estaba pausado. Pausa/restauración de acceso con el flujo canónico de GHL (`fireCourseAccessWebhook`, `sales.course_access_*`), interruptor por subcuenta `RECOBROS_PAUSA_ACCESO` (apagado por defecto) para la pausa al enviar (CSV/correo/API) y restauración automática, y botones manuales «Pausar acceso» / «Restaurar acceso» por caso. Los efectos son idempotentes y sus avisos se muestran en la importación/sincronización. Migración `20261221140000_recobros_cobro_acceso.sql` **aplicada y registrada** (21-dic): columnas `importe_recuperado`, `fecha_recuperado`, `collection_id`, `agency_expense_id`, `access_paused_at`, `access_restored_at` e índices de las dos FK nuevas.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261221120000_recobros.sql`, `supabase/migrations/20261221130000_recobros_api.sql`, `supabase/migrations/20261221140000_recobros_cobro_acceso.sql`, `lib/recovery/*`, `tests/recobros-impacto.test.mjs`, `lib/recovery/*`, `app/api/[tenant]/evergreen/collections/recovery/**`, `app/api/[tenant]/evergreen/cron/recobros-{email,api}/route.ts`, `components/finanzas/RecobroView.tsx`, `app/[tenant]/finanzas/morosidad/{layout.tsx,recobro/page.tsx}`, `lib/nav.ts`, `lib/integrations-catalog.ts`, `lib/integrations/health.ts`, `lib/ops/sync-health.ts`, `vercel.json`, `tests/recobros-base.test.mjs`, `tests/recobros-api.test.mjs`, `docs/ACTIVE_HANDOFF.md`                                                                                                                                                                                                                                                                                                             | 21-dic |
| Freebuff    | Cierre de dependabots: 3 PR abiertos — #630 grupo minor (checks verdes), #631 y #632 bumps mayores (revisar CI antes de fusionar). Fusionar por familias, no en lote                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `main` + ramas dependabot                                                         | `package.json`/lock y `dependabot.yml` (solo vía dependabot)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 23-oct |
| Freebuff    | ~~Retirar el acta `audit_logs` de la limpieza E2E~~ HECHO (PR #638 fusionado 24-oct, CI verde, rama borrada); fila se retira al escribir el relevo                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `chore/e2e-cleanup-sin-acta`                                                      | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 24-oct |
| Freebuff    | VSL UI: ~~play instantáneo + miniatura dinámica con segmento elegible + borrado desde biblioteca~~ HECHO (PR #640 fusionado 24-oct, CI verde, rama borrada); fila retirada según regla de fusion                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Claude Code | Plan: F01 (RLS colaborador, P0), F19; sin rama activa aún — fila sin relevo desde 3-oct, verificar antes de continuar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | —                                                                                 | `docs/plan/`, migraciones RLS                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | 3-oct  |
| Freebuff    | Instagram: rebasar `fix/instagram-presupuesto-2026-11` sobre `main` conservando los pasos con margen, lotes paralelos y logs por paso de main, y aplicando encima presupuesto por tramos y deadlines; timeout visible en la pantalla y sin métricas inventadas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `fix/instagram-presupuesto-2026-11`                                               | `lib/instagram/{client,sync}.ts`, rutas de Instagram, pantalla y `tests/instagram-sync-acotada.test.mjs`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | 18-dic |
| Freebuff    | Fathom de la subcuenta en el cron: `cron/fathom-closers` también sincroniza `FATHOM_API_KEY` (hoy solo botón manual) y recupera el atraso con un cursor guardado en `integration_sync_runs`; extrae la paginación a `lib/fathom/sync-subcuenta.ts`, compartida por botón, conexiones personales y cron; sin tocar producción ni datos                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `feat/fathom-cron-subcuenta`                                                      | `lib/fathom/sync-subcuenta.ts`, `cron/fathom-closers`, `history-sync`, `lib/ops/sync-health.ts`, tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 18-dic |
| Buffy       | **Producto P5 (reseñas y vídeos testimoniales + referidos del alumno sobre afiliados)** — HECHO en rama, pendiente de merge. Migración `20261222230000_student_reviews_p5.sql` **aplicada y registrada en producción** (22-dic, dry-run previo OK): `student_reviews` (reseña escrita: nota 1-5, título y texto, permiso de uso y publicación opcional en landing; estado solicitada → recibida → aprobada/rechazada; solicitud automática al conseguir el hito `primer_resultado` o manual desde el panel; backfill de hitos existentes, 0 filas), `student_video_testimonials` (vídeo testimonio por enlace https o subida directa al almacén con dirección firmada, permiso de uso y publicación opcional; uno por formación; tabla separada de la reseña y sin tocar la biblioteca global `testimonios`), `student_formations.referral_code` (código AL + 6 hexadecimales único por subcuenta, generado por trigger BEFORE INSERT y backfill en formaciones existentes, 0 filas), `student_referral_config` (interruptor, URL base https, momento y descripción de la recompensa) y `student_referrals` (registrado/activo/pagado; trigger en `sales` pasa a activo al crear venta; recompensa pagada se marca a mano). El webhook de GHL registra el referido del alumno cuando el `?ref=` no resuelve a un colaborador activo (mismo código, gana el sistema de afiliados existente; sin comisiones nuevas). Lógica pura `lib/students/resenas.ts`, servidor `lib/students/resenas-servidor.ts`, API admin (`reviews`, `reviews/[id]`, `reviews/videos/[id]`, `referrals`, `referrals/[id]`) con `requireTenant` + `autorizaAlumnos`, API pública (`public-hub/[token]/reviews`, `testimonial` con enlace o subida por URL firmada, `testimonial/upload-url`) con rate limit, visibilidad y `Cache-Control: no-store`, hub del alumno con «Tu opinión» y «Recomienda y gana», pantalla `/students/resenas` (medias con «Sin datos», moderación, seguimiento y configuración), nav/permisos/botón en Alumnos, fixture ampliado y tipos regenerados. Sonda post-aplicación: fila en `schema_migrations`, 4 tablas con RLS RESTRICTIVE y sin grants a anon/authenticated, índice único de código de referido, 7 triggers, 4 funciones SECURITY DEFINER sin EXECUTE para anon/authenticated, 0 filas previas (tablas vacías en producción: el comportamiento con filas reales no se probó en prod). INSPECTED: código leído; TESTED: 8 tests P5 + enfocados, eslint, prettier, typecheck y `next build` OK; VERIFIED: migración en producción por sonda. Sin revisión visual en navegador (pendiente).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261222230000_student_reviews_p5.sql`, `lib/students/resenas*.ts`, `app/api/[tenant]/evergreen/students/reviews/**`, `app/api/[tenant]/evergreen/students/referrals/**`, `app/api/public-hub/**`, `app/api/[tenant]/evergreen/webhooks/ghl/route.ts`, `app/[tenant]/students/resenas/page.tsx`, `app/[tenant]/students/page.tsx`, `components/students/HubAlumnoPublico.tsx`, `lib/nav.ts`, `lib/auth/permissions.ts`, `tests/student-reviews-p5.test.mjs`, `tests/fixtures/tablas-con-subcuenta.json`, `lib/types/database-generated.ts`, `docs/ACTIVE_HANDOFF.md`                                                                                                                                                                                                                                                                                                                                                                                                               | 22-dic |
| Buffy       | **Producto P4 (gamificación: puntos por hitos, rachas, insignias, misiones configurables y ranking opt-in por cohorte)** — HECHO en rama, pendiente de merge. Migración `20261222220000_student_gamification_p4.sql` **aplicada y registrada en producción** (22-dic, dry-run previo OK): `student_gamification_config` (PK por subcuenta; ranking apagado por defecto), `student_gamification_points` (libro de puntos idempotente por `tenant_id, formation_id, source_key`: hito/misión/día de racha, sin contar dos veces), `student_gamification_days` (días reales de actividad), `student_missions` y `student_mission_completions` (misiones configurables; borrar misión retira sus puntos) y `student_gamification_optin` (ranking voluntario con alias 1-40, nunca nombre ni email). Triggers SECURITY DEFINER: hito→día+puntos, visita al hub→día+racha (puntos por día si racha ≥ mínima), misión completada→suma/retira puntos; backfill de hitos existentes (0 filas). Sonda post-aplicación: fila en `schema_migrations`, 6 tablas con RLS RESTRICTIVE y sin grants a anon/authenticated, 6 triggers, 4 funciones SECURITY DEFINER sin EXECUTE para anon/authenticated, 0 filas. Lógica pura `lib/students/gamificacion.ts` (config y misiones validadas, racha con días reales, insignias derivadas sin tabla, ranking por cohorte solo con opt-in y desempate por alias); servidor `gamificacion-servidor.ts` (admin y hub); API admin (`gamification`, `missions`, `missions/[id]`, `completions`) con `requireTenant` + `autorizaAlumnos`, API pública `/api/public-hub/[token]/gamification` con rate limit, visibilidad y 409 si el ranking no está activo; hub del alumno con sección «Tus puntos» (puntos, racha, insignias, misiones y ranking con alias) y pantalla `/students/gamificacion` (config, CRUD de misiones y progreso por alumno); nav/permisos/botón en Alumnos, fixture ampliado, tipos regenerados y tests. INSPECTED: código leído; TESTED: 9 tests P4 + enfocados, eslint, prettier, typecheck y `next build` OK; VERIFIED: migración en producción por sonda. Sin revisión visual en navegador (pendiente).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261222220000_student_gamification_p4.sql`, `lib/students/gamificacion*.ts`, `app/api/[tenant]/evergreen/students/gamification/**`, `app/api/public-hub/**`, `app/[tenant]/students/gamificacion/page.tsx`, `app/[tenant]/students/page.tsx`, `components/students/HubAlumnoPublico.tsx`, `lib/nav.ts`, `lib/auth/permissions.ts`, `tests/student-gamification-p4.test.mjs`, `tests/fixtures/tablas-con-subcuenta.json`, `lib/types/database-generated.ts`, `docs/ACTIVE_HANDOFF.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | 22-dic |
| Buffy       | **Producto P3 (calidad de clases grabadas y en directo, profesores y checklist de calidad + valoración del alumno desde el hub)** — HECHO en rama, pendiente de merge. Migración `20261222210000_student_quality_p3.sql` **aplicada y registrada en producción** (22-dic, dry-run previo OK): `student_sessions` (clase como evento con enlace, sin alojar vídeo), `student_session_ratings` (nota de clase 1-5, nota de profesor opcional y comentario; una por formación y sesión) y `student_session_quality` (checklist audio/imagen/orden/claridad/materiales). Sonda post-aplicación: fila en `schema_migrations`, 3 tablas con RLS RESTRICTIVE y sin grants a anon/authenticated, 3 triggers de `updated_at`, 0 filas previas. Lógica pura `lib/students/calidad.ts` (clase y profesor se miden por separado, media `null` sin respuestas, aviso de media baja <4 y de caída ≥0,5 con muestra mínima 2 en cada ventana), API de sesiones/checklist, valoración pública desde el hub (`/api/public-hub/[token]/ratings`), pantalla `/students/calidad` con medias y muestra visible, avisos y «sin datos», nav/permisos, tipos regenerados y tests. INSPECTED: código leído; TESTED: 10 tests P3 + 56 enfocados, eslint, typecheck y `next build` OK; VERIFIED: migración en producción por sonda. Sin revisión visual en navegador (pendiente).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261222210000_student_quality_p3.sql`, `lib/students/calidad*.ts`, `app/api/[tenant]/evergreen/students/sessions/**`, `app/api/public-hub/**`, `app/[tenant]/students/calidad/page.tsx`, `components/students/HubAlumnoPublico.tsx`, `lib/nav.ts`, `lib/auth/permissions.ts`, `tests/student-quality-p3.test.mjs`, `tests/fixtures/tablas-con-subcuenta.json`, `lib/types/database-generated.ts`, `docs/ACTIVE_HANDOFF.md`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 22-dic |
| Buffy       | **Producto P2 (journey 0 → éxito, señales de inactividad, bandeja «necesitan atención» y reactivación)** — HECHO en rama, pendiente de merge. Migración `20261222200000_student_success_p2.sql` **aplicada y registrada en producción** (22-dic, con autorización): visitas al hub en `student_formations`, hitos `student_formation_milestones`, registro `student_outreach_log`, índice único parcial para tareas de atención. Sonda post-aplicación: fila en `schema_migrations`, 3 columnas de hub, 2 tablas con RLS RESTRICTIVE y sin grants a anon/authenticated, trigger `student_formations_hitos_automaticos`, índice `tasks_alumno_atencion_uidx`, 0 hitos previos que rellenar (no había formaciones con enlace). Lógica pura `lib/students/seguimiento.ts`, API GET de atención + POST de contacto/hito/tarea, pantalla `/students/atencion`, nav/permisos, fixture, tipos regenerados con `npm run tipos:bd` y tests.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `feat/recobros-base-csv`                                                          | `supabase/migrations/20261222200000_student_success_p2.sql`, `lib/students/seguimiento*.ts`, `app/api/[tenant]/evergreen/students/{attention,formations}`, `app/api/public-hub`, `app/[tenant]/students/atencion`, `lib/nav.ts`, `lib/auth/permissions.ts`, `tests/student-success-p2.test.mjs`, fixture/tipos/HANDOFF                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | 22-dic |
| Buffy       | **Ajustes de producto diciembre (header con marca de subcuenta, dashboard con resumen de escalado, nombres de campaña/anuncio, funnels, tráfico web, conversaciones/Embudo, KPIs de alumnos, fuera Parte y Eventos CSM, importación de contratos desde GHL)** — HECHO en rama, pendiente de PR. Sin migraciones ni cambios de datos. Checks: typecheck, lint, prettier, build y tests enfocados OK; `npm test` solo deja 2 fallos preexistentes ajenos (`student_reviews_p5` sin trackear). Revisado en navegador real (Chromium, tenant `women-digital-closer` con cuenta QA) en dashboard, funnels, tráfico web, conversaciones/Embudo, alumnos y contratos, sin errores de consola ni HTTP en APIs. Corregido tras la revisión: deltas sin decimales raw y signo/color de Rebote en tráfico web; conversión total de funnels «no comparable» en vez de 0.0 % y barras con token de marca (salían blancas/grises en tema oscuro); funnel de onboarding coherente (82 % de alumnos, aviso de origen journey) y filtro Onboarded operativo (40 filas); «solicitud de agendar enviada» muestra «sin dato» y sin barra cuando no hay enlace configurado, y el embudo por setter usa `assignee_id/assignee_name` de conversaciones; etiquetas «sin campaña/anuncio» sin «no identificado». Añadido `.worktrees/` a `.gitignore` porque Tailwind escaneaba las copias locales y bloqueaba build/dev. Revisión final de código: quitado import sin usar en navegación; el embudo de conversaciones ya no consulta enlaces si el guion no tiene; `funnel-eventos` cuenta también citas creadas antes del periodo asistidas dentro y usa helpers canónicos de estado; importador GHL con contactos/contratos paginados, tope de 45 s, inserts por lotes y botón solo para roles autorizados (requiere `GHL_API_TOKEN` y `GHL_LOCATION_ID` en la subcuenta); «Onboarded» de alumnos sobre total del periodo; `páginas/sesión` de tráfico web sumado solo a sesiones con vistas. Check final: typecheck, lint, dead-code y 86 tests enfocados OK; build aislado OK (`BUILD_EXIT:0`, el dev de vista previa se reinicia solo y comparte `.next`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | `feat/ajustes-app-diciembre`                                                      | `components/os/Header.tsx`, `components/dashboard/ResumenEscalado.tsx`, `lib/nav.ts`, `lib/auth/permissions.ts`, `lib/analytics.ts`, `app/[tenant]/dashboard/page.tsx`, `app/[tenant]/funnels/page.tsx`, `app/[tenant]/marketing/adquisicion/**`, `app/[tenant]/conversaciones/**`, `app/[tenant]/students/page.tsx`, `app/[tenant]/unit-economics/page.tsx`, `app/[tenant]/llamadas/page.tsx`, `app/[tenant]/contratos/page.tsx`, `app/api/[tenant]/evergreen/{parte,contracts/import-ghl,funnel-eventos,conversaciones/embudo}/**`, `docs/ACTIVE_HANDOFF.md`                                                                                                                                                                                                                                                                                                                                                                                                                                          | 22-dic |

**Revisión visual de `feat/ajustes-app-diciembre` (22-dic, Buffy).** Build de producción local (`next start`, puerto 3105) con tenant `women-digital-closer` y cuenta QA; Playwright en escritorio (1440×1000) y móvil (390×844) sobre cabecera, Campañas, Alumnos, Resumen de escalado, Tráfico web, Conversaciones/Embudo y Contratos, sin errores de consola, `pageerror` ni HTTP fallidos. Corregido: fuentes numéricas de Meta/IG/TikTok/Facebook normalizadas en Tráfico (`normalizarFuente`, test nuevo); Contratos móvil con buscador/botones apilados, tabla con scroll horizontal (`contracts-table`, 980 px) y acciones sin partirse; pestañas de Campañas con wrap; tablas de Tráfico (5 columnas en escritorio, 3 en móvil, primera truncada) y Embudo (6 en escritorio, 3 en móvil) sin desbordes; placeholder de Alumnos completo. El aviso de huecos de Resumen ya no muestra errores SQL crudos (`parte/route.ts`). Las clases responsive usadas solo bajo `app/[tenant]/` no las generaba Tailwind; se definieron en `app/globals.css` y se limpió `.next` para que el build las sirviera. Checks medidos: `npm run build` OK, `npm run test:metrics` 791/791, `npm run dead-code` OK y `npm run quality` con Prettier/lint/typecheck OK y 3590/3591 tests; el único fallo es ajeno y preexistente: `esquema-tenant-invariante` pide regenerar `lib/types/database-generated.ts` por 16 tablas del esquema vivo. Validación real de GHL sigue bloqueada por `GHL_API_TOKEN` cifrado. Sin push; commit local en la rama.

**Revisión de `09d7edf0` con ojos nuevos (22-dic, Buffy).** Simplificado: permiso de importación GHL unificado en `puedeImportarContratosGhl` (lo usan botón y API; test de comportamiento en vez de regex), predicado `estaAgendado` único en Alumnos, condición muerta de Campañas eliminada (y test ajustado), y aviso de recorte de Embudo alineado con las citas del CRM con test añadido. Checks: Prettier/lint/typecheck OK, `npm run build` OK, `npm run test:metrics` 791/791 y `npm run quality` 3591/3592; único fallo ajeno y preexistente: frescura de `lib/types/database-generated.ts` (`esquema-tenant-invariante`). Sin push.

## Reglas de trabajo (2026-09-21)

Se escribieron tras encontrar una carpeta local que llevaba días trabajando sobre un linaje de git
**sin ancestro común** con `origin/main`: todo lo hecho ahí era irrecuperable por merge. Existen
para que no vuelva a pasar.

1. **Una sola carpeta local y un solo repo.** El repo es
   `github.com/torrealex97-star/Growth-Ops-App`. La carpeta de trabajo es
   `~/GIT HUB/Growth-Ops-App`. No se crean clones paralelos "para probar".
2. **Al empezar sesión, comprueba que no has derivado**:
   ```
   git fetch --prune && git rev-list --left-right --count main...origin/main
   ```
   Cualquier cosa que no sea `0 0` (o un simple "detrás") se investiga **antes** de escribir código.
   Si `git merge-base main origin/main` no devuelve nada, la carpeta no sirve: para y avisa.
3. **Rama corta, PR, merge.** Una rama por unidad de trabajo, PR en cuanto haya algo coherente y
   merge a `main` con CI en verde. Nada de acumular días sin pushear: lo que no está en `main` es
   invisible para los demás agentes y para Alex desde el móvil.
4. **Ramas vivas, las mínimas.** Tras mergear se borra la rama. Una rama que sobrevive a su PR es
   trabajo que otro agente rehará sin saberlo.
5. **Antes de empezar algo, mira si ya está hecho.** Lee esta sección y `git log origin/main`. Si
   dos agentes pueden tocar lo mismo, decláralo aquí primero.
6. **Actualiza este documento al terminar**, aunque quede a medias: qué tocaste, qué validaste de
   verdad y qué queda. Un relevo que no se escribe no existe.
7. **Nada de PII ni credenciales en commits.** El repositorio es **público**: `docs/SECURITY_PRIVACY.md`.

## Estado (2026-09-21, tarde — hebra Freebuff 4250bf8e)

**Citas (Calendly/GHL) arregladas — #108 + #110 + #112 fusionados.** Síntoma: la semana mostraba
1 agenda con muchas más en Calendly/GHL. Causa raíz: la sync de citas solo existía como botón
manual (history-sync), la importación del 12-sep jamás tuvo planificador y ni un run de estos
proveedores en `integration_sync_runs` desde entonces. Ahora: **cron diario de Calendly**
(04:20 UTC, ventana 14 días, upsert idempotente, presupuesto 35 s) por GitHub Actions; **GHL va
SOLO por botón** — su API lista todos los contactos de la ubicación antes de tocar eventos y no
cabe en los 60 s de Vercel Hobby (dos pasadas en producción: 504 y run colgado en 'running'; el
webhook cubre el tiempo real). Implementación única en `lib/integrations/citas-sync.ts`
(botón + cron comparten código; test prohíbe duplicarla). `SYNC_DEFS` declara `calendly-citas`
y `ghl-citas` (route: null + manualReason). Resultado verificado en BD: 1 → **16 citas esta
semana** (+19 importadas, 67 actualizadas; 0 duplicados GHL↔Calendly en 30 días).

**Ops extra de la misma sesión**: migración `20260918140000` (meta_actions/meta_action_values de
`campaign_daily`) estaba SIN aplicar en producción — el cron `meta-daily` llevaba días en error
"schema cache". Aplicada, registrada en `schema_migrations` y `NOTIFY pgrst 'reload schema'`
verificado vía REST. También se cerró a mano el run de GHL que quedó colgado en 'running'.

Tests: 519 → 568 (la otra hebra añadió los suyos); `tests/cron-calendly-ghl.test.mjs` fija los
invariantes (auth CRON_SECRET, config por subcuenta, idempotencia, no-colisión de horarios,
GHL prohibido en el cron, una sola implementación).

## Estado (2026-09-21)

`main` al día, sin PRs abiertos ni ramas de trabajo vivas.
**582 tests, 579 pasan, 0 fallan** (3 se auto-saltan sin credenciales y sí corren en CI) ·
**666 de métricas, todos pasan** · `typecheck` exit 0 · 68 migraciones.

### Fases

| Fase | Entregable                                                                                                                                                            | Estado                                |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| S0.1 | `docs/S0-1-INVENTARIO-CAPACIDADES.md`                                                                                                                                 | cerrada                               |
| S0.2 | `docs/S0-2-JOURNEYS-CRITICOS.md`                                                                                                                                      | cerrada                               |
| S0.3 | `tests/webhook-ghl.test.mjs`                                                                                                                                          | cerrada                               |
| A0   | `docs/A0-CIERRE-AUDITORIA.md`                                                                                                                                         | cerrada                               |
| F-1  | `tests/agente-contenido-hostil.test.mjs`, `tests/invariante-tenant-negativo.test.mjs`, `lib/seguridad/invariante-tenant.ts`, fixtures A/B, 2 migraciones de seguridad | cerrada salvo lo de Alex              |
| F6   | `docs/F6-MAPA-PII.md`, `lib/privacidad/{plan-borrado,erase-person}.ts`                                                                                                | implementada y probada; **no gradúa** |
| S0.5 | `docs/S0-5-CONSISTENCIA-DATOS.md`, `scripts/consistencia-cash.sql`                                                                                                    | cerrada                               |
| S0.8 | `docs/S0-8-GRADUACION.md` + `CAPABILITIES.md` — **S0 GRADÚA**: ningún P0 abierto, P1/P2 con dueño y fase                                                              | cerrada                               |
| S0.6 | `docs/S0-6-RENDIMIENTO-FRONTEND.md`, `scripts/rendimiento-baseline.sql` — baseline medido + el fallo de lectura ya no se pinta como 0 €                               | cerrada                               |
| S0.7 | `docs/S0-7-INTEGRACIONES.md` — baseline de las 13 integraciones + 2 arreglos de webhook                                                                               | cerrada                               |
| S0.4 | `docs/S0-4-BARRIDO.md` — 6 resueltos (1 P0 pendiente de aplicar), resto con dueño                                                                                     | cerrada salvo aplicar el P0           |

El plan completo vive en `docs/plan/`. Empieza por su README.

### Lo siguiente, en este orden

1. **Resolver lo pendiente listado abajo.**
2. **F1 en curso** (event core), por trozos:
   - **Trozo 1 (#180, fusionado):** el webhook de GHL guarda el sobre en bruto ANTES de procesar, con
     identidad estable (id de GHL o huella determinista), propiedades sin PII y cierre del sobre en
     las ocho salidas.
   - **Trozo 2:** `canonical_events` derivado del sobre al terminar (con los vínculos de contacto y
     cita ya conocidos), correcciones como hecho nuevo que apunta al original —nunca reescritura— y
     tabla `event_types` sembrada desde `lib/eventos/canonico.ts`.
   - **Trozo 3:** reprocesado (`lib/eventos/replay.ts` + `POST /api/[tenant]/evergreen/eventos/replay`).
     Simula por defecto (hay que pedir `simulacion: false` a propósito), es reanudable por cursor
     `(received_at, id)`, idempotente, no toca el sobre y no reasigna contacto ni cita. Acceso:
     admin/director o `Bearer CRON_SECRET`.
   - **Trozo 4:** Stripe por el mismo camino. Su webhook ya guardaba el sobre; ahora deriva el hecho
     conservando la clase que decide `lib/stripe/webhook.ts` (de los tres eventos por pago, solo uno
     es dinero). **No escribe en `collections`: la semántica financiera no cambia.**
   - `event_types` **aplicada** el 23-sep con los 10 tipos (5 de GHL, 5 de Stripe).
   - **Falta para graduar F1:** evidencia de convergencia con datos reales (hoy 0 sobres de GHL: el
     último evento entró el 22-sep a las 08:09, antes del despliegue) y el shadow/compare del cutover.
3. **S0 CERRADA** (tramos 1 y 2). Acta en `docs/S0-8-GRADUACION.md`; estado por área en
   `CAPABILITIES.md`. Ledger P0–P4 consolidado ahí: ningún P0 abierto.
4. **F1 — event core.** Es donde van tres cosas ya diagnosticadas: el webhook de GHL no escribe capa
   raw (sin replay), un contacto sin nombre tumba el lote entero de GHL (`23502`), y `raw_events` no
   permite localizar a una persona (bloquea el borrado de F6).

### Por qué F6 no gradúa

Dos motivos, ninguno es código:

- Las tres decisiones de retención (`docs/F6-MAPA-PII.md` §7): raw, transcripciones y hechos
  financieros. Son de negocio y base legal.
- **`raw_events` no tiene `contact_id`** ni forma de localizar los payloads de una persona. No es
  una decisión pendiente: es una limitación real que decidir la retención NO desbloquea. **Requisito
  para F1**: cuando el webhook de GHL escriba en la capa raw, debe dejar los payloads localizables
  por persona.

### Migraciones escritas y NO aplicadas

El plan prohíbe que un agente toque producción por su cuenta. Espera confirmación:

- ~~P0 del RAG~~ **APLICADA el 2026-09-21** con aprobación de Alex, como
  `20260921172046_s0_4_match_knowledge_chunks_gate_subcuenta.sql` (renombrada a su versión real).
  Verificado: las 3 firmas sin EXECUTE para `anon`; la de 6 argumentos exige pertenencia.
- `20260921110000_f6_fathom_match_review_contact_id.sql` — vincula 69 de 177 filas de
  `fathom_match_review` a su contacto. Las otras 108 son correos de personas que no son contactos:
  ningún borrado por `contact_id` las alcanza, y `erase_person` las cubre borrando por correo.

`contacts.lifecycle` **ya está en producción** (PR #115, nullable TEXT sin constraint). Se eliminó
la migración duplicada `20260921110000_f6_contacts_lifecycle.sql`, que la declaraba
`NOT NULL DEFAULT 'identified'` con CHECK: habría dejado el repo con una restricción que producción
no tiene. **Deuda para F7**: `docs/plan/01-arquitectura-datos.md` §3 quiere el enum completo y
`NOT NULL`; endurecerla exige backfill de las 996 filas vivas.

### Dos fallos míos que encontró el gate de columnas fantasma (PR #115)

Se anotan porque la lección vale más que el arreglo: **escribí contra columnas que no comprobé**.

- El audit de `erase_person` usaba `entity` y `metadata`; las columnas reales son `entity_type` y
  `new_values`. El insert habría fallado en el primer borrado real.
- `contacts.lifecycle` no existía cuando el ejecutor ya la escribía.

La regla de `CLAUDE.md` —"BD antes que código: consulta el MCP de Supabase, no infieras el esquema
leyendo código"— existe exactamente para esto, y no la seguí. El auditor de columnas fantasma lo
cazó; conviene no gastar esa red dos veces.

### Incidencias abiertas

- **Agenda (22-sep, con GHL ya en uso).** Arreglados dos fallos y un backfill:
  1. La traducción de estados de GHL estaba duplicada (webhook y cron) y se había separado: la del
     cron no normalizaba separadores, así que `no-show` se guardaba como `scheduled`, e `invalid`
     también. Ahora es una sola función (`lib/appointments/status.ts`).
  2. Nadie marcaba la asistencia al llegar la grabación de Fathom: **107 citas grabadas y solo 3
     marcadas**. Ahora el emparejado marca `show` si la cita está sin resolver (nunca pisa un
     `no_show` ni una cancelada) y se hizo el backfill: **99 citas marcadas**, shows 3 → 102, tasa de
     asistencia de 30 días **28,4 %**. Las 8 grabaciones sobre citas canceladas se dejaron intactas.
  3. **Marcado provisional (decisión de Alex, 22-sep, SOLO esta vez y sin automatizar):** las **249**
     citas pasadas que seguían en `scheduled`/`confirmed` se marcaron como `show`. Cada una lleva en
     `notes` "PENDIENTE de que el closer confirme si asistió o no" y su fila en `audit_logs`
     (`origen` = `2026-09-22: marcado provisional…`), así que se puede revertir o listar. **No se
     tocaron** las 17 futuras, las 225 canceladas ni ningún `no_show`.
     ⚠️ **La tasa de asistencia deja de ser fiable hasta que los closers revisen esas 249**: hoy
     figuran 351 asistidas, de las cuales 249 son provisionales. Para saber cuáles son:
     `select id from appointments where notes like '%PENDIENTE de que el closer confirme%'`.
  - **Queda:** citas pasadas sin grabación cuyo resultado real nadie ha confirmado (ver punto 3) y
    **ninguna cita de GHL trae setter** — depende de que GHL mande UTMs (bloqueo de Alex).
  - **Ojo:** 362 de 968 contactos de GHL no tienen ni correo ni teléfono (335 son de la importación
    del 12-sep, pero sigue pasando: 10 de 19 el 21-sep). Sin ninguno de los dos no se pueden
    deduplicar ni enlazar con pagos: hay 26 nombres repetidos entre ellos. Va a F1.

- **Instagram: token caducado el 14-sep** (26 ejecuciones en error). **Meta: cuenta publicitaria no
  reconocida** en 22 de 52 ejecuciones. Las dos dependen de que Alex reconecte. Detalle y resto de
  hallazgos en `docs/S0-7-INTEGRACIONES.md`.
- **GHL: un contacto sin nombre tumba el lote entero** de la sincronización (`23502` sobre
  `contacts.full_name`, 5 ejecuciones). Va a F1, que rehace esa ingesta.

- **12 pagos de Stripe sin cobro registrado: 5.095,41 €** — **CAUSA ENCONTRADA (S0.4, 2026-09-21)**.
  No es el sync (funciona: 69 pagos leídos a diario por GitHub Actions). El cobro de Stripe se
  registra A MANO y por lotes (mediana: 33 días de retraso; último lote 14-sep), y el único aviso
  existente (`pago_stripe_sin_venta`) mira CLIENTES, no pagos: se le escapaban las **cuotas de
  quien ya tiene venta** (748,50 y 332,83 repetidos) y los **pagos sin cliente en Stripe** (los
  cinco de 50 €). Arreglo: controles `pago_stripe_sin_cobro` y `cobro_de_pago_devuelto` en Ajustes ›
  Salud de datos, que dicen a dónde ir en cada caso. Además el sync guardaba el correo solo de
  `receipt_email` (vacío en los 59): ahora cae al de facturación (resincronizado: ya tienen correo).

  **Registro de los 12 — HECHO el 2026-09-21** con aprobación de Alex (incluido el de julio). Una
  transacción; cada fila lleva la nota `S0.4 2026-09-21`. Resultado verificado: **0 pagos sin cobro;
  Stripe 27.029,46 € = cobros de esos pagos 27.029,46 €**. 8 ventas nuevas, 2 cobros añadidos a
  ventas existentes (2.ª cuota de un 1997/6; julio a la venta 1497/4 de la misma clienta), 4
  contactos nuevos, plan nuevo `WDC — Reserva (50 €)` (método `reserva`) para las 3 reservas sueltas.
  Precio por fecha: 1497 € hasta julio, 1997 € desde agosto.

  **Comisiones**: las genera el motor en código (`reconcileSaleCommissions`), no la base.
  `sales/reconcile-all` acepta ahora `{ saleIds }` y hay un workflow manual
  (`reparar-comisiones.yml`) para lanzarlo sobre ventas concretas sin tocar el resto.
  **Lanzado el 2026-09-21** sobre las 10 ventas afectadas: 18 comisiones pendientes para los 12
  cobros (closer 12 = 480,18 €; colaborador 6 = 249,64 €), 0 duplicadas, 0 cobros sin comisión.
  Ojo: ya existían antes de lanzarlo (algo las generó tras el registro; total de la subcuenta 91
  antes y después) y la reparación las rehízo idénticas. Si alguien sabe qué proceso fue, anótelo.

- **Un cobro de 50 € contra un pago que Stripe devolvió**, con `refunds` a 0 filas: el camino de
  devolución no está cerrado.
- **GHL**: el webhook YA FUNCIONA (contacto de prueba recibido el 21-sep a las 13:56). Falta
  confirmar que entran CITAS: el workflow de prueba era de contacto y no traía datos de agenda.

### Cambios de identidad aplicados en producción (2026-09-21)

- La app se llama **GrowthOps**, en una palabra.
- La subcuenta de Scalix: slug `evergreen` → **`scalix`**, nombre → **Scalix Systems**.
  Su URL es `https://app.scalixsystems.com/scalix/login`. No tiene ni debe tener credenciales
  propias: es la plataforma. Todas las integraciones (23 claves) viven en `women-digital-closer`.
- `RESEND_FROM` a nivel de plataforma: `GrowthOps <soporte@scalixsystems.com>`. WDC conserva el suyo.
- **No se ha renombrado** el segmento literal `evergreen` de las 168 rutas de API: está dentro de la
  URL del webhook de WDC. Va antes de F8, con las rutas nuevas conviviendo con las viejas.

### Lo que NO hay que volver a auditar

Verificado y cerrado. Repetirlo es trabajo perdido:

- Cash: cuando un cobro se registra, se registra bien — 0 desvíos de importe en los 47 pares
  conciliados, 0 referencias duplicadas, 0 comisiones huérfanas (`docs/S0-5-CONSISTENCIA-DATOS.md`).
- Aislamiento: `requireTenant()` en 149 de 168 rutas; las 19 restantes son legítimamente sin sesión.
- El esquema vivo cumple el invariante entero: 107 tablas, todas con RLS y al menos una política.
  Las únicas 5 sin `tenant_id` están declaradas en `lib/seguridad/invariante-tenant.ts`.
- El RAG contiene **solo** skills de plataforma, no PII. La línea roja de F6 no se ha cruzado.
- Los crons no se solapan: 2 en Vercel, 8 en GitHub Actions.
- El linaje huérfano de `~/GIT HUB/Growth-Ops-App` se repuntó y sus 20 ramas se borraron tras
  verificar por `patch-id` y por contenido que todo estaba en `main`. Queda
  `rescate/linaje-viejo-20260913` como red de seguridad; se puede borrar.

### Bloqueos que dependen de Alex

Solo lo que ningún agente puede hacer:

| Bloqueo                                                                                          | Bloquea                 |
| ------------------------------------------------------------------------------------------------ | ----------------------- |
| Rotar `RESEND_API_KEY` (guardada como valor legible en Vercel) y confirmar Google, GHL y staging | Graduación de F-1       |
| Activar leaked-password protection en Supabase Auth                                              | Graduación de F-1       |
| Decidir retención de raw, transcripciones y hechos financieros                                   | Graduación de F6        |
| Configurar UTMs y `source` en el webhook de GHL (`contact_attributions` a 0)                     | F7 y F4 de raíz         |
| Reconectar el token de Meta de WDC (`#10 Application does not have permission`)                  | Sync de Meta            |
| Rellenar los `[definir]` de la etapa A (`docs/plan/00-constitucion.md` §2)                       | Arranque de F1          |
| Comprobar que `https://app.scalixsystems.com` está en Supabase → Auth → URL Configuration        | Enlaces de recuperación |
| Commitear el WIP del checkout de `~/Documents` y retirarlo                                       | Carpeta única           |
| Configurar Bunny en Integraciones › Bunny Stream (guía en la propia pantalla)                    | Subida de VSL           |

Puedo hacer, con su visto bueno: poner el repo privado, borrar el proyecto `go-prod` de Vercel
(vacío), crear `CRON_SECRET` en Preview, borrar la rama de rescate.

---

## Histórico

Las entradas por hebra anteriores al 2026-09-21 se han compactado. El detalle está en el historial
de git (`git log --follow docs/ACTIVE_HANDOFF.md`) y, sobre todo, en los documentos y tests que
produjeron, que son la memoria durable.

Resumen de lo que cubrían: barrido data-viz con tokens de diseño en Recharts (19-sep) · base neta
de comisión de pasarela (19-sep) · copy del embudo de analítica (16-sep) · filtros de fecha
unificados, embudo de ventas e Instagram (15-sep) · endurecimiento multi-tenant e invitaciones
(15-sep) · observabilidad de navegador y cascada de sesión (15-sep) · brief de
Integraciones/Stripe/Métricas/Funnels (14-sep) · barridos de bugs (13 y 14-sep).

Dos lecciones operativas de esas hebras que siguen vigentes:

- **CI usa `cancel-in-progress`**: un run "cancelled" no es un fallo. Valida el ÚLTIMO commit con
  `gh run list --commit <sha>`, no el precedente.
- **No afirmes lo que no has verificado.** Se construyó un panel manual de crons sobre la creencia
  falsa de que Vercel Hobby solo permitía 3, y se recortó CI sobre la creencia falsa de que el repo
  era privado. Las dos premisas eran inventadas.

Tres más del 25-sep (codificadas también en `AGENTS.md`, con el caso que las originó):

- **Arnés canónico o nada**: suites solo por los scripts de `package.json`. Lanzar specs de
  Playwright o `tests/metrics/` con `node --test` a mano produce fallos falsos — el 25-sep costó
  dos diagnósticos equivocados antes de mirar el arnés.
- **Sin merge-base no hay merge**: la PR #210 (rama `docs/money-v1-cierre`) era un linaje huérfano.
  Se cerró como sustituida tras verificar commit a commit que su único contenido exclusivo era el
  texto de relevo (relevado en #216). Fusionarla habría revertido el tablero.
- **La fila del tablero es un contrato de relevo**: el trabajo sin commitear de esta hebra (fix E2E
  - cron) fue recogido, commitado y publicado por otro agente siguiendo la fila — así funciona el
    tablero cuando funciona; si un trabajo no debe continuarse, no se deja sin commitear.

### Correcciones de auditoría: Correo, Drops, Documentos y Apify — 2026-09-26

**Estado FINAL (26-sep): entregado y fusionado en `main` vía PR #233 (merge `ae98914`); CI del merge SUCCESS (run 36256579445) y `npm run quality` re-verificado PASS sobre `main` fusionada; rama borrada en remoto y local.** No se ejecutaron migraciones ni se consultó/escribió producción.

- **Correo:** las rutas de configuración, plantillas, historial, detalle y envío de prueba exigen rol funcional de gestión (`admin`, `director`, `manager`) ya acotado al tenant por `requireTenant`, o `super_admin` de plataforma. El control del frontend no es el permiso.
- **Drops:** las consultas/actualizaciones/alta llevan `tenant_id` explícito desde el contexto; contactos y nombres de responsables se cargan limitados a la subcuenta. La UI también informa fallos de lectura y revierte el cambio optimista si falla el update.
- **Documentos:** el handler comprueba venta y contacto dentro del tenant y rechaza discrepancia con el `contact_id` canónico de la venta antes de subir; Storage y fila de verificación derivan de ese ID canónico. Se valida tipo/nombre/base64 y límite de 10 MiB antes de reservar el buffer.
- **Apify:** errores de lectura/upsert/finalización ya no se convierten en `completed`; webhook devuelve 500 ante fallos para solicitar retry. La persistencia normalizada usa upserts y payload raw se consulta antes de insertar. Se añadió claim CAS con lease de cinco minutos para que webhooks concurrentes no procesen dos veces y un fallo deje el job reintentable. **Prueba del escenario con fallo/reintento aún por ejecutar.**
- **Prefijos de migración:** se mantienen los pares `20260919230000` y `20260921100000`; su duplicidad de nombre local no demuestra conflicto del ledger vivo. No se renombró ni aplicó DDL; verificar el ledger de Supabase de forma read-only/QA sigue pendiente.

**Validación local final (26-sep):** `npm run quality` completo PASS (exit 0) sobre los 13 ficheros modificados: `format:check` PASS, lint PASS con cinco avisos preexistentes (`<img>` en páginas instagram y dependencia de hook en ContactsAllView), typecheck integral `tsc --noEmit` PASS (653 fuentes TS/TSX, sin errores), `npm test` PASS (933 pass, 3 saltados por falta de credenciales Supabase) y `npm run test:metrics` PASS (740). `git diff --check` PASS. Tests focalizados de documentos/email/Apify: 38/38 PASS en ejecución previa al formateo final. La configuración temporal `tsconfig.audit.json` se borró tras su prueba y no está versionada.

**Bloqueo de memoria RESUELTO — causa raíz identificada (26-sep):** tsc no moría por el preview gestionado sino por un `next-server` huérfano de una gestión anterior escuchando en `:3000` (~1,7 GiB RSS, 8 h en pie); `freebuff-preview restart` recicló el preview nuevo (`:3001`, verificado sirviendo) pero no limpió el huérfano. Se terminó ÚNICAMENTE el árbol huérfano de `:3000` (SIGTERM y SIGKILL al PID confirmado como huérfano, no al preview). Además, el pico de tsc supera 2,2 GB de heap incluso con ~2,4 GB disponibles, así que se activaron 2 GB de swap dentro del contenedor (`fallocate -l 2G /swapfile; mkswap; swapon /swapfile`) y el typecheck se lanzó con `NODE_OPTIONS='--max-old-space-size=3584'`: pasó integralmente. No se cambió `tsconfig.json` ni se excluyó ruta alguna. La rama tiene base común directa con `origin/main` (`b87ab41`).

**Cierre de la unidad (26-sep):** commit del fix `b6f85d2` + relevo `7a24627`, push, PR #233, CI de PR verde (run 36255945786) y run cancelado posterior por `cancel-in-progress` (no es fallo), merge `ae98914`, CI de `main` SUCCESS (run 36256579445), `npm run quality` PASS sobre `main` fusionada, rama remota y local eliminadas, fila del tablero retirada. De los pendientes de producto, el escenario Apify con fallo/reintento quedó CERRADO el 26-sep vía PR #234 (merge `1cb7659`): congelado en `tests/apify-retry-scenario.test.mjs`, que ejecuta `processRunResults` real con un mini-DB en memoria (CAS genuino, upserts idempotentes) y `fetch` interceptado — sin red ni credenciales; CI de PR run 36263193522 success y quality PASS sobre `main` fusionada. Reserva honesta: en el run del merge sobre `main` (36263667257) quality/build/secretos pasaron y el job Smoke E2E salió CANCELADO por la cola de concurrencia `e2e-tenant-qa` ("higher priority waiting request"), no por fallo; el E2E del mismo árbol pasó en el run de la PR. La credencial gestionada de GitHub no permite `gh run rerun` ("not accessible by integration"): quien fusione a continuación o Alex debe relanzar ese job (Re-run failed jobs) o validar el E2E con el próximo push de código a `main`. Sigue pendiente además la verificación read-only del ledger de migraciones de Supabase (requiere credenciales). Nota de entorno para próximos agentes: el typecheck integral necesita >2,2 GB de heap; si el sandbox arranca sin swap, recrearlo con `fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile` y lanzar con `NODE_OPTIONS='--max-old-space-size=3584'` (verificado en esta sesión; no debilitar cobertura).

## En curso: bloque financiero Unit Economics

Codex, rama codex/dashboard-consistency: gastos y resultado canónico por rango, cobros por primer pago y mes de venta. Archivos pnl.ts, componente financiero y unit-economics. Sin escrituras de datos. Quality PASS (1133 unit, 3 skip; 769 métricas). Mes completo coincide con P&L anterior; filtro diario conserva fecha de comisión vinculada al cobro; comisión con fecha solo mensual impide un resultado exacto en mes parcial. Desglose del libro interno explícitamente bruto, distinto del cash consolidado Stripe. Smoke autenticado local: gastos, resultado firmado y origen de cobros visibles. Build final PASS tras endurecer la granularidad mensual de liquidation_month. Smoke final autenticado y captura visual PASS: gastos, signo del resultado, margen, desglose por mes de venta y aviso de cobertura visibles. Servidor local activo en 3100; sesión 60974. No desplegado; no certificar resultado consolidado Stripe: el resultado corresponde al libro interno.

## Ajustes de KPI y reconciliación solicitados (en curso)

Codex, misma rama/PR: Cash Collected medio por ventas del periodo, gráfico dual, filtro Marketing, asistencia deduplicada y comisiones por función registrada. Reclama dashboard principal y resumen financiero además de Unit Economics: tarjetas de Cash Collected reutilizan canonicalCash; series del dashboard usan serieCanonicaCash. P&L y gastos siguen computeMonthlyPnl; no cambia asientos. Auditoría SQL de solo lectura confirma cobros de ventas anteriores y pagos de Stripe sin referencia interna; no suponer ventas nuevas ni crear ventas para cuadrarlos. Sin publicar cifras ni datos de tenant en este repositorio público. Quality PASS (1133 unitarias, 3 skip; 771 métricas). Smoke autenticado: total Cash Collected coincide en Unit Economics, dashboard principal y resumen financiero; promedio coincide en los dos dashboards; selector Marketing cambia/restaura aria-pressed. Build final PASS; smoke final verifica Asistencia, No shows, dos tarjetas de promedio y desglose de comisiones. Servidor local 3100, sesión 94017. No declarar coherencia global de todas las rutas: persisten conciliaciones de datos, fuentes de objetivos/brief y granularidad histórica de devoluciones. Clientes fuera del alcance a petición del usuario.

## Aclaración del primer pago medio (28-sep)

El usuario aclara que Cash Collected medio debe medir la primera transacción de la venta nueva, no el cash total del periodo. Helper compartido `promedioPrimerPago` en `lib/finance/nuevo-vs-recurrente.ts`, consumido por Negocio/Ventas y dashboard principal. Historial completo de cobros, una primera transacción por venta activa del periodo, sin cuotas posteriores ni ventas antiguas; corte a fin del periodo y ausencia explícita si falta un pago o el primero es ambiguo. Documento METRICS actualizado con la definición corregida. Quality PASS (1133 unit, 3 skip; 774 métricas), build PASS y dead-code informativo. Smoke autenticado confirma que el promedio corregido coincide entre Unit Economics y dashboard principal. Local 3100 activo, sesión 19536. No cambia cobros ni cash total. Producción pendiente de PR #278.

**Verificación posterior del mismo 3-oct:** después de capturar 1 venta/1 cobro y los dashboards coincidentes, otra consulta de base de datos devolvió 0 ventas y 0 cobros. El agente no borró esos registros. El QA compartido volvió a ser modificado/limpiado por un proceso externo (autor no identificado en esta última comprobación). No recrear automáticamente la prueba. El PASS acotado describe el estado comprobado inmediatamente después del alta, no persistencia garantizada ni cierre del problema de aislamiento de QA. Finanzas llegó a mostrar facturación anterior con cobros a cero durante este cambio; no usar ese estado para diagnosticar una fórmula incorrecta sin estabilizar las fuentes.

## 2026-10-04 · Cierre de la auditoría F-series (parte 2)

- Fusionados: #345 (F22/F18/F23), #346 (F08), #347 (F15), #348 (F14/F16), #349 (F21).
- Aprendizaje CI: `npm test` y `npm run test:metrics` son dos suites; el CI corre en UTC, así que los
  tests de fechas deben fijar zona/`now`. Los E2E cancelados por la concurrencia global se relanzan
  con la cola vacía (`gh run rerun --failed`).
- Pendiente de usuario: F04 (tipo de cambio), F11/F12 (mapeo de setters, histórico esperado por fuente).
- SIGUIENTE: migraciones F01 `20261003120000` y `20261003130000` (en prod, solo en la rama
  `claude/app-continuation-lpbupf`) → traerlas a `main` verificando que coinciden con prod.

## 2026-10-04 · Migraciones F01 traídas a `main`

- `20261003082207_gate_team_scope_to_leadership.sql` y `20261003122304_scope_stripe_payments_to_attribution.sql`
  (copiadas de la rama `claude/app-continuation-lpbupf`, commits e24e856 y d04849c) con la versión con la
  que están REGISTRADAS en producción. Verificado contra `pg_policies` vivo: las 8 políticas y
  `is_team_scope_allowed()` coinciden con lo que dicen los archivos. No se ha ejecutado nada en la base.
- Deriva de historial preexistente (no tocada): varias migraciones del repo no figuran en
  `supabase_migrations.schema_migrations` y otras están registradas con otra versión. Reconciliarla es
  un trabajo aparte y requiere `supabase migration repair` (cambia el registro de prod: pedir confirmación).

## 2026-10-04/05 · Cierre de auditoría, F04/F05/F07/F10/F33, rendimiento y seguridad

**Fusionado** (todo en `main`, CI verde): #345 F22/F18/F23 · #346 F08 · #347 F15 · #348 F14/F16 · #349 F21 · #352 migraciones F01 con versión registrada · #354 F30/F31 · #356 F07 · #357 F05 · #358 F33 · #359 F04 · #360 F10 · #361 hotfix de rendimiento · #363 seguridad · #367 SQL de funciones.

**Migraciones aplicadas en producción con confirmación:** `20261004163301_stripe_payments_refunded_at`, `20261004172134_stripe_payments_fx`. Aplicado desde el editor SQL (no registrado en `schema_migrations`): `20261005134300_endurecimiento_funciones`.

**Lecciones**

- Un cambio en `lib/dates/business.ts` (F14) construía `Intl.DateTimeFormat` por llamada y colgó las pantallas (100k llamadas: 5,3 s → 17 ms con caché). Hay test de rendimiento en `tests/f14-periodo-zona-negocio.test.mjs`.
- Antes de subir: `npm run format:check`, `npm test`, `TZ=UTC npm run test:metrics` (dos suites distintas) y `tests/funnels/*`.
- Una migración que añade columnas leídas por el código se aplica ANTES de fusionar el PR.
- E2E cancelado por la concurrencia global ≠ fallo: esperar cola vacía y `gh run rerun --failed`; tras fusionar, el run de `main` cancela los de otros PR.
- El clasificador de Claude Code bloquea `apply_migration` en algunos casos («Protected-Scope IaC Apply»): no esquivarlo; pegar el SQL en el editor de Supabase o añadir regla de permiso.

**Pendiente — decisión o acción de Alex**

- F12: confirmar que Meta se espera completo desde 2026-08-01 (abril parcial, mayo-junio sin datos, julio 4 días) → antes de esa fecha «sin dato», no 0 €.
- F33/Meta: generar el token del System User y pegarlo en Integraciones (`docs/META_SYSTEM_USER.md`); con una sola cuenta activa se selecciona sola. Reconectar Instagram.
- Cloudflare: `app` apunta a Vercel sin proxy (nube gris); activar proxy con SSL Full (strict) probando antes en subdominio, reglas de rate limiting (recuperación, `/api/public-contracts`, `/api/vsl`, `/api/track`, login), Bot Fight Mode, Turnstile. Ver `docs/SECURITY_HARDENING.md`.
- Supabase: activar _Leaked password protection_; límites de login/OTP; revisar Redirect URLs.
- Vercel: borrar el proyecto duplicado `growth-ops-app`.
- Diana: enlace de colaborador (las próximas agendas con setter por enlace; sin default en código — decisión F11).
- Revisar 13 citas canceladas con evidencia de Fathom/compra; closers confirman 239 asistencias provisionales.
- F34: comprobar en Vercel si `ONBOARDING_INBOUND_SECRET` está puesta (la pantalla dice «sin configurar» y a la vez «último evento hace 1 d»).

**Pendiente — técnico (siguiente trabajo)**

- F23: separar firma / HTTP / ausencia esperada en Data Health.
- Backfill: el próximo sync de Stripe rellena `refunded_at` de los 11 reembolsos y el tipo de cambio del pago en USD; hasta entonces las devoluciones restan en el mes del cobro (declaradas como «sin fecha») y el USD cuenta sin convertir… verificar tras el primer sync.
- CSP de scripts en modo «solo informe» (necesita antes un endpoint que reciba los informes).
- Extensiones `vector`/`pg_trgm` en `public` (bajo riesgo, ventana de prueba).
- Deriva del historial de migraciones (varias del repo no figuran en `schema_migrations`): `supabase migration repair` cambia el registro de producción → pedir confirmación.
- Dependabot #229 (eslint 10, CI falla) abierto a propósito. Ramas sin fusionar a propósito: `chore/ux04-formato-moneda-fuente-unica`, `feat/port-pr225-ads-filter-nuevo-recurrente`, `codex/*`, `rescate/*`.

## 2026-10-07 · CERRADO — ajuste de comisión por venta y colaborador (PR #392)

**Petición de producto:** desde `/[tenant]/comisiones`, al seleccionar un colaborador, mostrar únicamente sus ventas atribuidas y permitir corregir cada comisión: cambiar el porcentaje o marcar la venta como «No comisiona». Las comisiones ya pagadas no se borran; se compensan mediante un ajuste trazable.

**Estado final:** PR #392 fusionada en `main` (`1f75cf48`), migración
`20261006150000_adjust_sale_collaborator_commission` aplicada y verificada en Supabase producción,
CI completo verde y Vercel producción READY en `app.scalixsystems.com`. La rama remota fue borrada.

**Implementado:**

- `app/[tenant]/comisiones/page.tsx`: amplía la relación de venta con el porcentaje del colaborador y monta el detalle cuando admin/director selecciona una persona.
- `components/commissions/CollaboratorSalesReview.tsx`: una fila por venta con cliente, fecha, facturación, cash collected, base, porcentaje, comisión generada, pendiente y pagada; vista móvil; diálogo de ajuste con motivo obligatorio y atajo «No comisiona».
- `app/api/[tenant]/evergreen/commissions/adjust-sale/route.ts`: POST limitado a admin/director y al tenant autorizado; valida venta, usuario, porcentaje 0–100 y motivo 3–500; invoca RPC únicamente con service role en servidor.
- `lib/commissions/dashboard.ts`: `buildCollaboratorSaleReviews`, que agrupa el ledger por venta, evita duplicar el mismo cobro, separa pendiente/pagado y respeta ajustes negativos/cancelaciones.
- `tests/commission-sale-review.test.mjs`: regresiones de deduplicación y estados/direcciones.
- `supabase/migrations/20261006150000_adjust_sale_collaborator_commission.sql`: RPC atómica `SECURITY DEFINER`, `search_path` fijo y ejecución revocada a `PUBLIC`, `anon` y `authenticated`. Recalcula filas abiertas, conserva las liquidadas, crea un true-up positivo/negativo, actualiza la atribución de la venta y registra `audit_logs`. El último parche que conserva `participant_type` (`affiliate`/`collaborator`) ya está staged.

**Investigación aplicada:** el patrón sigue los estados de Salesforce Spiff: detalle por operación, ajuste manual positivo/negativo por periodo y clawback enlazado al negocio original. Referencias: `https://help.salesforce.com/s/articleView?id=sales.spiff_statements_admin.htm&type=5`, `...spiff_statements_manual_adjustments.htm&type=5` y `...spiff_rules.htm&type=5`.

**Validación ejecutada de verdad en clon temporal `/tmp/growthops-commission-adjust-3`:**

- Prettier: PASS.
- Lint: PASS, solo avisos preexistentes.
- Typecheck: PASS.
- Tests focalizados: 5/5 PASS (3 anteriores del dashboard + 2 nuevos).
- `npm run test:metrics`: 783/783 PASS.
- Build de producción con variables placeholder: PASS; incluye la nueva ruta API.
- `git diff --cached --check`: PASS después de dejar staged el parche SQL y este handoff.
- `npm test` canónico: NOT AVAILABLE en esta máquina porque Node v26.8.2 ya no acepta `--experimental-transform-types`. Ejecutado sin esa flag: 1404 PASS, 3 SKIP, 1 FAIL únicamente en `tests/apify-retry-scenario.test.mjs` por parameter properties TypeScript no soportadas por el modo strip-only de Node 26. Es incompatibilidad del harness/entorno, no un fallo relacionado con este cambio; CI con la versión soportada de Node debe decidir.

**Prueba de integración SQL sin persistencia:** se creó la función dentro de `BEGIN`, se ejecutó contra una venta histórica real que tenía comisión abierta y pagada y después se hizo `ROLLBACK`. Resultado esperado observado: una fila abierta recalculada/cancelada y true-up negativo de la parte ya liquidada. Verificación posterior: función no persistida, cero ajustes persistidos y cero filas modificadas. Producción quedó intacta.

**Privacidad/dato real:** no publicar identificadores ni importes del tenant en PR, commits o documentación. El diagnóstico mostró una atribución histórica anterior a la fecha acordada por el usuario, pero **no se corrigió**. No ejecutar el ajuste real sin autorización explícita, porque afecta un ledger financiero ya parcialmente liquidado.

**Verificación final:** CI ejecutó format, lint, typecheck, dead-code, unitarias, métricas, build,
Smoke E2E, gitleaks y Vercel Preview: PASS. En producción se verificó con sesión autenticada el
filtro de colaborador, el detalle por venta y el diálogo de ajuste; se cerró sin guardar y no se
alteró ningún dato financiero. La RPC quedó `SECURITY DEFINER`, con `search_path` fijo y ejecución
limitada a `service_role`/`postgres`.

**Riesgo funcional abierto:** el detalle se construye a partir del ledger filtrado de comisiones. Los filtros de fecha existentes se aplican sobre `created_at` de la comisión, no necesariamente sobre `sale_date`; comprobar que el copy deja claro «según filtros activos» o ajustar la fuente sin romper el dashboard. También validar si un miembro setter/closer sin filas de colaborador debe ocultar por completo este bloque en lugar de mostrar empty state.

«No comisiona» conserva la atribución histórica (`affiliate_id`) y guarda porcentaje 0. La regresión
permanente impide volver a borrar esa atribución. El diálogo recupera el estado tras una caída de red
y permite reintentar. No se ejecutó ningún ajuste financiero real durante la validación.

# Centro de integraciones OAuth + webhooks por proveedor — IMPLEMENTADO, pendiente de PR, 8-oct-2026 (Codex)

- **Rama única:** `codex/oauth-integrations-hub`. Implementa OAuth nativo y firmado para YouTube,
  Meta Ads e Instagram; separa sus permisos/tokens para no ampliar ni romper una autorización con
  otra; añade entrada con Google mediante Supabase Auth; y coloca el estado de cada webhook dentro
  de la ficha de su proveedor.
- **Invariante:** no se publica ningún botón OAuth que no tenga callback, state antifalsificación,
  intercambio de token y persistencia cifrada funcionales. Los tokens/API keys permanecen como
  alternativa solo cuando el proveedor los soporta de verdad.
- **UX:** desaparece el panel global «Webhooks entrantes»; URL, firma, último evento y diagnóstico
  viven dentro de Calendly, Stripe, GHL, Hotmart, Whop o la aplicación correspondiente.
- **Compatibilidad:** Meta/Instagram y YouTube conservan el token manual como alternativa. Google
  Analytics y Gmail comparten el cliente Google; Calendar sigue siendo OAuth personal por miembro.
  Stripe se mantiene con clave restringida porque la app lee la cuenta propia y no actúa como una
  plataforma Connect. Los proveedores solo API-key no reciben botones OAuth ficticios.
- **Configuración externa pendiente:** registrar los callbacks
  `https://app.scalixsystems.com/api/oauth/google/callback` y
  `https://app.scalixsystems.com/api/oauth/meta/callback`, habilitar Google en Supabase Auth y
  aprobar los permisos de Meta. Calendly y GHL soportan OAuth, pero requieren crear sus respectivas
  apps de desarrollador y cargar Client ID/Secret; hasta que existan esos datos se conserva el modo
  token, que ya funciona. Esto es `NEEDS_VALIDATION`, no una conexión probada en producción.
- **Validación local:** format y lint PASS (advertencias heredadas), typecheck PASS, focales OAuth /
  webhooks 64/64, unitarias 1.488/1.491 (las tres restantes necesitan DNS a Supabase producción),
  métricas 788/788, build de producción PASS y `npm audit --omit=dev` 0 tras subir Next 15.5.27.

# CERRADO · SPEC-03 PR-0 Baseline forense (13-oct-2026, Codex)

- **PR:** #473 fusionada en `main` como `d5783b09`; despliegue de producción Vercel `READY`.
- **Alcance reclamado:** auditoría y primera corrección de causas raíz de discrepancias en agendas y
  clasificación paid→organic; linaje de `appointments`, `contact_attributions`, sync/webhooks de
  Calendly/GHL/Google Calendar, consumidores de KPIs y pruebas relacionadas.
- **Límites:** no se ejecutan backfills ni DDL destructiva en producción; cualquier mutación histórica
  requerirá dry-run, snapshot/rollback y evidencia agregada previa. No se toca trabajo sin fusionar de
  otros agentes ni los cambios locales del checkout principal.
- **Estado:** PR-0 documentado en `docs/TRACKING_AUDIT.md`; dos fixes seguros implementados: selección
  determinista de la agenda canónica y origen `Sin atribuir` cuando solo existe fuente administrativa.
- **Validación:** quality completa PASS (format, lint sin errores, typecheck, unitarias y 788/788
  métricas); focales de deduplicación/procedencia 26/26 PASS.
- **Producción:** solo consultas agregadas de lectura; sin DDL ni backfill. Baseline WDC: 691 agendas,
  2 pares exactos contacto+minuto con estados incompatibles y 0 agendas sin contacto/closer.
- **Verificación final:** CI completo, build, Smoke E2E, release gate y Vercel Preview PASS. Ruta
  autenticada `/women-digital-closer/crm/agendas` comprobada en producción; las agendas sin evidencia
  de adquisición muestran `—` y no `Web/directo`.
- **Siguiente acción:** PR-1 con el contrato único de métricas y la eliminación de
  `sin atribuir = orgánico` en filtros.

# EN CURSO · SPEC-03 PR-1 Canonical Metrics (13-oct-2026, Codex)

- **Rama:** `codex/canonical-metrics`, desde `main` (`d5783b09`).
- **Contrato implementado:** `summarizeAttendance()` centraliza asistencias, no-shows, pendientes,
  canceladas y reprogramadas. El Show Rate usa únicamente resultados explícitos:
  `shows / (shows + no-shows)`; pendiente nunca equivale a no-show y ausencia de muestra devuelve
  `null`, no 0%.
- **Consumidores migrados:** motor de agregados, Unit Economics, métricas de equipo de Agendas y
  comparación del embudo comercial. `period-funnel` y cohortes consumen ahora el mismo predicado de
  cancelación.
- **Definiciones alineadas:** registro de métricas y registro consultable por IA usan la misma fórmula,
  denominador y exclusiones.
- **Atribución:** Unit Economics ya no etiqueta `no_atribuidos` como `organico`; el filtro y el tipo
  interno se llaman `sin_atribuir`. Orgánico solo se muestra cuando existe evidencia orgánica real.
- **Compatibilidad:** aliases históricos de cancelación (`canceled`, `cancelada`, mayúsculas y
  `no_show_cancel`) se leen sin cambiar el vocabulario canónico escrito por las integraciones.
- **Validación provisional:** typecheck PASS; focales de métricas y asistencia 42/42 PASS. Falta quality
  completa, commit, PR, CI y verificación de despliegue.

# EN CURSO · Integridad de reservas y exclusión manual de atribución (13-oct-2026, Codex)

- **Rama:** `codex/noelia-commission-reconcile`, desde `main` (`812c693b`).
- **Alcance reclamado:** impedir que un cobro marcado como no elegible genere comisiones, incluso
  durante una reconciliación; hacer persistente una exclusión manual de colaborador para que los
  backfills no la reviertan; y ejecutar una corrección financiera auditada autorizada por el
  propietario. No se modifican las asignaciones ni comisiones de setter/closer.
- **Protección de datos:** nombres, identificadores e importes reales del tenant quedan fuera del
  repositorio, commits y PR. La corrección productiva se validará con dry-run y dejará `audit_logs`;
  cualquier borrado autorizado conserva antes un snapshot completo y trazable en auditoría.
- **Decisión posterior del propietario:** las filas marcadas como liquidadas pero sin factura real
  también debían borrarse. Se conservó una copia completa de cada fila en `audit_logs` antes del
  borrado, sin tocar ventas, cobros ni lanes de setter/closer.
- **Producción:** migración `block_manual_collaborator_reattribution` aplicada y registrada. El
  ensayo de la corrección completa pasó dentro de `BEGIN/ROLLBACK`; después se ejecutó en una única
  transacción. Resultado verificado: 14 ventas ajenas desvinculadas, 14 contactos bloqueados frente
  a reatribución automática, 21 comisiones de atribución incorrecta y 3 de reserva eliminadas con
  snapshot auditado. Quedan 15 ventas válidas, 0 ventas ajenas y 0 comisiones de reserva.
- **Código:** el hot path corta antes de leer reglas si el cobro no es elegible; la reconciliación
  filtra `is_eligible_for_commission=true`; quitar un colaborador marca un bloqueo persistente que
  respetan API, webhooks, resolver financiero, backfill SQL y un trigger defensivo en PostgreSQL.
- **Validación:** format PASS, lint sin errores (avisos heredados), typecheck PASS, unitarias completas
  PASS y métricas 789/789 PASS. Advisors revisados tras el DDL; no apareció un hallazgo nuevo ligado
  a esta migración (los avisos listados son deuda previa en otros esquemas/tablas).

## 2026-10-14 · Conexión MCP, F23, barrido de ramas y hallazgo F34 (Claude)

**Fusionado:** #510 (transporte MCP) · #511 (F23). También se fusionaron por otros carriles #496 (OAuth Google central), #505, #506, #508 y #509.

- **MCP — "Method Not Allowed" al conectar.** Auditado el servidor contra la spec streamable HTTP 2025-06-18.
  Desviaciones corregidas en `app/api/mcp/route.ts` y `next.config.js`: 401 sin `resource_metadata`
  (RFC 9728); `GET` con `Accept: text/event-stream` respondía 200 JSON (ahora 405); `DELETE` respondía 405
  (ahora 204, servidor sin estado); `notifications/*` desconocidas respondían 404 (ahora 202); faltaban
  `/.well-known/{oauth-protected-resource,oauth-authorization-server}/api/mcp` (forma con sufijo de ruta) y
  CORS. Verificado en producción. Test: `tests/mcp-transporte-conexion.test.mjs`.
  **Pista sin resolver:** el cuerpo del error que veía Alex (`{"type":"error","error":{"type":
"invalid_request_error","message":"Method Not Allowed"},"request_id":"req_011C…"}`) es el formato de
  `api.anthropic.com`, no de este servidor. Si persiste tras el despliegue, hay que saber desde qué cliente
  se conecta (claude.ai conector personalizado, Claude Code, API `mcp_servers`) y qué URL exacta usa.
- **F23 cerrado:** un envío rechazado por firma inválida es un fallo confirmado (`estado: 'rechazo'`, rojo);
  el silencio sigue ámbar. `lib/data-health/webhooks.ts`, `tests/f23-rechazo-de-firma.test.mjs`.
- **F34 — hallazgo:** `ONBOARDING_INBOUND_SECRET` NO existe en las variables de entorno de producción de
  Vercel. La ruta `/api/[tenant]/evergreen/webhooks/onboarding` solo lee esa variable y es fail-closed, así que
  hoy rechaza con 401 todo lo que le llegue de GHL (click / booked / completed del alumno). Acción de Alex:
  generar un secreto, ponerlo en Vercel (`ONBOARDING_INBOUND_SECRET`) y en las URLs/cabeceras `x-ghl-secret` de
  los workflows de GHL; o mover el secreto a `integration_settings` por subcuenta (decisión de producto).
- **Ramas:** borradas `fix/funnel-leads-cruce-identidad` y `codex/instagram-radar-handoff` (su contenido ya
  está en `main`; la de radar solo diferían los dos commits squasheados). Abiertos: Dependabot #436-#439
  (#436/#437/#438 fallan CI por conflicto de peer deps y majors; #439 `googleapis` pide rebase).

**Estado medido hoy:** `main` verde (typecheck, 1719 unit, métricas, lint). Producción sin errores en 24 h.
Crons OK; `instagram` falla por token caducado desde el 11-oct. 33 citas pasadas sin marcar (eran 328).
12 reembolsos con fecha; el pago en USD ya tiene tipo de cambio.

**Siguiente (técnico):** deriva de migraciones (`docs/MIGRATION_RECONCILIATION.md`; `20261013143000` está en
producción y su archivo llegó con #496); restore drill G13 (`docs/runbooks/backup-restore.md`, requiere
decidir proyecto/PITR); decisiones A5 / firma concurrente / outbox de onboarding.

## 2026-10-14 (tarde) · Ajustes globales de plataforma, backups y dependencias (Claude)

**Fusionado:** #514 (ajustes globales) · #515 (17 dependencias minor/patch + ignora majors de eslint y
react-table) · #439 (googleapis 183) · #516 (runbook de backups). #436/#437/#438 cerradas por superadas/ignoradas.

- **Ajustes globales (super admin).** Nueva pantalla _Control de plataforma › Ajustes globales_
  (`/[tenant]/settings/platform/ajustes`) y API `/api/[tenant]/evergreen/platform/settings` (solo super admin,
  audita la clave sin el valor, nunca devuelve secretos). Gestiona `GOOGLE_OAUTH_CLIENT_ID`,
  `GOOGLE_OAUTH_CLIENT_SECRET` y `ONBOARDING_INBOUND_SECRET` desde la app; la variable de entorno sigue
  siendo el respaldo (`lib/platform/settings.ts`, `getPlatformSetting`). Catálogo cerrado: las llaves de
  infraestructura (`CONFIG_ENC_KEY`, `MCP_JWT_SECRET`) NO se gestionan ahí.
  **PENDIENTE: aplicar la migración `20261014120000_platform_settings.sql`** (tabla con RLS sin políticas).
  Sin ella la pantalla avisa y todo sigue con variables de entorno.
- **Backups (G13): hoy no hay.** La organización de Supabase es plan Free y no hay volcado propio. Ver
  `docs/runbooks/backup-restore.md` (opciones A/B/C y dónde hacer el restore drill). Pendiente de decisión.
- **Instagram caducado:** el token de `INSTAGRAM_ACCESS_TOKEN` guardado el 11-oct murió ese mismo día
  (sesión de usuario de 2 h pese al intercambio a larga duración); Instagram cae al `META_ACCESS_TOKEN` si no
  hay uno propio. Solución estable: token de System User con permisos de Instagram (docs/META_SYSTEM_USER.md).
- **F34 confirmado como «no se usa»:** el webhook de onboarding no se está usando; nada que reparar.

## 2026-10-14 (noche) · Calendly por closer, Fathom personal, ADS vs WEB, Instagram y revisión (Claude)

**Fusionado:** #522/#523/#524/#525/#526/#528/#530/#531/#532.

- **Calendly (Danielle):** el cron se cortaba siempre tras ~10 eventos y recibía primero las reservas más
  lejanas (`sort desc`). Ahora ASC y se omite lo ya guardado con el mismo `updated_at`/estado/closer
  (`eventosCalendlySinCambios`). Danielle pasó de 1 a 7 citas tras dos pasadas; el resto entra en las siguientes.
- **Fathom por closer:** `user_fathom_connections` (clave cifrada, RLS sin grants), botón «Mi Fathom» en Agendas,
  cron `cron-fathom-closers.yml` cada 30 min. La clave personal NO encola reuniones sin cita candidata (PII).
  Calendario personal de Google: ya existía (Agendas › Google Calendar).
- **Origen ADS vs WEB** (`lib/appointments/lead-origin.ts`): medio de pago, id de anuncio en `utm_source`,
  red de Meta sin medio orgánico, o anuncio/campaña resuelto → ADS. Directo/SEO/referido/bio → WEB.
- **Instagram:** la pasada superaba los 60 s (45-54 s ya antes). Medias en lotes de 6 en paralelo con
  presupuesto, pasos opcionales solo con margen y tiempos por paso en el log. Resultado: 31 s, 25 reels.
  Un run muerto por 504 deja la fila en `running` y bloquea el cron hasta que el barrido la cierra (30 min).
- **Google OAuth:** el permiso `email` llega como URL completa; la comparación literal marcaba error. Corregido
  y la conexión ya marcada se repara sola al abrir Integraciones.
- **Contratos:** solo bloquea quien tiene un contrato `enviado` desde la app y sin firmar.
- **Pendiente de Alex:** repegar en Integraciones `META_APP_SECRET`, `RESEND_API_KEY` y `YOUTUBE_CLIENT_SECRET`
  (aparecen con `decrypt_error`: guardados con otra `CONFIG_ENC_KEY`); que cada closer pulse «Mi Fathom» y
  «Google Calendar»; elegir A/B/C de backups (hoy no hay; plan Free).

## Cierre del segundo barrido (28-nov, sin commit)

Pedido: «solucionalo todo y revisa todo otra vez». Se midió otra vez el patrón «un hueco no es un
cero» (`const { data } = await …` sin `{ error }`) y se corrigieron **43 lecturas en 20 ficheros**, en cuatro
filas del ledger: `SEG-03` (rol y subcuenta en API), `SEG-04` (webhooks y formación), `SEG-05`
(atribución: tracking, closer, colaborador) y
`SEG-06` (las seis tools del asistente). Antes, un fallo de BD se servía como 403, 404 «no
encontrado», «sin bloqueo», «0 campañas» o **agenda duplicada**. Los descartes del barrido (correo,
ajustes, snapshots de GHL, etiqueta de marketing, listas de UI) están con su motivo en
`DECISIONES-PENDIENTES-ALEX.md`.

Regresión: `tests/lecturas-rol-fail-closed.test.mjs` (5) y `tests/lecturas-fail-closed-w12.test.mjs`
(10) — **15/15**, ejecutados con el runner canónico.

Gate final: `npm run quality` **EXIT=0**; `format:check` limpio, `lint` 0/0, `tsc` 0 errores,
`npm test` **2927/2927**, `test:metrics` **789/789**; escrituras ciegas **1070 ficheros / 581 ok / 0**;
tenant **710 / 0 candidatos**; columnas fantasma **tier1 0 / tier2 13** (solo `DB-02` es real).

Sigue sin resolverse lo que depende de Alex o de accesos:
(`OPS-01`, `OBS-01`, `W9-02`, `REF-01`, `TRK-01`(a), `INT-01`, `PERF-01`, `STD-02(b)`, `DB-02`, `W2-01/03/04/06`): está en
`docs/CODEREVIEW_PLAN.md` §Pendiente-de-Alex.

## Prueba en ejecución de las lecturas (28-nov, sin commit)

Pedido: demostrar **ejecutando** (no leyendo) que las lecturas corregidas fallan cerrado. Hecho con
`tests/lecturas-fail-closed-ejecucion.test.mjs` (**23 tests** en el runner canónico) y los dobles de
`tests/fail-closed/`: cliente Supabase falso por tabla, cookies y helpers de sesión sustituidos,
handlers reales.

Cubierto: rutas de rol/subcuenta (form-config, suggestions, collections/[id], documents/*,
cron/sequra-morosos, eventos/replay, requireTenant), firma pública (sign y sign-student),
contracts/my-status, ga4, formación, los cuatro webhooks y la atribución (tracking, closer,
colaborador). Todas responden **500** con su mensaje, nunca 403/404/vacío/`ok:true`.

**Desviación encontrada y corregida en el mismo pase**: los webhooks de contrato, Calendly y GHL
resolvían la subcuenta sin `{ error }`; un fallo de BD daba **401 «secreto inválido»** y el
proveedor no reintentaba (entrega perdida). Ahora 500 «No se pudo comprobar la subcuenta»,
re-probado en el mismo fichero de test.

Asistente AI: las 6 tools lanzan en vez de devolver `[]` y `runAgent` (contra un endpoint Anthropic
falso) entrega al modelo `is_error: true`.

Gate final sobre el árbol completo: `npm run quality` **EXIT=0**; `format:check` limpio, `lint` 0/0, `tsc` 0 errores,
`npm test` **2927/2927**, `test:metrics` **789/789**. Sin commit, sin push, sin PR.

## Tercer barrido de lecturas (28-nov, sin commit)

El escáner de lecturas sin `{ error }` dio **198 candidatos**; se corrigieron los que cambian un
resultado (entrega de webhook, firma, PII, dinero, duplicados) y se documentó el resto en
`docs/DECISIONES-PENDIENTES-ALEX.md` §Tercer barrido.

**12 correcciones**: subcuenta en `webhooks/{stripe,fathom,ghl-mensajes,onboarding}` (404/401 → 500),
compra (Hotmart/Whop) y Typeform (401 → 500), contrato y ventas de `onboarding` (404 → 500),
`sign-student` POST (no firma sin poder leer al alumno), `erase-person` (no declara «completo» sin
correos), `meta/sync` (aborta en vez de funnel a cero / campañas duplicadas), `youtube/backfill`
(no re-encola todo), `generar-pieza` (mensaje propio) y cutoff de colaboradores (no atribuye sin fecha).

`tests/lecturas-fail-closed-w13.test.mjs`: **14 tests** en el runner canónico (los casos de ruta y
de lib ejecutan el código real con el fallo inyectado; el resto asegura los guards que necesitan red/LLM).
Falsos positivos cerrados: `DB-02`, `kpi_daily_reports.is_active`, `W0-01` (knip ejecutado).

## Auditoría del lote W13 y de los 10 «bloqueados» (28-nov, sin commit)

**Distinción en dos direcciones.** `tests/fail-closed-distincion-w13.test.mjs` (**11**) demuestra que
una fila ausente sigue dando su 401/404/resultado vacío en los cinco webhooks y en las libs
(`erase-person`, `generar-pieza`, `youtube/backfill`), y que en `onboarding`, `sign-student` y el
cutoff de `ghl` el guard del error está ANTES del «no hay» sin cambiarlo. `lecturas-fail-closed-w13`
(**14**) cubre la otra mitad (fallo → 500 / aborta).

**Matriz de reversión, 13/13.** Cada guard se revirtió en el árbol real (`if (XErr)` → `if (false)`),
se ejecutó su prueba, se comprobó que se ponía roja por la aserción correcta y se restauró el
fichero verificado byte a byte. Ninguna prueba se quedó verde sin la corrección.

**Ítems «bloqueados» revisados contra el código**: resueltos `STD-02(a)`, `STD-02(b)` (token
`--brand-fallback`), `W9-02` —**probado en navegador real**, no solo con aritmética—, `TRK-01(b)`
(ya implementado, con prueba) y la parte de repositorio de `DB-02`/`W2-03`.
Siguen externos, con la acción exacta escrita en el ledger: `OPS-01`, `OBS-01`, `INT-01`, `REF-01`,
`PERF-01`, `TRK-01(a)`, `W2-01/04/06`.

Gate final sobre el árbol completo: `npm run quality` **EXIT=0** (`tsc` 0 errores, `npm test` **2961/2961**, `test:metrics` 789/789, `format:check` limpio, `lint` 0/0) y `npm run build` **EXIT=0**. Matriz de reversión 13/13, restaurados y verificados byte a byte. Sin commit, push, PR ni merge. (Tras la limpieza posterior de tests, la suite mide **2959/2959**: se quitó una aserción duplicada y se fusionaron dos tests de migraciones.)

### Cierre del 28-nov (segunda pasada): W9-02 en Chromium y migraciones únicas

**W9-02 probado de verdad.** `scripts/verificar-ui-subcuentas.mjs` (`npm run audit:ui`) lanza Chromium
(Playwright ya instalado en el repo; faltaba el navegador: `npx playwright install chromium`, ~99 MiB)
con el CSS compilado de `.next/static/css`, renderiza el marcado exacto de la fila de subcuentas y mide:
**4.70:1** en claro y **6.76:1** en oscuro para el «s/d», y box-shadow de **4 px** al llegar con Tab en
ambos temas. `--fracaso=token` y `--fracaso=foco` lo ponen en rojo (exit 1), así que la medida no es
decorativa. Limitación explícita: no se navega la ruta autenticada `/settings/subcuentas` (no hay
credenciales de tenant en el entorno); se mide el marcado real con el CSS real.
`tests/ui-contraste-subcuentas.test.mjs` queda etiquetado como **aproximación aritmética** para el gate (sus 3 tests no repiten el nombre accesible ni el aviso de contadores ilegibles: eso vive en `tests/subcuentas-estado-desconocido.test.mjs`); se comprobó que se pone roja al romper el token (`215 16% 82%` → 1.55:1) y al anular el anillo de foco, y que lee las mismas clases que el componente (`text-muted-foreground` sobre `bg-card`). Dependencia para reproducirlo: Playwright ya estaba en el repo; solo faltaba el navegador (`npx playwright install chromium`, ~99 MiB).

Gate final del árbol: `npm run quality` **EXIT=0** (`tsc` 0, `npm test` **2959/2959**, `test:metrics` 789/789, `format:check` limpio, `lint` 0/0), `npm run build` **EXIT=0** y `npm run audit:ui` **EXIT=0**. Sin commit, push, PR ni merge.

**Migraciones consistentes.** `tests/migraciones-versiones-unicas.test.mjs` (4): 151 ficheros / 151
versiones únicas, patrón de nombre, SQL de Fathom (`ADD COLUMN IF NOT EXISTS contact_id` + backfill) y de
`knowledge_embeddings` intactos bajo el nombre nuevo, y cero referencias a los nombres viejos en código,
tests, scripts y docs recorriendo **todo el árbol** (antes eran seis carpetas: una cita en `components/`
o en un `.md` de la raíz se escapaba). Renombrada también la migración de `knowledge_embeddings` que compartía la versión 23:00 → `20260919231000`
(DDL idempotente) para eliminar la última colisión. Aplicar y registrar sigue siendo de Alex.

El filtro de «calidad de contactos» de la misma pantalla también usa `canalDe` (#821): leía `source`
crudo y ofrecía «typeform», «ghl_import» y «calendly» como canales. Ahora la fila trae el canal del
toque y la columna Fuente y las opciones del filtro muestran ese canal.

La tabla first-vs-last por contacto pinta el canal de cada toque con `canalDe` (#823), no
`first_utm_source`/`last_utm_source` en crudo, y el hueco usa el mismo texto que las barras. La tabla de
calidad y los dos selectores dicen «canal» y no «fuente». `npm run typecheck` en el checkout compartido
falla por `app/[tenant]/students/page.tsx` (trabajo de otra hebra, sin commitear): el typecheck de esta
rama en un worktree limpio sale en 0.

El hueco «sin canal» de la pantalla de Atribución tiene ya una sola etiqueta: `SIN_CANAL` en
`lib/contacts/canal-alias.ts` («Directo/Sin UTM»). La usan las barras, las dos tablas, la cobertura y el
embudo (`lib/analytics.ts`, `lib/ads/funnel.ts`, `AttributionCoverage`, `contact-timeline`). Antes
convivían «Directo/Sin UTM» y «Directo / Sin atribuir». Test de regresión en
`tests/atribucion-colaboradora-utm-content-y-canal.test.mjs`: falla si vuelve un segundo nombre.

Vocabulario unificado en pantalla (una etiqueta por concepto): importe vendido = «Facturación»;
cita = «Agenda»; inasistencia = «No se presentó»; asistencia = «Asistencias»; paso del embudo =
«Cierres»; rol = «Colaboradora»; cobros = «Cobros» (el menú decía «Pagos»); estado vacío = «Sin
datos». Rutas, columnas y roles de base de datos NO se renombran. Regresión:
`tests/vocabulario-unico.test.mjs`.

Configuración › Usuarios preselecciona las páginas del ROL al abrir a una persona o al invitar
(`paginasPorDefectoDeRol`); cambiar el rol recalcula la lista. Al guardar se compara con el rol y se
guarda `page_overrides = null` si coincide (`overrideDesdeSeleccion`), así la persona sigue heredando
los cambios del rol; solo se guarda lista explícita con el añadido o quitado del admin. Regresión:
`tests/pantallas-por-rol.test.mjs`.

Importación de contratos desde GHL ajustada al esquema oficial de `GET /proposals/document` (v3): el
mapeo vive en `lib/contracts/ghl-import.ts` y usa `recipient.shareLink` para `url` (el documento no
trae URL directa), elige al destinatario firmante (`role: 'signer'`, `isPrimary`) en vez del usuario
remitente, toma `signedDate` para `signed_at` con respaldo en `updatedAt`, y acepta `total` numérico o
texto. La idempotencia (`ghl_document_id`) y el enlace por `ghl_contact_id`/email se prueban en
`tests/contracts-import-ghl.test.mjs`. La validación real contra la subcuenta `women-digital-closer`
queda pendiente: su `GHL_API_TOKEN` está cifrado en `integration_settings` y la `CONFIG_ENC_KEY` local
es el placeholder `[SENSITIVE]`; Vercel no devuelve el valor real por CLI/API.

Revisión de cierre del lote (22-dic): corregidas inconsistencias entre API, UI y tests. El superadmin
puede importar contratos de GHL como en el botón de la pantalla; en Alumnos los filtros «Agendado» y
«Sin abrir accesos» usan el mismo criterio que el funnel; en Campañas la pestaña `view` vive en la URL
y responde al enlace del menú; los nombres de campaña/anuncio desde UTM comparten un helper único
(`esSenalMeta`/`utmLegible`) que no convierte tráfico orgánico en Meta; Header usa el mismo nombre de
marca que el sidebar y resetea el logo fallido; `ResumenEscalado` permite reintentar; `funnel-eventos`
declara también las lecturas de citas recortadas. Checks: `npm run quality` (format, lint, typecheck,
tests y test:metrics) y `npm run build` OK (`BUILD_EXIT:0`). La validación real contra GHL sigue
pendiente de una credencial descifrable.
