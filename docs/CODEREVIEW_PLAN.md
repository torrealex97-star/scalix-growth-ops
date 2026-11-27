# Code review por secciones — plan de ejecución (v2, 27-nov-2026)

Sustituye al plan del 4–5-nov. La app creció desde entonces (149 migraciones, 283 rutas API,
368 suites), así que el recorrido se rehace por olas con un protocolo fijo y un estado verificable.
Este documento es el plan y su registro de ejecución; los hallazgos viven en
[AUDIT_LEDGER.md](AUDIT_LEDGER.md) y la coordinación en [ACTIVE_HANDOFF.md](ACTIVE_HANDOFF.md).

## Criterio de «hecho»

Ningún hallazgo queda en «pendiente»: o corregido con test de regresión, o en `AUDIT_LEDGER.md`
con ID, evidencia, dueño y bloqueo, o descartado por escrito en `DECISIONES-PENDIENTES-ALEX.md`.
«Mejorable» sin defecto ni medición detrás no entra: cero refactors, renombrados, dependencias o
capas nuevas por gusto.

## Punto de partida (medido el 27-nov)

- 442 ficheros en `app` (283 rutas API, 128 páginas), 451 en `lib`, 183 en `components`,
  149 migraciones y 368 suites de test.
- Árbol de trabajo: rama `feat/formacion-pantallas-por-miembro` (1 commit local sin PR), 8 ficheros
  de Instagram sin commitear y untracked de carruseles/`hooks`/`verificacion-visual-778` de otra
  hebra (no se tocan).
- CI de GitHub parado por facturación: los 11 workflows fallan en 3 s. Es el gate real.
- Sentry: 0 issues en toda la historia del proyecto → o no hay errores o falta el DSN.
- Deuda medida: 12 `any` (10 reales), 0 `@ts-ignore`, 115 `select('*')`, 6 `console.log`,
  83 TODO/FIXME/HACK y 24 rutas API sin un guard reconocible por grep.
- Ledger abierto al empezar: PERF-01, TRK-01, INT-01, DEP-01, REF-01, RUN-01, STD-02.

## Protocolo por sección (los mismos 15 puntos en todas)

1. Entrada externa validada (zod) y auth/tenant antes de leer o escribir.
2. `{ error }` consumido en TODA query, count incluido (escáner de escrituras ciegas).
3. Un hueco no es un cero: leer mal ≠ 0 filas; omitir la clave del upsert en vez de escribir 0;
   UI con «fuente ilegible + reintentar».
4. Fechas solo-día por los helpers UTC de `lib/sales/plan-cuotas.ts`; TZ en agenda.
5. Deadline en TODA llamada externa + corte declarado (`truncated`/`pendientes`);
   presupuesto de cron ≪ `maxDuration` (60 s).
6. Idempotencia y claim atómico antes de un efecto externo.
7. `tenant_id` en cada query; sin `select('*')` nuevo; proyección, orden, límite y paginación.
8. Sin `any`, `@ts-ignore` ni `console.log` de depuración (usar `evt:` estructurado).
9. Una sola fuente de verdad por operación; sin consultas ni helpers duplicados.
10. UI: carga / error / vacío con reintento; foco, teclado, etiquetas, contraste, móvil;
    tokens (accent `#2563EB`).
11. Dinero: céntimos/decimales, moneda del cobro, sin importes inventados.
12. Webhooks: firma fail-closed, `timingSafeEqual`, idempotencia por `event_id`.
13. Test de regresión por cada bug corregido, lanzado por el script canónico.
14. Código muerto que deja el cambio, fuera; `knip` solo informa.
15. Cambio mínimo y justificado en el ledger.

## Olas

Una ola = una rama corta = un PR (máximo 2 si la sección lo exige). Antes de empezar, fila de
reclamo en `ACTIVE_HANDOFF.md`; al cerrar, hallazgos con ID y resumen INSPECTED/TESTED/VERIFIED.

