# Operación en Vercel Hobby + Supabase Free

Auditoría iniciada el 15 de septiembre de 2026 y actualizada con mediciones reales el 6 de octubre
de 2026. Este documento es la referencia operativa para
mantener Growth Ops dentro de los planes gratuitos. Los límites cambian: confirmar los enlaces
oficiales antes de aumentar carga o activar una integración nueva.

## Límites oficiales relevantes

### Vercel Hobby

- 4 horas de CPU activa y 360 GB-horas de memoria al mes.
- 1 millón de invocaciones de Functions y 100 despliegues al día.
- Hasta 100 cron jobs por proyecto; en Hobby cada expresión puede ejecutarse como máximo una vez al
  día y la hora puede variar dentro de una ventana aproximada de 59 minutos.
- Con Fluid Compute una Function Hobby puede admitir hasta 300 segundos. Este repositorio impone
  **60 segundos como presupuesto voluntario**, no porque sea necesariamente el techo técnico, sino
  para contener CPU y fallar de forma predecible.
- Hobby usa memoria/CPU administradas por Vercel; no se puede reducir `memory` por función desde
  `vercel.json` como mecanismo de ahorro.

Fuentes: [Vercel Hobby](https://vercel.com/docs/plans/hobby),
[límites de cron](https://vercel.com/docs/cron-jobs/usage-and-pricing) y
[duración de Functions](https://vercel.com/docs/functions/configuring-functions/duration).

### Supabase Free

- 500 MB de base de datos, 1 GB de Storage, 5 GB de egress y 5 GB de egress cacheado.
- 500.000 invocaciones de Edge Functions al mes.
- Dos proyectos activos y sin backups diarios administrados.
- Un proyecto con actividad insuficiente puede pausarse después de siete días.

Fuentes: [precios de Supabase](https://supabase.com/pricing) y
[pausa de proyectos Free](https://supabase.com/docs/guides/platform/free-project-pausing).

## Cuenta Vercel compartida con Closer IA Ops (decisión 24-oct-2026)

En la misma cuenta y equipo de Vercel que el despliegue de producción de Growth Ops convive otro
proyecto del propietario, Closer IA Ops, sin relación de negocio ni técnica con este repositorio.
Decisión revisada el 24-oct: **se deja como está y solo se documenta** (proyecto propio, no de
clientes).

Consecuencias aceptadas conscientemente:

- Los límites de Hobby (4 h de CPU activa/mes, 1 M de invocaciones y sobre todo el **slot único de
  build en paralelo**) se computan **por equipo**: ambos proyectos tiran de la misma bolsa y del
  mismo slot de build.
- Un build largo o atascado de cualquiera de los dos puede cancelar o retrasar los despliegues del
  otro (los `BUILD_EXCEEDED_MAXIMUM_TIME` consecutivos ya congelaron producción una vez; ver la
  regla correspondiente en AGENTS.md). Riesgo simétrico: la higiene de builds importa en ambos.

Disparadores para reabrir la separación (no por preferencia estética):

- El uso creciente de ambos proyectos se acerca a los límites de Hobby — misma bolsa, y este repo
  no puede ver la parte del otro proyecto (la cuota medida aquí solo es la de Growth Ops).
- Aparecen colas o cancelaciones de build que afectan al despliegue de producción de Growth Ops.

Las dos vías si se reabre (decisión de coste que solo puede tomar el propietario):

1. **Coste cero:** cuenta personal nueva de Vercel (cada cuenta admite un único equipo Hobby: no
   cabe un segundo equipo en la misma cuenta) e importar Closer IA Ops desde git — redeclarar env
   vars, dominio y configurar de nuevo sus integraciones.
2. **Pro ($20/usuario/mes):** actualizar esta cuenta a Pro, crear un equipo de pago para Closer IA
   Ops y usar **Project Transfer** con cero downtime (soportado Hobby→Pro; hay que ser owner del
   equipo de origen y miembro del de destino, y el destino necesita método de pago; las
   integraciones del proyecto hay que reinstalarlas).

Fuentes: [plan Hobby](https://vercel.com/docs/plans/hobby) y
[transferir proyectos](https://vercel.com/docs/projects/transferring-projects).

## Cambios aplicados y límite que protegen

| Cambio                                                                                    | Protección                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fluid: true` y `maxDuration: 60` global para `app/api/**`                                | Tope conservador de tiempo y CPU por invocación                                                                                                                                                                                                                                                                                                                            |
| Declaraciones de 120/300 s reducidas a 60 s                                               | Evita que una ruta contradiga el presupuesto global                                                                                                                                                                                                                                                                                                                        |
| Webhook de Stripe limitado a 10 s                                                         | Mantiene rápida la ingesta y permite que Stripe reintente fallos transitorios                                                                                                                                                                                                                                                                                              |
| Anthropic, DeepSeek, Groq, GA4 y YouTube con timeout ≤45 s                                | Reserva tiempo para responder limpiamente antes del límite de la Function                                                                                                                                                                                                                                                                                                  |
| Pruebas de conectividad de Integraciones con timeout de 10 s                              | Una API caída no bloquea toda la pantalla                                                                                                                                                                                                                                                                                                                                  |
| Máximo un reintento del SDK de Anthropic                                                  | Evita retry storms y consumo multiplicado dentro de una invocación                                                                                                                                                                                                                                                                                                         |
| Caché privada de 60 s para cuentas activas                                                | Reduce lecturas/configuración repetidas sin compartir datos autenticados                                                                                                                                                                                                                                                                                                   |
| Caché pública de 7 días para CSS de fuentes                                               | Reduce invocaciones y transferencia de un recurso casi estático                                                                                                                                                                                                                                                                                                            |
| `git.deploymentEnabled` desactiva Dependabot                                              | Evita despliegues automáticos que no se quieren publicar                                                                                                                                                                                                                                                                                                                   |
| Las ramas `claude/**` SÍ generan preview (3-nov)                                          | Sin ello ninguna sesión podía enseñar su cambio; el gasto lo acota `ignoreCommand`                                                                                                                                                                                                                                                                                         |
| Preview de solo documentación omite el build                                              | Ahorra CPU de build; producción nunca se omite                                                                                                                                                                                                                                                                                                                             |
| `POSTGRES_URL` documentada para Supavisor transaction pooler                              | Evita agotar conexiones directas desde serverless                                                                                                                                                                                                                                                                                                                          |
| Presupuesto global de 48 s en el cron Calendly/GHL                                        | Impide que cada tenant reinicie 20+18 s y exceda la Function de 60 s                                                                                                                                                                                                                                                                                                       |
| **Player VSL: latido 3→15→30 s y «viendo ahora» 10→30→60 s (9 y 11-dic)**                 | Cada espectador pasa de ~26 a ~3 invocaciones por minuto; el contador `live` se cachea 30 s en CDN                                                                                                                                                                                                                                                                         |
| **`pg_cron` residual de `cron/meta` desprogramado (11-dic)**                              | Llamaba cada 30 min y duplicaba el cron diario de Vercel: **2.160 pasadas en 45 días (48/día), 7.698 s de función**. Medido en `integration_sync_runs`; el trabajo ya no existe en `cron.job`. Además se retiró la ruta `admin/setup-instagram-cron`, que creaba otro `pg_cron` cada 6 h (con el secreto interpolado en SQL) y habría vuelto a encender el gasto invisible |
| **Sondeo de Investigación de Instagram 5→20 s (11-dic)**                                  | −75 % de llamadas en esa pantalla (de 12 a 3 por minuto por pestaña)                                                                                                                                                                                                                                                                                                       |
| **`loader.js` y `tracker.js` con `s-maxage` (11-dic)**                                    | Sin `s-maxage` Vercel no los cacheaba: cada visita a una landing o a un embed ejecutaba una Function. Ahora 5 min en CDN con refresco en segundo plano                                                                                                                                                                                                                     |
| **Watchdog de producción en GitHub Actions (11-dic)**                                     | Un GET a `/` cada 15 min (~2.900/mes: 0,3 % del millón de invocaciones de Hobby), 3 intentos antes de avisar. No consume CPU de Fluid y sigue vivo con Vercel bloqueado                                                                                                                                                                                                    |
| `NODE_OPTIONS=--max-old-space-size=4096` en Production (10-dic, en Vercel, no en el repo) | Sin el tope, `next build` moría por OOM del contenedor de Hobby (`BUILD_UTILS_SPAWN_SIGKILL`) y producción se quedaba congelada en el build anterior                                                                                                                                                                                                                       |

`ignoreCommand` no evita que una creación de deployment cuente en todos los casos: un build
cancelado puede seguir contando. Por eso Dependabot se bloquea además en `git.deploymentEnabled`.
Fuentes: [configuración Git de Vercel](https://vercel.com/docs/project-configuration/git-configuration)
y [Ignored Build Step](https://vercel.com/docs/project-configuration/project-settings#ignored-build-step).

## Inventario de cron jobs

Desde el **28-nov-2026** todos los crons de producción los dispara **Vercel Cron** (`vercel.json`). Hasta
entonces 2 vivían en Vercel y el resto en GitHub Actions, por una nota que daba Hobby por limitado a 2
crons. Límite oficial comprobado el 28-nov en https://vercel.com/docs/cron-jobs/usage-and-pricing:
**Hobby 100 crons por proyecto, cada expresión como mucho una vez al día, precisión ±59 min**; una
expresión que corra más de una vez al día hace fallar el despliegue. GitHub Actions dejó de ejecutar nada del 23 al 28-nov por un
bloqueo de la cuenta y, con él, se pararon cinco días de sincronizaciones: por eso se movieron. Los
workflows `cron-*.yml` quedan **solo para disparo manual** (`workflow_dispatch`, sin `schedule`), y
`tests/crons-planificador-unico.test.mjs` impide que un cron vuelva a programarse en los dos sitios.

| Ruta                   | Frecuencia (UTC, ventana Hobby ±59 min)                       |
| ---------------------- | ------------------------------------------------------------- |
| `cron/meta-ads`        | diaria, 02:00                                                 |
| `cron/instagram`       | diaria, 03:00                                                 |
| `cron/social-radar`    | diaria, 03:00 (API oficial; Apify solo si falla y hay opt-in) |
| `cron/meta`            | diaria, 04:00                                                 |
| `cron/analyze-calls`   | diaria, 21:00 (final del día)                                 |
| `cron/conversiones`    | diaria, 22:00 (barrido de conversiones)                       |
| `cron/audiencias`      | diaria, 22:30 (altas y bajas de audiencias personalizadas)    |
| `cron/meta-daily`      | diaria, 05:00                                                 |
| `cron/calendly-ghl`    | diaria, 05:00                                                 |
| `cron/stripe-payments` | diaria, 06:00                                                 |
| `cron/monthly`         | día 1 de cada mes, 06:00                                      |
| `cron/reminders`       | diaria, 07:00                                                 |
| `cron/ai-insights`     | diaria, 07:00                                                 |
| `cron/fathom-closers`  | dos al día, 08:00 y 20:00 (dos entradas)                      |
| `cron/sequra-morosos`  | lunes, 08:00                                                  |
| `cron/publicaciones`   | cada 15 min: publica a su hora lo ya aprobado                 |

- `publicaciones` es la **única entrada subdiaria**: publicar a la hora aprobada no cabe en un cron diario. Exige Pro
  (plan comprobado por API el 25-dic-2026); en Hobby haría fallar el despliegue. Son 2.880 llamadas al mes y, sin nada
  pendiente, una sola lectura por un índice parcial. `tests/free-tier-guardrails.test.mjs` impide añadir otra sin decidirlo.

- `analyze-calls` corre a las **21:00 UTC (22:00 hora de Madrid en invierno)**, después de la última ingesta de
  Fathom del día (`fathom-closers` a las 20:00): analiza las llamadas del propio día en vez de esperar a la
  madrugada siguiente, y el parte de la mañana ya las encuentra analizadas. Lo comprueba
  `tests/cron-analisis-fin-de-dia.test.mjs`. Lote de 15 llamadas por pasada, las más recientes primero.
- Las llamadas a la API de Meta (`meta-ads`, `instagram`, `meta`, `meta-daily`) van en **horas distintas**
  para no solaparse dentro de la ventana de Hobby; lo comprueba `tests/cron-calendly-ghl.test.mjs`.
- `fathom-closers` corre **dos veces al día con dos entradas** en `vercel.json` (cada una diaria, que es
  lo que Hobby permite). Antes iba cada 30 min por GitHub; dos al día bastan. Es idempotente.
- El **backup nocturno** sigue en GitHub Actions: necesita `pg_dump`, que no corre en una Function.
- Las entradas `H 28 11 *` (recuperación del corte de GitHub, solo se cumplían el 28-nov) se borraron
  el **11-dic-2026**: ya habían pasado y su siguiente disparo era el 28-nov-2027.
- Las sincronizaciones que necesiten frecuencia subdiaria deben ser manuales o migrarse a
  `pg_cron`/`pg_net` después de medir, sin añadir otro cron subdiario en Vercel.

## Bloqueo por CPU de Fluid (10–11 dic 2026)

**Resuelto el 11-dic-2026**: Alex pasó el equipo a **Pro**; `softBlock` vuelve a `null`, el plan es
`pro` y `/` responde 200 a las 11:15Z. Lo de abajo queda como historia del incidente y como regla de
presupuesto.

El **10-dic-2026 a las 22:25:35Z** Vercel bloqueó el equipo `app-b1af` (Hobby) y desde entonces **todas**
las rutas de `app.scalixsystems.com` responden `402 Payment required` con
`x-vercel-error: DEPLOYMENT_DISABLED`. No es un fallo del código ni del despliegue: el último deployment
de `main` (`dpl_DAQkU3TaKheX2azAXgd317ubfMJk`, commit `150f3066`) está `READY` y `PROMOTED`.

Medido con la API (`GET /v2/teams/<teamId>`):

```json
{
  "reason": "FAIR_USE_LIMITS_EXCEEDED",
  "blockedDueToOverageType": "fluidCpuDuration",
  "blockedAt": 1796941535429,
  "unpauseAt": 1799533535429
}
```

- El límite superado es la **CPU activa de Fluid: 4 h/mes**. El bloqueo se levanta solo el
  **9-ene-2027 a las 22:25Z** (30 días), o antes si el equipo pasa a **Pro**.
- Revisar el consumo en <https://vercel.com/dashboard/usage>; la v2 de usage no expone la cifra por
  `type` sin `from`/`to`, así que la lectura buena es el panel.
- **Hobby es solo para uso no comercial** y esta app cobra a terceros: aunque se espere el mes, el
  bloqueo por fair use volverá. La decisión de coste es del propietario: Pro ($20/mes) o mover el
  hosting.
- Mientras esté bloqueado, **no pushear a `main`**: cada push crea un build que consume CPU para un
  deployment que igualmente sirve 402.
- **Aplicado el 11-dic:** el `pg_cron` 1 (cada 30 min) quedó desprogramado —`cron.job` tiene **0**
  trabajos y su última pasada fue la de las 10:00Z—, y bajaron el latido y el sondeo del VSL y el
  sondeo de Instagram (ver tabla de arriba). Queda vigente el cron diario de Vercel para Meta.
- Un **watchdog en GitHub Actions** (`scripts/watchdog-produccion.mjs`,
  `.github/workflows/watchdog-produccion.yml`) sondea `/` cada 15 min y abre un issue cuando no
  recibe 200. Solo empieza a correr cuando la rama llega a `main`; no gasta CPU de Fluid.
- Al volver, entrar al panel y **reanudar cada proyecto** si Vercel no lo hizo solo; comprobar
  `readyState: READY` + `readySubstate: PROMOTED` y `/` 200 antes de dar producción por viva.

## Supabase: decisiones de arquitectura

- Las rutas normales usan la Data API, adecuada para lecturas serverless. El cliente de navegador
  se reutiliza, pero el cliente autenticado de servidor se crea por request porque depende de las
  cookies de ese usuario; convertirlo en singleton global mezclaría sesiones y sería un riesgo de
  seguridad.
- El SQL directo de VSL debe usar Supavisor en modo **transaction**, puerto 6543. La conexión directa
  no es adecuada para el patrón efímero de Vercel. Ver
  [pooling y límites](https://supabase.com/docs/guides/database/connecting-to-postgres/pooling-and-limits).
- **Todo cliente `postgres` por el puerto 6543 lleva `max_pipeline: 1`.** Supavisor anterior a 2.10 puede no contestar
  a consultas encadenadas en una conexión (README de `postgres`): dos lecturas a la vez dejaban las rutas de VSL
  esperando hasta los 60 s de la función (75 veces en 7 días, medido el 25-dic). `query_timeout` corta el resto.
- Ya existen índices por `tenant_id` y fecha/identificador en las tablas de volumen principales y
  las lecturas críticas se paginan. No se añadieron índices a ciegas: cada índice también consume DB
  y encarece escrituras.
- No se hizo una sustitución masiva de `select('*')`: primero hay que medir endpoint por endpoint y
  confirmar qué campos consumen sus clientes. Cambiarlo globalmente sin contrato puede romper UI.

### Keepalive

Los crons diarios existentes consultan Supabase y constituyen actividad ligera si `CRON_SECRET` está
bien configurado y las ejecuciones terminan correctamente. No se añade otro ping redundante. Si los
crons dejan de funcionar, el proyecto vuelve a estar expuesto a la pausa por inactividad.

### Capacidad y retención

Medición del 6-oct-2026: la base ocupa **47.983.763 bytes (~48 MB, menos del 10% del límite)**. Las
tablas de mayor huella son `appointments` (~7,7 MB), `knowledge_chunks` (~4,8 MB), `audit_logs`
(~3,6 MB) y `contacts` (~1,8 MB). El autovacuum no muestra acumulación que justifique `VACUUM FULL`,
borrados o archivado inmediato. En este nivel, borrar históricos aportaría poco y sí eliminaría
valor de negocio.

`pg_stat_statements` señala como principal coste acumulado las lecturas de `appointments`; el advisor
también detectaba policies que recalculan helpers de Auth por fila y FKs activas sin índice. La
migración `20261006090000_optimize_rls_and_foreign_key_indexes.sql` aplica la corrección sin cambiar
reglas de acceso ni datos: convierte esos helpers en InitPlans, elimina un índice duplicado y añade
índices selectivos. Aplicada en producción el 24-oct-2026 en dos lotes con dry-run, sondas JWT
pre/post idénticas (911 contactos / 786 citas / 53 ventas / 0 calendarios / 10 actividades) y advisor
limpio; registrada en `supabase_migrations.schema_migrations`.

Medición de cierre (27-oct-2026, ver detalles en `ACTIVE_HANDOFF.md`, sección «Efecto medido del
InitPlan RLS (#635)»): las lecturas de `appointments` concentran el **28,15 %** del tiempo de
ejecución acumulado de la BD (1203 s de 4273 s); el peso ya no está en los helpers de Auth —
ninguna policy los evalúa por fila (`pg_policies` limpio, advisor `auth_rls_initplan` vacío) y el
plan real los resuelve una vez por statement (InitPlan + hashed SubPlan)— sino en los listados
PostgREST de la agenda (12.7k+ llamadas × 10–17 ms, seq scan con quals OR) y en dos lecturas de
detalle a 212–572 ms. No hay medida pre/post por ventana (las stats no conservan el estado previo
a la migración), así que el beneficio queda afirmado por forma de plan, no por ms ahorrados. El
patrón de acceso (seq scan a medida que `appointments` crezca) está en `PENDIENTES.md` como
hallazgo de arquitectura, sin índice propuesto.

## Snapshots pg_stat: línea base antes/después de un cambio de rendimiento

Para que la próxima comparación SÍ tenga ventana temporal, la migración
`20261027120000_pgss_baseline_snapshots.sql` añadió el snapshot manual de `pg_stat_statements`:

- **Tomar snapshot** (solo vía SQL, implementado como `SECURITY DEFINER` con ejecución prohibida
  a anon/authenticated): `SELECT public.pgss_take_snapshot('motivo');` — devuelve el id del
  snapshot. Se anota SIEMPRE el motivo: un snapshot sin evento asociado no se puede contrastar.
  Cada uno pesa ~1,4 MB (4.852 statements en la BD del 27-oct) y no hay retención automática:
  no se borra ninguno salvo que el dueño apruebe una política de retención.
- **Protocolo:** (1) snapshot ANTES del cambio (baseline); (2) cambio (migración/índice/layout);
  (3) esperar el intervalo de medida — idealmente 24 h para separar horas pico del día medio;
  (4) segundo snapshot con el mismo motivo de contraste; (5) delta con la SQL de abajo.
- **Reglas de comparación, para que el delta diga la verdad:**
  1. Los DOS snapshots deben compartir `stats_reset_at` (columna de `pgss_snapshots`): si la
     extensión se reseteó o desalojó statements por llenar su cache entre medias, la
     comparación no es válida (descartar y repetir).
  2. El delta de `calls`/`total_ms` cuenta lo que ocurrió EN el intervalo entre snapshots
     (ambos son acumulados desde el mismo reset).
  3. Si el statement se desalojó de la cache pg_stat_statements desaparece de snapshots
     posteriores: su fila no aparecerá en la join — es pérdida de muestra de cola, no un delta negativo.
- **SQL del delta** (rellenar `<ID_antes>` y `<ID_despues>` con los ids de snapshot):

```sql
WITH antes AS (SELECT queryid, calls, total_ms, mean_ms, query_left
               FROM public.pgss_snapshot_statements WHERE snapshot_id = '<ID_antes>'),
     despues AS (SELECT queryid, calls, total_ms, mean_ms, query_left
               FROM public.pgss_snapshot_statements WHERE snapshot_id = '<ID_despues>')
SELECT a.query_left,
       a.calls AS llamadas_antes,  d.calls AS llamadas_despues,
       round(a.total_ms::numeric) AS ms_antes, round(d.total_ms::numeric) AS ms_despues,
       a.mean_ms AS media_antes, d.mean_ms AS media_despues,
       round((d.total_ms - a.total_ms)::numeric) AS delta_ms
FROM antes a JOIN despues d USING (queryid)
WHERE d.total_ms <> a.total_ms
ORDER BY (d.total_ms - a.total_ms) DESC
LIMIT 50;
```

**Baseline real ya capturado:** snapshot `9e8a1f2f-ae37-4462-aa54-0d51f4f22100` (27-oct-2026,
4.852 statements, ventana desde el 10-sep-2026): la referencia para comparar la aplicación del
índice `(tenant_id, status, appointment_datetime DESC)` del diseño de agenda y cualquier otro
cambio de rendimiento que venga.

Vigilar especialmente `raw_events`, `canonical_events`, `event_delivery_attempts`,
`contact_attributions`, transcripciones y archivos de VSL/testimonios. Umbral operativo: al 70% del
límite, identificar las tablas/buckets que crecen, exportar y solo después acordar una política de
retención. No hay borrado automático: sería destructivo y no existe todavía una política de producto
que diga qué historial se puede perder.

Supabase Free no ofrece backup diario. Antes de migraciones, deduplicaciones o limpieza: exportación
manual y prueba de restauración cuando el riesgo lo justifique.

## Webhook de Stripe

El handler actual:

1. lee el cuerpo crudo y verifica la firma por subcuenta;
2. normaliza y persiste el evento, sin llamadas externas a Stripe;
3. es idempotente por `(tenant_id, source, source_event_id)` y maneja la carrera `23505`;
4. devuelve 200 a duplicados/eventos válidos no interpretables y 500 solo si falla la persistencia;
5. no crea ventas ni cobros: esa decisión requiere producto y plan de pago.

Por tanto ya sigue el patrón rápido de «verificar, persistir, responder». Añadir una cola externa
sería complejidad y otro servicio sin carga real que la justifique.

## Métricas que hay que vigilar

### Vercel

- Active CPU: objetivo <70% de 4 h/mes; investigar rutas antes de 80%.
- Function duration, errores 5xx y timeouts por ruta.
- Invocations y transferencia, especialmente `/api/vsl/track` y polling de paneles.
- Estado/duración de cada cron y última ejecución correcta.
- Deployments diarios y builds omitidos.

### Supabase

- Database size y crecimiento semanal por tabla.
- Storage size por bucket y objetos huérfanos.
- Egress total/cacheado y endpoints que devuelven payloads grandes.
- Conexiones activas/esperando; confirmar puerto 6543 en `POSTGRES_URL` de Vercel.
- Errores RLS, queries lentas y actividad suficiente para no pausar.

## Diccionario de entidades de Meta (Fase C, dic-2026)

Cada ID de campaña, conjunto, anuncio y creativo de Meta se guarda con su nombre en `meta_entidades`, con
historial de nombres en `meta_entidades_nombres` (lo escribe un trigger). Coste y límites:

- **Sin cron nuevo**: la escritura va dentro de `cron/meta-ads` (anuncios, conjuntos, creativos, páginas) y
  `cron/meta` (campañas). Upsert por lotes de 300; un fallo del diccionario se declara en `failures` y no tumba
  el sync de rendimiento.
- **Lectura de Meta**: `fetchMetaAds` pide además `adset{id}`, `campaign{name,objective}` y `creative{...}` con
  selección anidada solo de los enlaces, y baja `limit` de 200 a 100 por página para no rozar «reduce the amount
  of data». Si el primer sync devuelve ese error, bajar a 50 o quitar `object_story_spec`.
- **Sin índices nuevos**: las únicas consultas son por `(tenant_id, nivel, external_id)`, cubiertas por la
  restricción `unique`.
- **Lecturas nuevas**: el parte lee `campaigns` y `meta_entidades` (≤2.000 filas, proyección de 2 columnas); la
  ruta del diccionario lee `meta_entidades` y los `ad_id` de las sesiones del periodo (máx. 20 páginas).
- **Estado de la evidencia**:
  - VERIFIED en producción (20-dic-2026): dry-run con rollback y prueba de aislamiento entre dos subcuentas
    (cada una ve solo lo suyo; `authenticated` y `anon` no escriben; el trigger guarda el historial sin
    duplicados al renombrar, repetir y volver al nombre anterior); migración aplicada; `get_advisors` de
    seguridad y rendimiento sin avisos sobre las tablas nuevas.
  - TESTED: lógica pura y respaldo de `fetchMetaAds` con `fetch` simulado.
  - **NOT VERIFIED**: la lectura ampliada de anuncios contra la API real de Meta y la duración de
    `cron/meta-ads` antes/después (medir en el primer sync).

## Gate permanente para futuros cambios

Este checklist se aplica en cada PR que toque datos, red, sincronizaciones o despliegue. No hace
falta ejecutar todas las herramientas para un cambio documental, pero sí declarar `NOT AVAILABLE`
cuando una señal relevante no pueda medirse.

| Área               | Evidencia mínima antes de merge                                                    |
| ------------------ | ---------------------------------------------------------------------------------- |
| Query/listado      | proyección explícita, tenant, orden, límite/paginación y error comprobado          |
| Query lenta        | entrada de `pg_stat_statements` o plan antes/después; no optimización especulativa |
| RLS                | dry-run, equivalencia semántica y matriz de aislamiento aplicable                  |
| Índice             | query/FK que protege, búsqueda de duplicados y coste de escritura considerado      |
| API externa/cron   | timeout, presupuesto total, persistencia parcial e idempotencia                    |
| Caché              | scope, TTL e invalidación probada en alta/cambio/borrado                           |
| UI autenticada     | petición cancelable al desmontar y ausencia de polling/duplicación innecesaria     |
| Vercel             | un solo proyecto construye el SHA; build y errores runtime revisados               |
| Capacidad Supabase | tamaño DB/Storage y egress comparados con umbrales 70%/80%                         |

### Cadencia operativa

- **En cada PR:** quality gate proporcional, diff de `vercel.json`/migraciones y comparación con
  esta guía.
- **Crons multitenant:** el deadline es global por invocación y se reparte entre todos los trabajos;
  nunca se reinicia el presupuesto completo por tenant o proveedor. Un corte se declara y la siguiente
  ejecución continúa mediante upsert/cursor idempotente.
- **El reparto cuenta solo a quien usa la integración y respeta un mínimo útil** (`cuantasCaben`, `porAntiguedad`). Dividir
  entre todas las subcuentas dejó a Instagram con 7,5 s por cabeza y sin sincronizar del 19 al 26-dic. Cero filas por falta de
  tiempo se registra como error, no como «ok».
- **Mensual:** tamaño por tabla/bucket, top queries acumuladas, advisors, conexiones, egress, CPU e
  invocaciones Vercel, duración/errores de crons y número de deployments.
- **Al 70% de un límite:** abrir acción concreta con responsable y tendencia; no esperar al corte.
- **Al 80%:** bloquear features que aumenten ese recurso hasta reducir consumo o documentar una
  excepción aprobada.
- **Tras incidente:** registrar causa raíz, métrica que habría avisado y una regresión automatizada.

Línea base verificada el 6-oct-2026: DB ~48 MB; dos crons Vercel diarios; límite voluntario de 60 s;
un solo proyecto Vercel productivo (`growth-ops-app`, ID estable `prj_gCUOHbX1SgpY1LOBKIiqTza4HIZM`).
GitHub valida el código una vez por PR y conserva un gate ligero para cambios solo
documentales. `main` exige PR + `Release gate`, incluida la cuenta administradora, para que esta
reducción no permita saltarse CI; force-push y borrado de la rama están deshabilitados.

## Riesgos y trade-offs restantes

- Un histórico excepcionalmente grande puede no terminar dentro de 60 segundos. Si se reproduce,
  la solución es persistir un cursor y continuar en lotes idempotentes; no aumentar el timeout.
- Reducir reintentos hace que un pico temporal del proveedor aparezca antes como error al usuario,
  pero evita multiplicar CPU y permite reintentar la acción de forma explícita.
- El keepalive depende de que un cron diario funcione; revisar alertas de ejecución.
- No hay backup automático ni retención automática: son tareas operativas deliberadas para evitar
  pérdida de datos silenciosa.
- Permanecen desplegadas varias Edge Functions de soporte/QA. `e2e-seed` es la función canónica
  versionada; `qa-seed-comisiones`, `qa-seed-contratos`, `ephemeral-migrate` y
  `tmp-exec-20260918` parecen temporales. No se eliminan hasta confirmar ausencia de invocaciones y
  autorizar expresamente el borrado.

## Limpieza de despliegues de Vercel (4-oct-2026)

**Por qué.** El 26-sep, Function Storage (10 GB) de Vercel llegó al límite y un despliegue bloqueado acabó
tumbando producción. Cada push construye un despliegue por proyecto vinculado al repositorio, y Vercel no
borra los viejos: el 4-oct había **423** (375 en `growthops-preview-3003`, 48 en `growth-ops-app`).

**Qué proyecto era cuál (registro histórico del 4-oct).**

- `growthops-preview-3003` era producción: servía `app.scalixsystems.com` y tenía las 14 variables.
- El proyecto vacío que ocupaba `growth-ops-app` se eliminó. Después se renombró el proyecto productivo
  conservado —mismo ID, variables, integración Git y dominio— a `growth-ops-app`. No recrear un segundo
  proyecto con ese nombre ni volver a enlazar el repositorio desde otro proyecto.

**Política de purga** (ejecutada con OK de Alex el 4-oct; baja de 423 a 52 despliegues):

1. Nunca el despliegue que sirve el dominio propio (`vercel inspect app.scalixsystems.com`).
2. Nunca algo en construcción, ni creado hace menos de 1 hora.
3. Se conservan las **5 últimas de producción** (rollback) y el **último preview de cada rama que siga
   existiendo en el remoto**: «lo que se está trabajando», con o sin PR.
4. Se borra el resto: `CANCELED`/`ERROR`, producción antigua y previews superados o de ramas ya fusionadas.
5. **No tocar variables de entorno**: borrarlas es lo que tumbó producción el 26-sep.

**Cómo.** `vercel remove <dpl_id> --safe --yes --scope app-b1af` (`--safe` se niega a borrar algo con alias).
Los alias de rama (`*.vercel.app`) los retira Vercel solo al borrar: para esos, comprobar antes que ningún
alias sea de dominio propio y repetir sin `--safe`. La API genérica `vercel api -X DELETE` exige
`--dangerously-skip-permissions`: no usarla, `vercel remove` ya trae su propia confirmación.
Listar con `vercel api "/v6/deployments?app=<proyecto>&limit=100&teamId=app-b1af"` (paginar con `until`).

## Volumen: medición del 25-dic-2026

- **La base ocupa 292 MB; `vsl_watch_intervals`, 141 MB.** Diciembre añadió 169.278 filas en 25 días. El reproductor mide
  cada ~0,25 s y cada muestra ocupaba una fila más tres índices.
- **Corregido:** `unirIntervalos` junta las muestras seguidas antes de guardar. Con los últimos 10 días reales, 71.994 filas
  pasarían a 772. No cambia la retención ni los segundos vistos: un salto o un cambio de velocidad empiezan tramo nuevo.
- Lo ya guardado sigue igual. Compactarlo borra filas de producción: requiere confirmación.
- **Agendas y Seguimiento descargaban unos 19 MB por apertura** (1.041 citas; 13,5 MB eran transcripciones). Ahora piden
  `SELECT_CITA` (`lib/appointments/columnas.ts`), sin `transcript`; la ficha lo lee al abrirse y no lo guarda si no lo leyó.
  Nunca `select('*')` de `appointments` en una lista.
- **Pendiente:** Contactos, Ventas y Dashboard leen todo el histórico en el navegador, por páginas. Agendas ya no (ver
  «Agendas por fechas»).

### Lecturas completas y peso de Agendas (25-dic-2026)

- **El servidor corta en 1.000 filas** (`max_rows`), se pida `.range(0, 49999)` o `.limit(10000)`, y no avisa. Para leerlo
  todo: `leerTodas` (`lib/supabase/paginate.ts`), ordenando por una columna única. Si no cabe, da error; nunca un dato corto.
  Lo impone `tests/lecturas-completas.test.mjs`.
- «Los N últimos» con N > 1.000: `leerHasta(consulta, N)`, que dice si había más. Un `.limit(5000)` devuelve 1.000 y su aviso
  de «parcial» no salta nunca; la misma prueba lo prohíbe.
- Listas largas en `.in()`: por lotes de 150; la dirección de la consulta no admite miles de identificadores.
- **Agendas y Seguimiento** piden columnas, no la fila entera: fuera el envío original del proveedor (solo sus respuestas de
  formulario, `conFormulario`) y del contacto solo los 9 campos que se usan. Medido en BD con 1.039 citas: 9,3 MB → 5,0 MB.
  Lo que más pesa ahora: `f_*` (1,2 MB), `ai_summary` y `qualification` (0,5 MB cada una).
- **Salud de datos** cuenta los eventos en BD en vez de descargarlos.

### Agendas por fechas (26-dic-2026)

- El calendario abre con 30 días atrás y todo lo futuro (`lib/appointments/ventana.ts`). Medido en BD: 1.039 → 176 citas.
  Tabla, Análisis, Métricas y las semanas anteriores piden el histórico una vez; mientras llega no se pinta nada, porque una
  métrica con parte de las citas parece una cifra buena.
- **Listas de identificadores en la dirección (GET):** por tandas de 100. Con 828 contactos eran unos 30 KB, por encima de lo
  que admite Vercel, y el aviso de «otro closer ya le atendió» fallaba en silencio.

### Tareas programadas: `clienteServicio()` (26-dic-2026)

- Una tarea diaria que falla en su primera lectura pierde el día. El 26-dic, una de cinco lecturas simultáneas con la misma
  clave recibió un 401 (`PGRST303`) y el radar no se ejecutó: 1 caso en 72 h.
- Todo cron usa `clienteServicio()` (`lib/supabase/servicio.ts`): repite una vez solo ante 401, que se rechaza antes de
  ejecutar nada. Un 5xx no se repite: la escritura podría haberse aplicado.
