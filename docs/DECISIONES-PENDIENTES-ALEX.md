# Decisiones pendientes de Alex — 28-sep

Tres decisiones de negocio bloquean los últimos hallazgos de la auditoría FASE A. Todo lo demás ya
está cerrado y fusionado (PRs #236–#277). Para decidir rápido: responde con la letra por cada uno
(A/B/C). Ninguna de las tres está perdiendo dinero hoy de forma conocida; cada una tiene un
escenario concreto que conviene cerrar.

---

## 1) A5 — Devoluciones acumuladas y clawback de comisiones

**Dónde:** `app/api/[tenant]/evergreen/refunds/create` + `lib/commissions/calculator.ts`.

**Estado real (verificado en código hoy):** una devolución valida su importe contra el total
COBRADO (`totalGross`), pero no contra **devoluciones anteriores**: dos parciales "válidos" pueden
devolver más de lo cobrado. No hay idempotency key: un reintento tras un error inserta un segundo
refund. Y `calculateNegativeCommissionsForRefund` crea el espejo negativo de CADA comisión positiva
escalado por el importe devuelto — el límite de cada fila es SU positiva, no el total ya devuelto
del participante.

**Qué puede pasar:** devolución de 100 € + otra de 100 € sobre un pago de 150 € (la segunda debería
ser de 50 € y no lo bloquea nadie). Comisiones negativas que restan más de lo comisionado si se
acumulan parciales. Ventana de 15 días con `override` explícito, así que la superficie es acotada
pero real (admin/director puede pisarla a mano).

**Opciones:**

- **A) Tope duro automático + idempotency key (recomendada).** El total de refunds de la venta no
  puede superar `totalGross − yaDevuelto` (400 si excede); dedupe por idempotency key opcional en
  el body. Las negativas se recalculan contra el pendiente de devolver. ~1 sesión + tests. Sin
  cambio de comportamiento visible para el uso normal.
- **B) Tope duro + confirmación manual del clawback.** Igual que A, pero las comisiones negativas
  no se insertan solas: quedan como "propuestas" que el director aprueba en Pantalla › Comisiones.
  Más seguro para el rep, más fricción operativa (un paso manual por devolución).
- **C) Dejarlo como está y documentar el riesgo.** Solo procede si crees que el equipo nunca hará
  parciales acumulados. Riesgo residual: error humano sin red de seguridad.

**Recomendación: A.** Es el estándar del sector (tope al total cobrado), no añade fricción y el
motor de tramos ya se re-ejecuta tras la devolución, así que el cash bajo calza solo.

---

## 2) Dos firmas concurrentes con el mismo token (contratos)

**Dónde:** `app/api/public-contracts/sign-student/[token]` (y la variante `sign/[token]`).

**Estado real (verificado hoy):** el flujo lee el contrato, genera PDF + hash, sube el PDF con
`upsert: true` y hace el UPDATE final **sin condicionar por el estado leído** (sin compare-and-
swap). Dos pestañas / doble clic pueden firmar dos veces: el segundo UPDATE pisa PDF, hash, IP y
fecha del primero; el Storage sobrescribe el objeto. En firma de alumno, además, el webhook de
onboarding a GHL se dispara **antes** del UPDATE — dos firmas concurrentes pueden dar de alta dos
veces al alumno en GHL.

**Qué puede pasar:** valor jurídico del documento firmado (¿cuál es el verdadero?) y duplicados de
onboarding en GHL. Probabilidad baja (mismo token, casi al mismo segundo) pero el coste es alto y
el arreglo es mecánico.

**Opciones:**

- **A) CAS + idempotencia completa (recomendada).** El UPDATE final lleva `.neq('status',
'firmado')` (o `.eq('status', 'pendiente')`): si 0 filas actualizadas, el que llega tarde responde
  "ya firmado" con el PDF existente. El webhook de onboarding se mueve DESPUÉS del UPDATE ganador
  y solo lo dispara el ganador. Storage `upsert: false`. ~1 sesión + tests de carrera con mock.
- **B) Solo mover el webhook tras el UPDATE (mínimo).** Elimina el doble alta en GHL, pero mantiene
  la posible sobreescritura de PDF/hash. Media sesión.
- **C) Bloqueo pesimista por token.** Fila de lock en DB o `FOR UPDATE` vía RPC. Es lo más
  robusto, pero añade una migración/RPC para un caso de probabilidad mínima: sobredimensionado hoy.