| Ola | Sección                      | Ámbito                                                                                                                                                                        | Estado (27-nov)                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --- | ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| W0  | Preparación y gates          | plan, tablero, línea base, Sentry, CI                                                                                                                                         | Parcial: plan y línea base hechos; DSN y CI dependen de Alex                                                                                                                                                                                                                                                                                                                                                                                                |
| W1  | Núcleo y plataforma          | `middleware.ts`, `app/[tenant]/{layout,login,recover,perfil}`, `lib/{auth,supabase,security,tenants,dates,timezone}`, auth/admin API, `app/api/mcp/oauth`, `app/api/security` | **Cerrada con evidencia (27-nov, turno 3)**: `SEG-02` + 6 defectos más de la misma clase en la puerta de admin/MCP (`W1-02…W1-07`), 16 tests de regresión; `W1-01` resuelta; 43 rutas sin guard por grep clasificadas (53 contando las 10 de `forms/*`, cuyo guard vive en `authorizeForms`); 0 `any`/`@ts-ignore`/`console.log` en el ámbito. `DB-01` aplicada y verificada en producción el 27-nov (suite 2879/2879, escáner tier1 0); sin abiertos en W1 |
| W2  | Base de datos                | migraciones, RLS, grants, drift, índices, PERF-01                                                                                                                             | **Auditada (27-nov)**: 0 tablas sin RLS; 4 hallazgos abiertos con ID (`W2-01`, `W2-03`, `W2-04`, `W2-06`) y 3 comprobaciones sin defecto (`W2-02`, `W2-05`, `W2-07`); DDL/grants bloqueados por Alex                                                                                                                                                                                                                                                        |
| W3  | Dinero                       | ventas, cobros, comisiones, finanzas, P&L, unit-economics, afiliados, contratos                                                                                               | **Implementada (27-nov)**: 10 hallazgos corregidos con test (`COM-01/02/03`, `MON-01…06`, `CON-01`); 18 regresiones en `tests/dinero-fail-closed-w3.test.mjs`; solo `REF-01` sigue bloqueado por decisión A/B/C                                                                                                                                                                                                                                             |
| W4  | CRM, agenda y conversaciones | crm, conversaciones, tasks, llamadas, cold-calling, students, contacts                                                                                                        | **Implementada (27-nov)**: `AGD-01` + 9 hallazgos corregidos (`CRM-01/02/03`, `TASK-01`, `STU-01`, `CONV-01…04`); 13 regresiones en `tests/crm-w4-fail-closed.test.mjs`                                                                                                                                                                                                                                                                                     |
| W5  | Marketing y captación        | marketing, funnels, forms, instagram, social, carruseles, launch, vsl, testimonios                                                                                            | **Implementada (27-nov)**: 8 hallazgos corregidos (`FRM-01…04`, `MKT-01`, `TST-01`, `LCH-01`, `AFI-01`); 9 regresiones en `tests/marketing-w5-fail-closed.test.mjs`; Instagram/carruseles quedan fuera por la otra hebra                                                                                                                                                                                                                                    |
| W6  | Analítica                    | metrics, analytics, insights, kpi, cohorts, drops, data-health                                                                                                                | **Implementada (27-nov)**: 4 hallazgos corregidos (`KPI-01`, `KPI-02`, `MET-01`, `DH-01`); 7 regresiones en `tests/analytics-w6-fail-closed.test.mjs`; `test:metrics` 789/789                                                                                                                                                                                                                                                                               |
| W7  | IA y MCP                     | `lib/ai`, `lib/mcp`, setting-ai, creatuagente, tools                                                                                                                          | Pendiente                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| W8  | Integraciones y webhooks     | ghl, calendly, typeform, fathom, google, hotmart, whop, resend, apify, youtube, meta                                                                                          | Pendiente                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| W9  | UI, accesibilidad y estados  | 128 páginas, `components/**`, `lib/ui`, tokens                                                                                                                                | Pendiente                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| W10 | Operación                    | `vercel.json`, 11 workflows, crons, sync-runs, backups, env, Sentry                                                                                                           | Pendiente                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| W11 | Tests, CI y deuda            | 368 suites, 8 specs E2E, knip, escáneres, docs                                                                                                                                | Pendiente                                                                                                                                                                                                                                                                                                                                                                                                                                                   |

> **Estado real tras la pasada del 27-nov: ver §Ejecución del 27-nov — W2 a W11.** La columna
> «Estado» no se reescribe fila a fila para no falsear la foto del arranque; allí consta qué se
> corrigió, qué quedó bloqueado con ID y qué se descartó por escrito.

### W0 — Preparación y gates

- Publicar este plan y reclamar la unidad en el tablero. Hecho.
- Línea base con fecha (ver más abajo).
- Sentry: el proyecto `scalix-systems` no tiene ni un issue histórico. Comprobar el DSN en Vercel
  (`NEXT_PUBLIC_SENTRY_DSN`) y que no esté vacío en Production; sin eso no hay triaje de errores
  reales. Bloqueado por acceso a las variables del proyecto (Alex).
- CI: desbloquear GitHub → Settings → Billing & plans. Hasta entonces, cada PR se valida solo en
  local con los checks acotados que se describen abajo.

### W1 — Núcleo y plataforma

Corregido en esta pasada:

- `lib/meta/client.ts`: `graphGet`/`graphGetOnce` dejan de devolver `any`; el cuerpo se trata como
  `unknown` y el consumidor declara la forma (`RespuestaGraph`). `classifyMetaError` ya aceptaba
  `unknown`.
- `lib/instagram/client.ts`: `graphGet` devuelve `FilaGraph` (`Record<string, unknown>`) y todos los
  puntos de lectura usan `texto/num/lista/objeto/resultadosDeBreakdown`. Se eliminó el `any` que
  dejaba pasar a `undefined` un campo renombrado por Meta.
- `lib/testimonios.ts`, `lib/testimonios-payload.ts`, `lib/carruseles/store.ts`,
  `components/os/QualificationInsights.tsx` y `lib/e2e/limpieza.ts`: filas y cuerpos externos
  tratados como `unknown`/`Record<string, unknown>` con conversión explícita; fuera el `as any` del
  recuento del borrado de E2E (`.delete({ count: 'exact' })`).
- `STD-02(a)`: los `console.log` de `lib/instagram/sync.ts` y del webhook de GHL pasan a
  `JSON.stringify({ evt, ... })`; `lib/social/apify.ts` ya lo hacía.
- `/api/vsl/live/[slug]`: un fallo de lectura devuelve **503** con `code: 'contador_no_disponible'`
  y sin contadores; el player muestra «No se pudo leer el contador» con **Reintentar** en vez de
  pintar 0 o repetir el último valor. Regresión en `tests/vsl-contador-hueco.test.mjs`.
- `/api/vsl/identify`: el `sessionId` se valida como UUID **y** el `Origin`/`Referer` debe ser el de
  la app o uno de los dominios del pixel de la subcuenta (`tracking_sites.allowed_origins`, mismo
  `originAllowed` de `/api/track/[site]`); sin origen ⇒ 403. El email se acota a 254 caracteres y
  una sesión inexistente responde 404 en vez de `ok`. Regresión en
  `tests/vsl-identify-autorizacion.test.mjs`.

Además, en el barrido fino de auth:

- `SEG-02` · `lib/auth/requireTenant.ts`: un fallo de lectura de `tenants` se respondía **404**
  («Subcuenta no encontrada») y uno de `tenant_members` **403**, culpando a los permisos. Ahora
  los cuatro errores (`tenants`, `is_super_admin`, `users.roles`, `tenant_members`) producen 500
  vía `lib/auth/lectura-acceso.ts`; «sin fila» sigue siendo 404/403.
- `SEG-02` · `lib/auth/requirePantalla.ts`: si los `page_overrides` no se podían leer se caía al
  rol por defecto, que puede ser **más ancho** que lo configurado por un admin. Ahora 500.
- `SEG-02` · `login`, callback de email y recover: un fallo de red al comprobar la subcuenta
  cerraba la sesión y decía «no tienes acceso»; el callback redirige `access_check_failed`, el
  login lo muestra y `recover` responde 500 en vez de 404. `set-password` deja de devolver el
  mensaje de la excepción (ruta pública).
- Regresión: `tests/auth-lecturas-fallidas.test.mjs` (9 tests; helper puro + cableado), en el
  script canónico.

### Descartes de W1 (revisado, sin defecto medido)

- `select('*', roles(...))` sobre `users` en `app/[tenant]/layout.tsx`: es backlog con decisión
  explícita de Alex («más adelante»). No se toca aquí.
- Cliente Supabase de servidor sin deadline propio (`lib/supabase/server.ts`): `maxDuration` es el
  techo del request y no hay defecto medido; añadir un timeout sería una capa nueva sin evidencia.
- `middleware.ts` deja pasar rutas con punto (assets estáticos): intencional; cada handler vuelve
  a comprobar sesión/subcuenta.
- `app/[tenant]/perfil`: reautentica (`signInWithPassword`) antes de `updateUser`; sin defecto.
- `lib/auth/logout.ts`: `scope:'local'` + tope de 2,5 s y recarga dura; intencional.
- `lib/auth/ver-como.ts`: AES-256-GCM, ticket con tenant + caducidad + nonce; sin defecto.

### Clasificación de las rutas sin guard reconocible por grep (W1)

Ninguna quedó sin mecanismo propio; las de VSL son públicas por diseño y viven en `PUBLIC_PATHS`.

| Ruta                                                          | Mecanismo                                               |
| ------------------------------------------------------------- | ------------------------------------------------------- |
| `public-contracts/sign[(-student)]/[token]`                   | token de firma único + rate limit por IP                |
| `security/csp-report`                                         | rate limit + límite de tamaño + saneado                 |
| `forms/public/[slug]/{,session,submit}`                       | slug resuelve tenant; rate limit por IP                 |
| `auth/callback`                                               | PKCE (`exchangeCodeForSession`) u OTP (`verifyOtp`)     |
| `auth/set-password`                                           | `token_hash` de invitación/recuperación                 |
| `auth/recover`                                                | rate limit + token de un solo uso                       |
| `admin/ver-como/salir`                                        | ticket/refresh token del super admin                    |
| `webhooks/{whop,typeform,hotmart,fathom,stripe,apify,resend}` | firma/secreto fail-closed (timing-safe)                 |
| `mcp/oauth/token`                                             | PKCE + `client_secret_basic` con rotación               |
| `social/instagram-thumbnail`                                  | shortcode validado + allowlist de CDN + rate limit      |
| `vsl/{session,track}`                                         | públicas por diseño + rate limit                        |
| `vsl/identify`                                                | UUID + rate limit + allowlist de `Origin` por subcuenta |
| `vsl/live/[slug]`                                             | pública, solo lectura, `no-store`; fallo = 503          |

### Cierre de W1 con evidencia (27-nov, turno 3)

W1 se cierra sobre el árbol de `2ddc1f4d`, **sin commit nuevo**. El contraste del ámbito completo de
la ola (no solo las rutas ya tocadas) encontró seis huecos más de la clase de `SEG-02` —un fallo de
lectura servido como «no existe», «no tienes permiso» o «no hay nada»— y un redirect a una ruta
inexistente:

- `W1-03` · `app/api/mcp/oauth/authorize` mandaba a `/login`, que **no existe** (el login es
  `/<subcuenta>/login`): el middleware interpretaba `login` como subcuenta y entraba en bucle
  (`/login/login/…`). Ahora va al selector (`/`) en GET y POST.
- `W1-04` · `app/[tenant]/layout.tsx` llamaba «sin perfil de usuario» a cualquier `error` de la
  lectura de `users`. Solo `PGRST116` (sin filas) significa eso; el resto va al estado de fallo con
  **Reintentar**.