**Recomendación: A.** El CAS es el mismo patrón que ya usamos en el claim de YouTube (#270), sin
migraciones; la ventana de carrera desaparece y el webhook queda en el sitio correcto del flujo.

---

## 3) Onboarding de alumno sin outbox (fallo de GHL tras firmar)

**Dónde:** mismo `sign-student/[token]` + `fireOnboardingWebhook`.

**Estado real (verificado hoy):** si el webhook a GHL falla, el contrato queda firmado con
`accesos_enviados_at: null` y `onboarding_webhook_ok: false` — **honesto y visible**, pero sin
ningún reintento automático: el alumno no recibe accesos hasta que alguien se da cuenta. Y el 409
del propio endpoint impide volver a firmar para reintentar. Caso inverso: si GHL acepta pero el
UPDATE posterior falla, el evento queda repetible sin dedupe visible.

**Qué puede pasar:** alumno firmó y pagó pero no recibe accesos (experiencia pésima, churn temprano)
descubierto tarde; o doble alta en GHL. La UI ya muestra el estado, así que hoy es un riesgo de
proceso humano, no de dato.

**Opciones:**

- **A) Outbox con reintento (recomendada).** El evento de onboarding se persiste ANTES de
  dispararse (tabla `outbox_events` o reutilizar `raw_events` del event-core de F1 si Claude Code
  prefiere), estado `pendiente → enviado`; un cron pequeño reintenta los pendientes con backoff.
  Dedupe por `contractId`. Requiere coordinación con el carril F1 (es su dominio de eventos) y una
  migración si va a tabla nueva.
- **B) Botón manual de reintento en la ficha del alumno.** ContractSection ya muestra "Enviado" en
  rojo cuando falló; añadir "Reintentar envío" que re-dispare el webhook. Media sesión, sin
  migración ni cron. La carga mental sigue siendo humana, pero el error deja de ser irreversible.
- **C) Automático en cada arranque de sesión del panel.** Chequeo perezoso al abrir students que
  re-dispara los fallidos de <24h. Sin cron, pero depende de que alguien entre al panel.