- `W1-05` · `admin/reset-password` respondía 403 «no pertenece a esta subcuenta» cuando fallaba la
  lectura de `tenant_members`. Ahora 500.
- `W1-06` · `admin/ver-como/estado` respondía `activo:false` a cualquier fallo y el banner (la
  **única** salida de una sesión ajena) desaparecía. Ahora propaga el error y el cliente conserva el
  banner anterior.
- `W1-02` · `admin/ver-como/{entrar,salir}` escribían `tenant_id: tenantRow?.id ?? null` en una
  columna **NOT NULL**: una impersonación podía quedar sin auditoría. `entrar` es fail-closed
  (sin auditoría no hay sesión, con aviso en el login); `salir` no intenta el insert imposible y
  registra la causa.
- `W1-07` · `admin/regenerate-tracking-codes` (camino `CRON_SECRET`) devolvía 404 ante un fallo de
  lectura de `tenants`. Ahora 500 para que el cron reintente.
- `OPS-03` · El `tsc` en rojo (12 × TS2300/TS2428/TS2717) venía de **43 artefactos duplicados** que
  iCloud dejó en `.next` con sufijo « 2» (`tsconfig` incluye `.next/types/**/*.ts`). Borrados;
  `tsc` vuelve a 0.

Regresión: `tests/auth-lecturas-fallidas.test.mjs` → **16/16** (más el ajuste de
`tests/p0-escrituras-sin-comprobar-error.test.mjs`, que ahora exige el invariante más fuerte: ningún
`tenant_id` a `null`). La tabla de los 15 puntos con su evidencia (`fichero:línea` o test) y las
filas `W1-02…W1-07`/`OPS-03` están en `docs/AUDIT_LEDGER.md` §Cierre de W1; los descartes con motivo
y lo que queda pendiente de la otra hebra, en `docs/DECISIONES-PENDIENTES-ALEX.md` §W1.

Gates de este turno (árbol actual, sin commit): suite canónica **2878/2879** (único rojo `DB-01`),
`tsc` **0**, `lint` 0/0, `format:check` 0, `build` **EXIT=0**, `test:metrics` 789/789, escrituras
ciegas **0** (1070 ficheros, 581 vigiladas), queries de tenant **0 candidatos** (710 revisadas) y
columnas fantasma tier1 = **solo `DB-01`**.

### Ejecución del 27-nov — W2 a W11

La columna «Estado» de la tabla es la foto del arranque; lo de abajo es lo que se hizo después y
cómo queda. **Ninguna ola se declara cerrada al 100 %**: lo que sigue es el barrido del protocolo
(escáneres + lectura dirigida de las rutas de mayor riesgo) con los defectos reales corregidos y
los bloqueos con ID. No se aplicó ninguna migración ni se escribió en producción.

**W2 · Base de datos (auditoría en vivo cerrada; DDL bloqueado).** Medido contra el proyecto
`growth-ops-app` (solo lectura): **0 tablas de `public` sin RLS** y **0 tablas sin RLS con grants a
`anon`/`authenticated`** (`W2-02`, sin hallazgo); **423 policies**, 0 con `auth.uid()` sin
`(select …)` (sin penalización de initplan).

- **RLS sin policies** (`W2-05`, sin hallazgo): `platform_settings`, `pgss_snapshots` y
  `pgss_snapshot_statements` son globales/sin `tenant_id` y solo las usa el service role; deny-all
  intencional. `platform_settings` no tiene grants para `anon`/`authenticated`.
- **Grants** (`W2-04`): `anon` tiene `INSERT`/`UPDATE`/`DELETE`/`TRUNCATE` en **114 tablas** y
  `authenticated` tiene `TRUNCATE` en **122**. Sin exposición demostrada (RLS activo, 0 policies
  `USING (true)` para `anon` salvo `roles` SELECT, PostgREST no expone `TRUNCATE`), pero es
  privilegio excesivo: REVOKE por lotes, decisión 6 de Alex.
- **Drift** (`W2-01`): **149 ficheros / 147 versiones únicas** frente a **124 filas**; **62 versiones
  sin fila** y **39 filas sin fichero**. **Colisión de versión** (`W2-03`): `20260919230000` ×2
  (`knowledge_embeddings`, `social_research`) y `20260921100000` ×2 (`contacts_lifecycle`,
  `f6_fathom_match_review_contact_id`); la de Fathom nunca corrió (`DB-02`).
- **Índices** (`W2-07`, sin hallazgo): 30 FKs de una columna sin índice, 0 multicomponente y 0
  duplicados; la mayor es `mcp_oauth_tokens` (236 filas) y el resto ≤40, así que no se crea DDL.
  `appointments` (PERF-01) tiene 906 filas y 18 índices.
- **Auth** (`W2-06`): «Leaked password protection» desactivada en Supabase Auth; se activa en el
  panel, no en código.

Descartados sin defecto: `public_tenant_branding` (branding público, solo nombre/accent/logo),
`integration_settings` sin PK (su identidad es `UNIQUE (tenant_id,key)`), extensiones en `public` y
87 índices sin uso. El escáner de columnas fantasma deja **1 tier1** (`DB-01`) y **13 tier2**: 8 son
falsos positivos del escáner (`tenantUsersQuery` sobre `users` y `.or(…, { referencedTable: 'contacts' })`),
1 es `DB-02` y 4 son fixtures de test; ninguno es un defecto nuevo. `DB-01` quedó **aplicada y verificada en producción el 27-nov** (ver `AUDIT_LEDGER`), así que la
auditoría de columnas fantasma ya no tiene ningún tier1. En esta pasada W2 no hubo DDL ni escrituras.

**W3 · Dinero.** Diez defectos reales, todos con test de regresión:

- `COM-01` · `lib/commissions/generate.ts`: la reconciliación borraba comisiones no liquidadas si
  fallaba la lectura de `collections` y duplicaba comisiones ya pagadas si fallaba la de
  `commissions`; `saleNeedsCommissionReview` se saltaba la revisión manual de un plan personalizado.
  Ahora las tres lecturas (y la de tramos) lanzan antes de tocar la tabla.
  `tests/comisiones-reconciliacion-fallos.test.mjs`.
- `MON-01` · `refunds/create`: los cobros y las devoluciones previas se leen con su `{ error }`
  (antes: 409 «ya devuelta» o doble clawback sobre un hueco), y las comisiones/cobros se leen
  **antes** de insertar el refund, para no dejar una devolución sin espejo negativo.
- `MON-02` · `sales/update`: cambiar el importe de una reserva ya no deja el cobro con el importe
  viejo respondiendo `ok`; la lectura del cobro filtra por `tenant_id`.
  Ambos en `tests/dinero-lecturas-fallidas.test.mjs`.
- `MON-03` · `payments/mark`: cuota ilegible ya no es 404; el cobro existente se comprueba antes de
  insertar; la venta se lee una sola vez antes de escribir y con `tenant_id`; el reintento «already»
  reconcilia comisiones; los updates de cuota filtran por tenant.
- `MON-04` · `collections/[id]`, `approve-review` y `collections/record`: PATCH/DELETE consumen sus
  lecturas; DELETE guarda las comisiones y las restaura si el cobro no se borra; solo se aprueba un
  cobro `collected`; venta ilegible no es 404.
- `MON-05` · `commissions/invoices`: una factura pagada no se sustituye si falla la lectura previa;
  perfil ilegible no es 404.
- `MON-06` · `sales/[id]/follow-ups` y el `tenants` del cron de `reconcile-all`: lectura fallida = 500.
- `COM-02` · `lib/commissions/generate.ts`: la reconciliación calcula todo **antes** de borrar y
  restaura las filas completas si el INSERT falla; solo un cobro `collected` genera; las exenciones
  ilegibles lanzan.
- `COM-03` · `lib/commissions/attribution.ts`: agenda, atribución, colaborador y afiliados se leen
  con `{ error }`; un fallo no se convierte en venta sin comisión.
- `CON-01` · contratos: `contracts/student` y `team-contract` no crean un segundo contrato firmable
  ni firman condiciones por defecto si falla una lectura; `getCompanyProfile` no estampa «Tu Empresa».
  Las 18 regresiones están en `tests/dinero-fail-closed-w3.test.mjs`. `REF-01` (idempotencia y tope de
  parciales) sigue bloqueado por la decisión A/B/C de Alex: esta pasada cierra los huecos, no el rediseño.

**W4 · CRM, agenda y conversaciones.** Diez defectos reales, todos con regresión:

- `AGD-01` · siete rutas de agenda convertían un fallo de lectura en **404** «Agenda no encontrada»
  y `appointments/delete` leía `sales` sin consumir el error — un fallo se leía como «no hay venta
  enlazada» y borraba justo la agenda que la salvaguarda protege. Corregido (500 y corte antes del
  DELETE) con `tests/agenda-lecturas-fallidas.test.mjs`. La agenda ya usa `Intl`/zona del usuario y
  fechas UTC en los helpers.
- `CRM-01` · `contacts/[id]` PATCH partía de `{}` si fallaba la lectura de campos personalizados y
  **borraba todos los valores** del contacto; el nombre se recalculaba con una mitad `null` y un
  catálogo ilegible rechazaba campos válidos. Las tres lecturas cortan con 500 antes del merge.
- `CRM-02` · lecturas secundarias de CRM: versiones de formulario (respuestas con `qa` vacío),
  `sort_order` de campos (orden inventado) y contacto de actividades (404 en vez de 500); dirección
  y duración se guardaban sin validar. Ahora 500/400 y `direction`/`duration_min` validados.
- `TASK-01` · `tasks` insertaba y **después** leía responsables/empresa para el email: un fallo
  posterior devolvía 500 y el reintento duplicaba tareas. Usuarios y perfil se leen antes del
  INSERT; el email es best-effort (`emailWarning`); zod valida título, etapa, prioridad, fecha y
  responsable; la salida de IA de `from-transcript` se valida antes de proponer (JSON inválido = 502,
  tareas sin título se descartan); el tablero distingue error de vacío con Reintentar.
- `STU-01` · `students/course-access` convertía un fallo de la venta en 404 y marcaba el acceso
  aunque el webhook no estuviera configurado o fallara. Ahora 500 antes de 404, 503 sin webhook,
  502 si falla y `externalApplied` si GHL aplicó pero falló el registro local; la UI revierte la
  marca optimista de acceso/matrícula/contacto si el servidor no aplicó el cambio.