**Recomendación: A si el carril F1 está activo esta semana; B como puente si no.** El outbox es el
patrón correcto y ya tiene precedente en el repo (claim atómico de #270), pero no quiero pisar el
diseño de `raw_events` que está en curso — por eso esta decisión es también de coordinación.

---

## Resumen para decidir en 30 segundos

| #   | Decisión                                      | Recomendación                             | Coste estimado        |
| --- | --------------------------------------------- | ----------------------------------------- | --------------------- |
| A5  | Tope a devoluciones acumuladas + idempotencia | **A** (automático)                        | ~1 sesión             |
| 2   | Firma concurrente (CAS + webhook tras UPDATE) | **A** (completo)                          | ~1 sesión             |
| 3   | Reintento de onboarding de alumno             | **A** (outbox, coord. F1) o **B** (botón) | media sesión–1 sesión |

Responde con "A5: X · Firma: X · Onboarding: X" y las ejecuto en ese orden.

---

# Actualización 27-nov — decisiones de la code review W2–W11

Las tres de arriba siguen abiertas (la de devoluciones es `REF-01`; la pasada del 27-nov solo cerró
los huecos de lectura, no el rediseño de idempotencia). Estas son las nuevas, todas de **escritura
en producción, configuración del panel o acceso externo**, por eso no se ejecutaron:

| #   | Decisión                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Por qué no la tomé solo                                                                                                                | Coste        |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| 4   | **Aplicar `20260921110000_f6_fathom_match_review_contact_id.sql`** (`DB-02`: la versión está ocupada por `contacts_lifecycle`, la de Fathom nunca corrió) y regenerar tipos. (`DB-01` —`20261121100000_formacion_pantallas.sql`— quedó **aplicada y verificada en producción el 27-nov**.)                                                                                                                                                                                                                                                         | Es DDL en la BD viva; las migraciones ya están escritas y probadas contra el esquema, pero aplicarlas cambia producción                | ~20 min      |
| 5   | **Registrar el drift de migraciones** (`W2-01`/`W2-03`) — **resuelto el 29-nov**: 151 ficheros (151 versiones) con 164 filas registradas, sin deriva; histórico del 27-nov: 149 ficheros (147 versiones) vs **124 filas**, **62 versiones sin fila** y **39 filas sin fichero**; **ya no** hay versiones duplicadas en disco: las dos colisiones del 27-nov se renombraron el 28-nov (`20260919231000` y `20260921110000`, 149/149 únicas); cold calling quedó como `20261110151123` y `20260921100000` figura como `contacts_lifecycle` (`DB-02`) | Registrar versiones a mano sin tu OK deja el historial tocado; `supabase db push` está prohibido en este repo                          | ~30 min      |
| 6   | **Grants por lotes a `anon`/`authenticated`** (`W2-04`) — **resuelto el 29-nov** con `20261129134000_revoke_anon_write_grants.sql`: `anon` se queda solo con `SELECT` (114 tablas) y `authenticated` sin `TRUNCATE` (0 de 122), dry-run `BEGIN…ROLLBACK` y advisors 6/3/1/18/1 antes y después; histórico: `anon` con `INSERT/UPDATE/DELETE/TRUNCATE` en 114 tablas y `authenticated` con `TRUNCATE` en 122                                                                                                                                        | Era la decisión 6; la revocación de escritura resultó segura al medir 0 políticas con rol `anon` y 0 `TO public` con predicado trivial | 0            |
| 7   | **Buckets públicos** `carrusel-uploads` (16 archivos) e `ig-competitor-reels` (3) → privados + URLs firmadas                                                                                                                                                                                                                                                                                                                                                                                                                                       | Privatizarlos exige cambiar `getPublicUrl` y verificar publicación en Instagram y transcripción                                        | media sesión |
| 8   | **DSN de Sentry** (`NEXT_PUBLIC_SENTRY_DSN` en Production) y provocar un error controlado (`OBS-01`)                                                                                                                                                                                                                                                                                                                                                                                                                                               | No tengo acceso a las variables del proyecto en Vercel                                                                                 | ~15 min      |
| 9   | **GitHub Billing** (desbloquea CI y los 11 crons; `OPS-01`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Solo el dueño de la cuenta puede levantarlo                                                                                            | minutos      |
| 10  | **Sesión QA real** para los 8 specs E2E y para ver `/formacion` y los paneles con datos reales                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Requiere credenciales de una cuenta QA; el entorno de agentes no llega al preview                                                      | 1 sesión     |
| 11  | **`STD-02(b)`**: el fallback de marca `#8b8b93` ¿pasa a token de Tailwind o se queda como default de UI?                                                                                                                                                                                                                                                                                                                                                                                                                                           | Es una decisión de diseño, no un defecto medido                                                                                        | minutos      |
| 12  | **`VSL-02`**: allowlist de `Origin` en `/api/vsl/identify` (pública) — **resuelta 27-nov**, no requiere decisión                                                                                                                                                                                                                                                                                                                                                                                                                                   | Se implementó con el `originAllowed` existente + `tracking_sites.allowed_origins`; el embed same-origin sigue pasando                  | 0            |
| 13  | **`W2-06`**: activar «Leaked password protection» en Supabase Auth (hoy desactivada; el registro puede aceptar contraseñas de HaveIBeenPwned)                                                                                                                                                                                                                                                                                                                                                                                                      | Es configuración del panel de Supabase, no DDL ni código del repo; no hay test posible                                                 | minutos      |

Ninguna de estas bloquea el código de esta pasada: el barrido W2–W11 quedó con los defectos
corregidos y con test, y estas son las únicas acciones que dependen de ti. `DB-01` ya está resuelta (`npm test` **2879/2879**); `DB-02` sigue bloqueada por su propia DDL y no
tiene test propio porque no rompe la suite, solo el sync de Fathom en producción.

### 12) `VSL-02` — allowlist de `Origin` en `/api/vsl/identify`: RESUELTA (27-nov)

La crítica era correcta: identificar escribe email/nombre (PII) sobre una sesión y el UUID no podía
ser la única capacidad. Ahora la ruta exige `Origin` (o, en su defecto, el origen del `Referer`) y lo
valida con el helper que ya existía para el pixel (`originAllowed`) contra `tracking_sites.allowed_origins`
de la subcuenta dueña de la sesión. Se permite siempre el propio origen de la app porque el embed se
sirve desde ahí y su `fetch` es same-origin; las landings externas que ya tienen pixel se autorizan
con sus dominios. Sin `Origin` ni `Referer` ⇒ **403**, y el `UPDATE` se acota además a
`tenant_id`. El flujo legítimo no cambia (mismo `COALESCE` de email/nombre y mismo `sync`).
Regresión: `tests/vsl-identify-autorizacion.test.mjs` (5 tests).

---

## W1 · Núcleo y plataforma — cierre y descartes (27-nov, turno 3)

W1 se cierra sobre el árbol de `2ddc1f4d` con **seis defectos más** de la clase de `SEG-02`
(`W1-02…W1-07` en `AUDIT_LEDGER.md`) y **16 tests** en `tests/auth-lecturas-fallidas.test.mjs`.
Nada de esta ola queda «pendiente» sin salida: o está corregido con test, o descartado aquí.

### Descartado por escrito (revisado, sin defecto medido)

- **`lib/supabase/middleware.ts`: `getUser()` sin `{ error }`.** Un fallo de Auth se trata como «sin
  sesión» y manda al login. Es fail-closed y recuperable (la persona vuelve a entrar); convertir un
  blip de Auth en 500 global dejaría toda la app caída, que es peor. No se toca.
- **`lib/supabase/server.ts` sin deadline propio.** `maxDuration` es el techo del request y no hay
  fallo medido; añadir un timeout al cliente de servidor es una capa nueva sin evidencia (ya estaba
  descartado en la primera pasada de W1).
- **`app/[tenant]/layout.tsx`: `select('*, roles(key, name)')` sobre `users`.** Decisión explícita de
  Alex («más adelante»); es una lectura por usuario y no un listado. No se toca aquí.
- **`app/[tenant]/layout.tsx`: el bloqueo por contrato es fail-open** si falla
  `/contracts/my-status` (se deja pasar). Intencional y comentado: un error transitorio de red no
  puede dejar a un colaborador fuera de su cuenta.
- **`admin/ver-como/salir`: la auditoría no bloquea la restauración de la sesión.** La sesión propia
  ya está puesta cuando se escribe el `audit_logs`; fallar ahí dejaría a la persona con la sesión
  ajena y sin vuelta. El hueco queda registrado con su causa (`W1-02`), no en silencio.
- **`middleware.ts` deja pasar rutas con punto** (assets estáticos): intencional; cada handler vuelve
  a comprobar sesión/subcuenta. **`lib/auth/logout.ts`** (`scope:'local'` + tope de 2,5 s + recarga
  dura): intencional, es lo que impide el botón «pillado».
- **`app/api/mcp/management`: el comentario dice que `requireTenant` valida sesión+tenant y no se
  llama.** La autorización real es `getUser()` + filtrado por `owner_user_id` en `lib/mcp/store.ts`
  (cada usuario ve y revoca solo lo suyo), así que no hay acceso cruzado; lo que sobra es el
  comentario. Fuera del ámbito de W1 (`app/api/mcp/oauth`): **asignado a W7 (IA y MCP)**, que ya está
  abierta en el plan; no se toca aquí para no mezclar olas.
- **`W9-02`** (verificación visual de «s/d»/Reintentar y contraste) sigue necesitando sesión QA real:
  el código y los tests cubren la rama, pero no se ha mirado en navegador. Es de W9, no de W1.

### Lo que queda pendiente de la otra hebra (y por qué)

W1 incluyó correcciones que viven **dentro** de ficheros reclamados por la hebra de Instagram. Están
aplicadas en el árbol compartido pero **no se commitearon** en `2ddc1f4d` (orden explícita de Alex):
`lib/instagram/client.ts` (`any` → `FilaGraph`), `lib/instagram/sync.ts` (`console.log` → `evt:`),
`app/[tenant]/instagram/page.tsx`, `app/api/[tenant]/evergreen/cron/instagram/route.ts`,
`app/api/[tenant]/evergreen/instagram/{competitors,sync,transcribe}/route.ts` y
`tests/instagram-sync-acotada.test.mjs`. Tampoco se tocaron los untracked de esa hebra
(`components/carruseles/*`, `lib/carruseles/{theme,validaciones,zonaSegura}.ts`, `hooks/`,
`verificacion-visual-778/`).

**Motivo:** esa hebra tiene el presupuesto de Instagram a medias y sin commitear; publicar sus
ficheros desde aquí rompería su relevo y mezclaría dos olas en un mismo commit. **No bloquea W1**: en
el ámbito propio de W1 (auth, supabase, security, tenants, dates, timezone, auth/admin API, mcp/oauth,
security API) el `grep` de `any`/`@ts-ignore`/`console.log` da **cero**, y las correcciones de
Instagram quedan en el árbol para que su dueño las publique con su propio mensaje y sus gates.

### Sin commit, push ni PR

El trabajo de este turno son **9 ficheros de código** (`app/api/mcp/oauth/authorize`,
`app/[tenant]/layout.tsx`, `app/[tenant]/login/page.tsx`, `admin/{reset-password,regenerate-tracking-codes}`,
`admin/ver-como/{estado,entrar,salir}` y `components/os/BannerVerComo.tsx`), **2 de tests**
(`tests/auth-lecturas-fallidas.test.mjs` y `tests/p0-escrituras-sin-comprobar-error.test.mjs`) y **4
docs** (`AUDIT_LEDGER`, `CODEREVIEW_PLAN`, `ACTIVE_HANDOFF`, este). `git HEAD` sigue en `2ddc1f4d`.

---

## W3 · Dinero — cierre y descartes (27-nov)

W3 quedó implementada con 10 hallazgos corregidos (`COM-01/02/03`, `MON-01…06`, `CON-01`) y 18
regresiones en `tests/dinero-fail-closed-w3.test.mjs`. No queda ningún hallazgo de W3 «pendiente».

**Descartado por escrito, con motivo:**

- **`REF-01`** (tope e idempotencia de devoluciones parciales) sigue bloqueado por la decisión
  A5/A/B/C de arriba. Esta pasada cerró los huecos de lectura; no rediseña el clawback.
- **Atomicidad multi-tabla sin RPC.** `sales/delete` ya compensaba; `collections/[id]` ahora también
  restaura las comisiones si el cobro no llega a borrarse. No se añade una función RPC transaccional:
  sería DDL nueva y cambiaría el contrato de las rutas; la compensación deja estado consistente o un
  500 explícito con el snapshot en `audit_logs`/el id a revisar, nunca un `ok` sobre dinero perdido.
- **Carrera de `payments/mark` con `23505`.** El ganador inserta y genera; el perdedor responde
  `already`. El reintento posterior pasa por la rama idempotente, que ahora reconcilia. No se añade
  una segunda reconciliación en el perdedor: duplicaría trabajo sin cambiar el resultado.
- **`lib/finance/*` (`pnl`, `cohortes`, `reservationRefundSync`, `stripeFees`, `integrityGuards`).**
  Barrido estático de lecturas sin `{ error }`: 0. `pnl`/`cohortes` calculan en memoria sobre filas
  ya leídas con error consumido; no se encontró defecto nuevo que corregir.
- **`contracts/my-status`** no se toca: no decide dinero; su lectura fallida no borra ni paga nada y
  el bloqueo de acceso es disuasorio (los roles tienen acceso por diseño y pueden firmar fuera).

Los gates de cierre están en `docs/CODEREVIEW_PLAN.md` §Verificación: `npm test` 2844/2843 (solo
`DB-01`), `tsc` 0, `lint` 0/0, `format:check` 0, escrituras ciegas 0 y queries de tenant 0 candidatos.

---

## W4 · CRM, agenda y conversaciones — cierre y descartes (27-nov)

W4 quedó implementada con `AGD-01` y 9 hallazgos más (`CRM-01/02/03`, `TASK-01`, `STU-01`,
`CONV-01…04`), 13 regresiones en `tests/crm-w4-fail-closed.test.mjs`. No queda ningún hallazgo de
W4 «pendiente». Los gates están en `docs/CODEREVIEW_PLAN.md` §Verificación: 2857 tests/2856 verdes
(solo `DB-01`), `tsc` 0, `lint` 0/0, `format:check` 0, escrituras ciegas 0, tenant 0 candidatos y
`build` EXIT=0.

**Descartado por escrito, con motivo:**

- **`lib/conversaciones/asignar.ts` / `eco.ts` / `memoria-bd.ts`.** Sus lecturas secundarias son
  best-effort por diseño: si falla el reparto no se asigna (no se escribe una atribución
  inventada); si falla el eco, el mensaje saliente se trata como humano y **pausa** la IA (fail-safe,
  no fail-open); la memoria es contexto no crítico y su pérdida no cambia dinero, permisos ni
  estado. No se convierten en 500 porque tumbarían la bandeja entera por una optimización.
- **`lib/cold-calling/panel.ts` (nombres de responsables).** Un fallo de lectura solo deja el nombre
  vacío en el panel; no decide ni escribe. No se añade una consulta nueva ni se duplica el helper.
- **`tenantActiveUsers` (`lib/users.ts`).** Si la lista de miembros falla, las propuestas de tareas
  por IA salen sin responsable y el usuario las revisa antes de crear; no se inserta nada sin
  confirmación. Cambiarlo a `throw` obligaría a tocar comisiones (fuera de W4) y convertiría una
  lista best-effort en un fallo de toda la pantalla.
- **Atomicidad multitabla de acceso al curso.** `students/course-access` ya declara
  `externalApplied: true` si GHL aplicó y falló el registro local; no se añade una RPC transaccional
  (DDL nueva y cambio de contrato) en este pase.
- **E2E y revisión visual.** No se ejecutaron los specs E2E ni una revisión de contraste en
  navegador (sesión QA pendiente). Los 13 tests son estáticos/unitarios y no sustituyen esa prueba.

---

## W5 · Marketing y captación — cierre y descartes (27-nov)

W5 quedó implementada con 8 hallazgos (`FRM-01…04`, `MKT-01`, `TST-01`, `LCH-01`, `AFI-01`) y 9
regresiones en `tests/marketing-w5-fail-closed.test.mjs`. No queda ningún hallazgo de W5 «pendiente».
Gates: 2857+9 = **2866 tests, 2865 verdes** (solo `DB-01`), `tsc` 0, `lint` 0/0, `format:check` 0,
escrituras ciegas 0, tenant 0 candidatos y `build` EXIT=0.

**Descartado por escrito, con motivo:**

- **Instagram y carruseles.** Sus ficheros están reclamados por otra hebra y el usuario pidió
  expresamente no tocarlos. Se revisó el contrato desde fuera (presupuestos por paso, cuota global
  `CRON-01`) y no se modificó ni un byte; cualquier hallazgo interno se releva en esa rama.
- **`resolverContacto` de lanzamientos.** _(Rectificado el 28-nov: era un defecto real, no un
  descarte — ver `LCH-02`. Un fallo de lectura respondía 200 «no se identificó» y GHL no reintentaba;
  ahora devuelve el centinela `'error'` y el webhook responde 500 para que reintente.)_ Un fallo de
  lectura devolvía «no identificado» y la
  entrega queda en el sobre para enlace manual; no se escribe una atribución inventada. Se corrigió
  `recordConfirmation` (que sí convertía el fallo en «sin apuntado»); el matching sigue siendo
  deliberadamente conservador (regla «ante la duda, encola»).
- **`lib/funnels/queries.ts`** sigue construyendo el count de VSL a mano por TS2589; ya tiene
  deadline y `error` consumido. Reescribir el patrón no aporta un defecto medido.
- **Efectos best-effort posteriores al submit** (atribución/cualificación): la respuesta ya está
  guardada y el fallo se registra; no se convierten en 500 que inciten a reenviar el formulario.
- **E2E y revisión visual:** pendientes de la sesión QA; los 8 tests son estáticos/unitarios.

---

## W6 · Analítica — cierre y descartes (27-nov)

W6 quedó implementada con 4 hallazgos (`KPI-01`, `KPI-02`, `MET-01`, `DH-01`) y 7 regresiones en
`tests/analytics-w6-fail-closed.test.mjs`. No queda ningún hallazgo de W6 «pendiente». Gates:
2866+7 = **2873 tests, 2872 verdes** (solo `DB-01`), `tsc` 0, `lint` 0/0, `format:check` 0,
escrituras ciegas 0, tenant 0 candidatos, `test:metrics` 789/789 y `build` EXIT=0.

**Descartado por escrito, con motivo:**

- **`analitica/embudo`: anotaciones del equipo.** `fetch(...).catch(() => {})` deja la gráfica sin
  marcas si falla la API de anotaciones; son metadatos secundarios, no una cifra del embudo ni una
  decisión de dinero. Convertirlo en 500 tumbaría toda la pantalla por una capa decorativa.
- **`select('*')` de `targets` en `analitica/ranking`.** Deuda de proyección preexistente y ya
  registrada; no hay 400 ni lentitud medida y cambiarla exige verificar cada consumidor.
- **`lib/instagram/snapshot.ts` y métricas de conversaciones IG.** El snapshot devuelve `null` si
  no puede leer, pero esos ficheros pertenecen a la hebra de Instagram reclamada.
- **Cap de 10.000 filas en Data Health.** Las lecturas masivas de contactos/agendas/campañas/
  Instagram/eventos usan `.limit(10000)`; no hay medición de que una subcuenta los supere y
  paginar las seis fuentes cambiaría el coste de la pantalla sin un fallo observado. Si aparece
  una subcuenta por encima del cap, se convierte en hallazgo con su propia regresión.

Los E2E y la revisión visual siguen pendientes de la sesión QA; los 7 tests son estáticos/unitarios.

---

## W1 · Superficie admin — descartes con motivo (28-nov-2026)

El barrido manual de `app/api/[tenant]/evergreen/admin` (11 rutas) cerró **`ADM-01`**
(`backfill-stripe-sales`: seis lecturas que decidían sobre un hueco, sin presupuesto global y sin
validar el cuerpo) y **`ADM-02`** (siete rutas que respondían 403 «No autorizado» cuando fallaba la
lectura de `users.roles`), con regresión en `tests/admin-backfill-fail-closed.test.mjs` (5 tests).
Lo siguiente se miró y **no se toca**, con el motivo por delante:

- **`CRON_SECRET` comparado con `===`** en estas rutas (y en las hermanas). Existe
  `lib/webhooks/verifySecret.ts` con comparación timing-safe, pero aquí no hay oráculo medido: el
  canal es HTTPS, el secreto es largo y aleatorio y la comparación no devuelve tiempos al atacante.
  Cambiarlo en 20+ rutas no aporta seguridad medible y sí ruido en el diff.
- **`sql.end()` ausente en el `catch` de las rutas DDL.** El pool se crea con `max: 1` e
  `idle_timeout: 20`: se cierra solo y la función ya devuelve 500. Añadir un `end()` en cada `catch`
  sería ceremonia, no un defecto.
- **`migrate-instagram` y `migrate-meta` niegan a `super_admin`** (no llaman a `requireTenant`, que es
  quien resuelve `isSuperAdmin`, y exigen rol `admin`/`director`). Es una restricción más estrecha,
  no una escalada: niega de más, nunca de menos. Se deja como está; si Alex quiere que el superadmin
  pueda ejecutarlas, es una línea en cada una, no un hallazgo.
- **`migrate-affiliates` y `migrate-resource-links` sin guarda temprana de `POSTGRES_URL`.** A
  diferencia de sus hermanas, `postgres(undefined)` se lanza dentro del `try` y responde 500 con el
  mensaje: falla cerrado. Añadir la guarda solo cambia el texto del error.
- **`setup-instagram-cron` interpola el nombre del job y el secreto en SQL.** El nombre sale del slug
  de la subcuenta (solo lo crea un superadmin vía provisión, no es entrada libre) y el secreto se
  escapa (`'` → `''`) antes de entrar en el bloque `$cmd$`. No hay entrada de usuario final en esa
  cadena; cambiar el patrón a `format(%I)` sería un refactor sin defecto medido.
- **`backfill-stripe-sales` sigue fijando el precio (1497/1997 €) en vez del importe de Stripe.** Es
  intencional y está acotado por slug a `women-digital-closer`: la ruta lo declara en la respuesta
  (`politicaDePrecio`) y rechaza cualquier otra subcuenta. Para el resto existe «Buscar pagos sin
  registrar», que usa el importe real.

### Filas abiertas y quién las desbloquea

Ninguna queda «pendiente» sin dueño: `OPS-01` (Alex → GitHub Billing) y con ella `DEP-01` (migrar el
SDK con CI verde) y la re-verificación de `RUN-01`; `OBS-01` (Alex → DSN en Vercel); `W9-02` (sesión
QA para contraste/foco); `REF-01` (decisión A/B/C de la §1); `TRK-01` (Alex edita la landing de GHL);
`INT-01` (Alex re-pega el token con `ads_read`); `PERF-01` (rediseño cuando la tabla crezca);
`STD-02(b)` (decisión de diseño del token de marca); `W2-01`/`W2-03` (renombrar/registrar versiones de
migración), `W2-06` (leaked password protection) y
`DB-02` (aplicar la migración de Fathom) — todas con OK de Alex porque son DDL/panel, no código.

### Segundo barrido «revisa todo otra vez» (28-nov) — descartes con motivo

- **`lib/email/service.ts`** (`getTenantEmailIdentity`, `resolveTenantTemplate`): un fallo de lectura
  cae a la identidad por defecto y a la plantilla por defecto del producto. No inventa datos ni
  decide dinero, y un fallo transitorio no debe tumbar un envío ya aceptado. Caso límite conocido:
  con la plantilla desactivada (`enabled=false`) y la BD caída se enviaría el texto por defecto.
- **`lib/email/resend.ts`** (`resolveTemplate`): ya está dentro de `try/catch` con `fallback` a la
  plantilla por defecto — best-effort por diseño, igual que el anterior.
- **`lib/app-settings.ts`** (`readKey`): el vacío es el valor por defecto documentado (prompt vacío,
  `DEFAULT_BUSINESS_CONTEXT`); no hay forma de distinguir «no configurado» de «no leído» sin cambiar
  el contrato de la función y su UI.
- **`lib/ghl/conversaciones.ts`** (`leerSnapshotGhl`, `leerCursorGhl`): devuelven `null` dentro de
  `try/catch` = «sin snapshot», y la bandeja cae a la lectura en vivo. Es el comportamiento buscado.
- **`lib/creatuagente.ts`** (`resolveSaleToken`): el `utm_content` es una etiqueta de marketing hacia
  una plataforma externa; lanzar abortaría la creación de la venta por un dato de analítica.
- **`lib/appointments/`, `lib/cold-calling/panel.ts`, `lib/conversaciones/eco.ts`,
  `lib/conversaciones/memoria-bd.ts`, `lib/users.ts`**: ya descartados en las pasadas W4 (listas de
  apoyo de UI/IA; vacío = lista vacía, sin efecto en dinero ni en permisos).
- **`generateUniqueTrackingCode`** (`lib/tracking.ts`): un fallo al comprobar colisiones devuelve un
  código candidato; el índice único de `users.tracking_code` rechaza la colisión con `23505` y la
  pantalla muestra el error. No se toca.
- **Páginas cliente** (`finanzas/cobros/cobros/new`, `ventas/registro/nueva`, `components/os/Header`):
  son listas/selects de apoyo; un fallo deja el selector vacío o la lista sin pintar y la acción
  principal vuelve a leer con su propio manejo de error. Sin cambio.

## Tercer barrido «solucionalo todo» (28-nov-2026) — corregido y descartado

El escáner de lecturas sin `{ error }` encontró 198 candidatos en `app/`, `lib/` y `components/`.
No todos son defectos: se corrigió la clase que **cambia un resultado** y se deja escrito el resto.

### Corregido (con test de regresión en `tests/lecturas-fail-closed-w13.test.mjs`)

| Sitio                                                             | Qué pasaba con la lectura caída                                                            |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `webhooks/{stripe,fathom,ghl-mensajes,onboarding}`                | 404/401 «no encontrada / firma inválida» y el proveedor **no reintenta** → entrega perdida |
| `webhooks/entradaCompras` (Hotmart/Whop) y `lib/typeform/entrada` | idéntico: 401 en vez de 500                                                                |
| `webhooks/onboarding` (contrato y dos ventas)                     | 404 «sin contrato/sin venta» → clic y onboarding perdidos                                  |
| `public-contracts/sign-student` (POST)                            | se firmaba **sin correo**: los accesos no llegaban a nadie                                 |
| `lib/privacidad/erase-person`                                     | informe «completo» con PII viva en las filas que solo se alcanzan por email                |
| `lib/meta/sync` (atribuciones/agendas/ventas y mapa de campañas)  | funnel a cero como dato bueno y campañas duplicadas en cada pasada                         |
| `lib/youtube/backfill`                                            | re-encolaba **todos** los reels ya subidos en cada pasada                                  |
| `lib/launch/generar-pieza`                                        | «Pieza no encontrada» (leído como 404) por un fallo de BD                                  |
| `webhooks/ghl` (fecha de cutoff de colaboradores)                 | atribuía a ciegas y comisionaba contactos anteriores a agosto                              |

### Descartado con motivo (no es defecto)

- **Lecturas best-effort de UI** (`components/**`, `app/**/page.tsx`): si fallan, la pantalla sale
  vacía y el usuario ve el estado vacío, no un resultado falso con consecuencias. Las que decidían
  acceso o dinero ya se corrigieron en W1–W12.
- **`lib/tracking/normalizar`**: el fallo del dedupe intenta el insert y choca con el unique
  `(tenant_id, anonymous_id)`; el evento se cuarentena con `visitor_no_resuelto`, no se duplica.
- **`sobrePrevio`** en compra/Typeform: solo alimenta `duplicado: true|false`; el sobre se UPSERTEA
  igual, así que el reprocesado sana sin duplicar.
- **`lib/integrations/citas-sync` (custom fields)**: un fallo omite el campo en el alta del contacto;
  ya se avisa por log y el valor se recupera en la siguiente sync. No hay pérdida silenciosa de dinero.
- **`lib/testimonios-auth`**: la lectura caída deja rol vacío y **deniega** (fail-closed).

### Falsos positivos comprobados

- **`DB-02`** (`fathom_match_review.contact_id`) — **corregido el 28-nov: NO era un falso positivo.**
  La columna está en el fichero `20260921110000_f6_fathom_match_review_contact_id.sql`, pero la
  migración **nunca se aplicó** (su versión original estaba ocupada por `contacts_lifecycle`). En
  producción el upsert de revisión de Fathom falla con 42703. Se renombró el fichero a una versión
  única; falta que Alex la aplique y la registre (`supabase db push`).
- **`kpi_daily_reports.is_active`**: el `eq('is_active')` del panel se aplica a `users`, no a la tabla
  de informes. **Cerrado.**
- **`W0-01` (`knip`)**: ejecutado (`npm run dead-code`). Devuelve ~40 exports/tipos sin usar (higiene,
  no defectos); limpiarlos es un refactor aparte, no un arreglo. **Cerrado como inventario.**
- **`STD-04` (6 `console.log`)**: son logs estructurados de eventos (`evt: ...`) sin PII; el runtime
  los necesita para observar webhooks y sweeps. **Aceptado, no se toca.**
- **`STD-05` (116 `select('*')`)**: coste de red/columnas, no corrección. Se deja como deuda medida;
  cambiarlo a ciegas en 116 sitios rompe tipos generados. **Pendiente de decisión, sin defecto.**

## Auditoría del lote del tercer barrido (28-nov-2026)

**Distinción en las dos direcciones**: `tests/fail-closed-distincion-w13.test.mjs` (11) prueba que
una fila ausente conserva su 401/404/lista vacía; `tests/lecturas-fail-closed-w13.test.mjs` (14)
prueba que un `{ error }` da 500 o aborta. Sin la primera mitad, el arreglo habría convertido 404
legítimos en 500 (y webhooks con payloads inválidos en reintentos infinitos).

**Matriz de reversión** (13/13 rojas por la razón correcta, restauradas después): `entradaCompras`,
`typeform`, `erase-person`, `meta/sync` (atribuciones y campañas), `youtube/backfill`,
`generar-pieza`, `stripe`, `fathom`, `ghl-mensajes`, `onboarding`, `sign-student` y el cutoff de
colaboradores de `ghl`.

**Los 10 ítems «bloqueados», revisados contra el código** (detalle y acción exacta en
`docs/AUDIT_LEDGER.md` §Auditoría del lote):

- Resueltos en el repositorio: **`STD-02(a)`**, **`STD-02(b)`**, **`TRK-01(b)`** (ya estaba, con prueba)
  y **`W2-03`/`DB-02`** (ambas colisiones de versión renombradas: 151 ficheros / 151 versiones únicas,
  con `tests/migraciones-versiones-unicas.test.mjs`, que vigila todo el árbol y no seis carpetas).
- **`W9-02` está probado en navegador**: `npm run audit:ui` abre Chromium con el CSS compilado y mide la
  fila de subcuentas (4.70:1 claro, 6.76:1 oscuro, anillo de foco de 4 px en ambos temas), y falla con
  `--fracaso=token|foco` (y con **2** si `--fracaso` trae una errata o si el marcado copiado se
  desincroniza de la pantalla, para no dar un verde vacío). El test aritmético
  `tests/ui-contraste-subcuentas.test.mjs` se queda como **aproximación** rápida para el gate, no como la
  prueba, y sin duplicar las aserciones de accesibilidad (esas están en
  `tests/subcuentas-estado-desconocido.test.mjs`).
- Externos de verdad: **`OPS-01`** (facturación de GitHub), **`OBS-01`** (DSN en Vercel),
  **`INT-01`** (tokens de Meta), **`REF-01`** (decisión de negocio), **`PERF-01`** (decisión con
  medición), **`TRK-01(a)`** (pegar el script en GHL), **`W2-01/04/06`** (aplicar migraciones,
  revocar grants y activar la protección de contraseñas en Supabase).