- `CONV-01` · `conversaciones/agente`, `respuestas-rapidas` y la validación de borradores convertían
  un fallo de configuración en default/vacío: la UI decía «apagado»/«sin respuestas» y validaba
  con otro enlace. Las tres lecturas devuelven 500.
- `CONV-02` · `enviarComoPersona` devolvía 404 ante un fallo de lectura y, si no podía releer el
  evento tras fallar el envío, reescribía `data` con `{}` y **borraba el borrador**;
  `descartarBorrador` tragaba el error. Ahora 500 y nunca se pisa `data` sin lectura previa.
- `CONV-03` · `orquestador`: configuración, historial, count diario, idempotencia y cualificación se
  leían sin `{ error }`; un fallo podía saltarse el tope diario, responder sin historial o
  reprocesar un mensaje. Las cinco lecturas cortan con `{ accion: 'error' }`.
- `CONV-04` · `persistir` creaba la conversación sin `contact_id` si fallaba la lectura del contacto;
  `BandejaTab` pintaba hilo/notas vacíos o spinner eterno sin reintento. No se crea sin atribución
  y el hilo tiene banner `role=alert` + Reintentar.
- `CRM-03` · páginas CRM: la ficha se mostraba como «Contacto no encontrado» ante un fallo, el
  refresco de notas vaciaba la lista, campos/colaboradores ilegibles no avisaban y la búsqueda de
  agendas o la carga de alumnos/KPIs se pintaban como vacío/cero. Ahora error + Reintentar o toast,
  sin vaciar lo ya visible.
  Las 13 regresiones W4 están en `tests/crm-w4-fail-closed.test.mjs` (stubs estáticos de
  rutas/páginas); `AGD-01` conserva `tests/agenda-lecturas-fallidas.test.mjs`. No sustituyen a E2E.

**W5 · Marketing y captación.** Ocho defectos reales, todos con regresión:

- `FRM-01` · formulario público: `loadPublishedForm` convertía errores de `tenants`, `forms`,
  `form_versions` o del recuento de respuestas en 404, «no disponible» o un **tope saltado**. Ahora
  cualquier lectura fallida es 500 y el formulario no se sirve ni acepta envíos a ciegas.
- `FRM-02` · administración de formularios: counts por formulario, clon, comprobación de slug,
  versión publicada, respuestas, analítica y publicación descartaban `{ error }`; un count fallido
  se pintaba como 0 y una lectura fallida podía crear un slug duplicado o publicar la versión 1.
  Todo corta con 500 antes de escribir o de inventar un dato.
- `FRM-03` · webhooks de formularios: lecturas de hooks, entregas, contexto y webhook en el barrido
  silenciaban el fallo (entrega perdida sin rastro); el alta y el reintento manual saltaban el
  máximo de 5 o respondían 404. Ahora los errores se propagan al cron/llamador y los topes se
  comprueban antes de insertar.
- `FRM-04` · envío/sesión/feedback: el submit no comprobaba si ya existía la submission (repetía
  contacto/cualificación), la sesión perdía la monotonía de `started_at/completed_at` y el feedback
  de alumnos pintaba lista vacía si fallaba `forms` o `form_versions`. Ahora 500 y sin reprocesar.
- `MKT-01` · `organic`: un fallo de `ig_account_daily` o `ig_media` devolvía `plataformas: []` como
  si la cuenta no tuviera métricas. Ahora 500 con la fuente declarada ilegible.
- `TST-01` · testimonios: el slug único y el `sort_order` se calculaban tras lecturas cuyo error se
  descartaba; un fallo podía duplicar slug o reiniciar el orden. Ahora lanzan antes de insertar.
- `LCH-01` · lanzamientos: checklist, pieza y confirmación del webhook convertían un fallo de
  lectura en «no encontrado»/«sin apuntado» (pérdida silenciosa de la confirmación). Ahora lanzan
  y el webhook reintenta.
- `AFI-01` · asignación de afiliados a campañas: abrir el modal con la lectura de miembros fallida
  dejaba la selección vacía y «Guardar» podía quitar a todos; guardar sin la lista actual podía
  borrar a ciegas. Ahora ambas lecturas cortan con toast y no se abre el modal.

`funnels` y `funnel-eventos` ya consumen `error`/`truncated` y tienen deadline; no se encontró
hallazgo nuevo. El sync de Instagram conserva sus presupuestos por paso (`PRESUPUESTO_IG_MS`,
`finMedias/finFacebook/finOpcionales`) y el cron reparte cuota global (`CRON-01`); sus 8 ficheros y
los untracked de carruseles son de otra hebra y no se tocaron. `STD-02(b)` (fallback de marca
`#8b8b93`) sigue siendo decisión de diseño de Alex. Las 9 regresiones están en
`tests/marketing-w5-fail-closed.test.mjs`; son estáticas/unitarias, no sustituyen a E2E.

**W6 · Analítica.** Las pantallas revisadas (`analitica/ranking`, `analitica/embudo`,
`analitica/actividad`) consumen `error` y `truncated` antes de pintar y distinguen «fuente
ilegible» de cero; `npm run test:metrics` → **789/789**. Tres defectos reales corregidos:

- `KPI-01` · KPI automático: `kpi/auto` devolvía `0` agendas/ventas/cash si fallaba cualquiera de
  sus cuatro lecturas, y el panel del closer guardaba ese informe encima del real. Ahora la ruta
  devuelve 500 y el panel no upserta con `auto` vacío; las lecturas de plantillas/informe/recientes
  también cortan con error y **Reintentar**, y un `PGRST116` sin informe se sigue tratando como vacío.
- `KPI-02` · plantillas KPI: un error al leerlas dejaba el esqueleto cargando para siempre, sin
  mensaje ni salida. Ahora apaga la carga, muestra el error y ofrece **Reintentar**.
- `MET-01` · atribución del brief: `totalContactos.count ?? 0` y `conAtribucion.count ?? 0`
  convertían un count fallido en «0 de 0». Ahora viajan como `null`, entran en `fuentesConError` y
  el aviso de cobertura solo se emite con ambos counts legibles.
- `DH-01` · historial de sincronizaciones: `lastRunsByJob` devolvía `{}` ante cualquier error, así
  que Data Health pintaba «nunca ejecutada» en vez de «no se pudo leer». Solo la tabla ausente sigue
  devolviendo `{}`; un error real lanza y la ruta falla cerrada.

Regresión: `tests/analytics-w6-fail-closed.test.mjs` (7 tests, unitarios y estáticos).

**W7 · IA y MCP.** `lib/mcp/sql-executor.ts` mantiene el rol `mcp_reader` + transacción READ ONLY
(verificado en código); `lib/ai/provider.ts` y `lib/ai/groq.ts` ya llevan timeout de 45 s. El único
hueco de deadline estaba en `ai/call` (Drive), corregido en `W10-01`. Sin defectos nuevos.

**W8 · Integraciones y webhooks.** Firma fail-closed y `timingSafeEqual` en Calendly, Fathom,
Stripe, Resend (svix), Whop/Hotmart (Standard Webhooks/HMAC) y Typeform; idempotencia por
`source_event_id` y sobre en `raw_events` antes de proyectar. Apify ya cerraba por defecto. Se
cerraron los deadlines de `organic` (fetch interno), `funnels/queries` y Drive (`W10-01`).

**W9 · UI, accesibilidad y estados.** `W1-01` resuelto: los contadores ilegibles viajan como `null`
y la pantalla dice «s/d» en vez de 0, con texto para lector de pantalla (`aria-label` + `sr-only`),
error con `role="alert"` y botón **Reintentar** con foco visible (`focus-visible` con el acento
#2563EB). Regresión: `tests/subcuentas-estado-desconocido.test.mjs`. **La verificación visual y de
contraste en navegador sigue pendiente** (`W9-02`, dueño Alex, bloqueo: sesión QA real); el test
cubre la rama y el marcado, no los píxeles.

**W10 · Operación.** `CRON-01`: nueve crons multi-subcuenta no tenían presupuesto global; ahora
usan `crearPresupuestoCron(45_000, …)` + `cuotaAgotada` y declaran `omitida` (calendly-ghl ya tenía
su `stopAt` propio; social-radar ya limita jobs por pasada). `tests/cron-presupuesto-global.test.mjs`.
Siguen bloqueados `OPS-01` (facturación de GitHub: 11 workflows y los crons caídos) y `OBS-01`
(DSN de Sentry sin verificar).

**W11 · Tests, CI y deuda.** Escáneres: 579 escrituras vigiladas / **0 ciegas**; 710 queries
service-role / **0 candidatos**; columnas fantasma **tier1 1** (`DB-01`) y **tier2 11** revisadas a
mano: **una real** (`DB-02`, `fathom_match_review.contact_id`, migración registrada bajo otro
nombre), diez falsos positivos del heurístico (`users`/`contacts` embebidos) o fixtures. `format:check`
0, `lint` 0/0, `tsc` 0 errores, `npm test` **2826 tests, 2825 verdes** (único rojo `DB-01`). `knip` **sí se
ejecutó** (27-nov, solo informa): 10 ficheros, 31 exports, 8 tipos y 3 devDependencies sin usar
(`W0-01`). `npm run build` **termina con EXIT=0** (283 rutas; `W0-02`): la nota anterior de «no
termina» era del entorno con el árbol desfasado. Los E2E siguen sin ejecutarse (sesión QA real,
decisión 10).

**Descartes explícitos de esta pasada** (sin defecto medido, no se tocan):

- `select('*')` en pantallas existentes (p. ej. `targets` en `analitica/ranking`): deuda de
  proyección ya registrada; cambiarla exige verificar cada consumidor y no hay 400 ni lentitud
  medida en esa consulta.
- `feesForCollections`: si falla la lectura del espejo de Stripe cae al fee del plan y, si hay
  clave, hace pull puntual a la API — es el comportamiento documentado (el fee real vuelve con el
  sync), no un hueco silencioso.
- `lib/funnels/queries.ts` construye el count de VSL contra PostgREST a mano por culpa de TS2589;
  ahora con deadline, pero no se reescribe el patrón.
- Grants por lotes a `anon`/`authenticated`, registro/renombrado de migraciones y protección de
  contraseñas filtradas: decisiones 5, 6 y 13 de Alex (`W2-01`, `W2-03`, `W2-04`, `W2-06`,
  `DECISIONES-PENDIENTES-ALEX.md`).
- `select('*')` (132 medidas) y los 6 `console.log`: auditados uno a uno en `AUDIT_LEDGER.md`
  (`STD-04`, `STD-05`). Los `console.log` son telemetría `evt:` estructurada; las 2 líneas nuevas
  del diff son lecturas existentes movidas/reformateadas, no proyecciones nuevas.

**Cierre del criterio de hecho.** Las **27** rutas de `app/api` sin marcador de guard (la línea base
contó 24; las 12 de `forms/*` usan `authorizeForms`) están clasificadas una a una con su mecanismo y
su línea en `AUDIT_LEDGER.md` §«Clasificación de las rutas sin guard». `VSL-01` (contador 503 + UI) y
`MCP-01` (rate limit del registro OAuth) corregidos con test; `STD-03` (`any` restante) eliminado;
`VSL-02` (allowlist de `Origin` en `identify`) implementado con el `originAllowed` existente y
`tracking_sites.allowed_origins`, con test de rechazo sin origen y de flujo legítimo intacto.

## Verificación

- General: `npm run quality` (format:check + lint + typecheck + test + test:metrics).
- Ejecución del 27-nov (W2–W11) medida al cierre: `npm test` → **2844 tests, 2843 pass, 1 fail**
  (`DB-01`), EXIT=1; `tsc --noEmit --incremental false` → **0 errores**; `lint` 0/0; `format:check` 0;
  `test:metrics` 789/789; escrituras ciegas 0; queries de tenant 0 candidatos; `build` EXIT=0.
- Los «cuelgues» de `tsc`/`npm test` eran dos cosas distintas y ninguna del código: (a) ejecuciones
  cortadas por el tope de la herramienta (30–120 s), y (b) un `require` circular infinito en
  `@sentry/node` por un árbol instalado desfasado del lockfile (Sentry 11.10.0 vs 11.14.0). Con el
  árbol exacto del lock (`npm ci`) ambos gates **terminan**: ver línea base.
- Escáneres obligatorios en cada ola: `scripts/auditar-escrituras-ciegas.mjs`,
  `scripts/auditar-columnas-fantasma.mjs` (necesita PostgREST real) y
  `scripts/auditoria-tenant-queries.mjs`.
- Nunca: `supabase db push`, escrituras en producción sin OK, `git add -A`, datos o secretos en
  commits.

## Línea base medida (27-nov-2026)

- `npm run format:check` → 0 (sin cambios de formato, antes y después de los arreglos).
- `npm run lint` → 0 errores, 0 warnings.
- `./node_modules/.bin/tsc --noEmit --incremental false` (repo completo) → **0 errores**, EXIT=0.
- `npm test` (script canónico completo) → **2800 tests, 2799 en verde, 1 fallo**, EXIT=1. El único
  fallo es `DB-01` (auditoría contra el esquema vivo: `training_lessons.panel_hrefs`, migración de
  formación sin aplicar; fuera de W1). `tests/accesibilidad-revision-oct26.test.mjs` ya **no** se
  cuelga: pasa con el resto. `tests/sentry-build-config.test.mjs` pasa en 254 ms.
- `npm run test:metrics` → **789/789, 0 fallos** (191 s).
- `scripts/auditar-escrituras-ciegas.mjs` → 1069 ficheros, 579 escrituras ok, **0 ciegas**.
- `scripts/auditoria-tenant-queries.mjs` → 710 queries service-role, **0 candidatos**.
- `npm run build` → **EXIT=0** (27-nov; la nota anterior de «no termina» era del entorno con el
  árbol desfasado). `knip` → 10 ficheros, 31 exports, 8 tipos y 3 devDependencies sin usar (solo informa).
- `scripts/auditar-columnas-fantasma.mjs` → **tier1 1** (`DB-01`) y **tier2 13** revisadas a mano:
  una real (`DB-02`, `fathom_match_review.contact_id`) y doce falsos positivos del heurístico o fixtures.
- Tras W2–W6 (27-nov): `npm test` → **2873 tests, 2872 pass, 1 fail** (solo `DB-01`);
  `tsc` 0 errores; `format:check` 0; `lint` 0/0; `test:metrics` 789/789; escrituras ciegas
  1069 ficheros/581 ok/0 ciegas; queries de tenant 0 candidatos; `build` EXIT=0. Nuevas suites:
  `comisiones-reconciliacion-fallos`, `dinero-lecturas-fallidas`, `agenda-lecturas-fallidas`,
  `tenant-readiness-hueco`, `cron-presupuesto-global`, `subcuentas-estado-desconocido`,
  `mcp-registro-limite`, `dinero-fail-closed-w3` (W3: 18), `crm-w4-fail-closed` (W4: 13) y
  `marketing-w5-fail-closed` (W5: 9), `analytics-w6-fail-closed` (W6: 7).

## Decisiones que necesitan a Alex

1. GitHub Billing (desbloquea CI y los 11 crons).
2. Grants por lotes a `anon`/`authenticated` y registro de las ~28 migraciones sin fila.
3. REF-01: tope de clawback (A/B/C).
4. DEP-01: migrar el SDK de Anthropic 1.x.
5. DSN de Sentry y sesión QA para los specs E2E.
6. PR de formacion (`b647ebf8`) y propiedad de los untracked de carruseles.
7. Buckets públicos `carrusel-uploads` / `ig-competitor-reels`.

_Plan v2 creado el 2026-11-27. Sustituye la versión del 5-nov. El estado se actualiza aquí al
cerrar cada ola._
