# Log de decisiones (append-only)

Registro incrementable de decisiones del producto y de la coordinación de agentes. Cuando se decide
algo no trivial (negocio, arquitectura, operación), se añade una entrada al final; nunca se edita
una entrada ya escrita — para corregir, entrada nueva que referencia a la anterior.

`main` es la fuente de verdad del código, Supabase la de los datos y `docs/plan/` la hoja de ruta;
este log no duplica estado: guarda el **por qué** de cada decisión.

Formato por entrada:

    ## AAAA-MM-DD — Título corto

    **Decisión:** qué se decidió.

    **Por qué:** razonamiento, restricciones y qué haría cambiar de opinión.

    **Alternativas consideradas:** qué estaba sobre la mesa.

    **Owner:** quién responde.

---

## 2026-10-31 — Adoptar log de decisiones append-only + ledger de auditoría con IDs estables

**Decisión:** `docs/decisions/log.md` (este fichero) queda como registro único de decisiones, y
[docs/AUDIT_LEDGER.md](../AUDIT_LEDGER.md) como ledger con IDs estables de hallazgos de auditoría.
El panel de «Fuentes/conectores» dentro de la app NO se construye: su equivalente ya existe
(`integration_sync_runs`, página de Integraciones y Data Health).

**Por qué:** el «por qué» de las decisiones estaba disperso entre `docs/ACTIVE_HANDOFF.md`,
`docs/DECISIONES-PENDIENTES-ALEX.md` y ADRs sueltos; y los docs de auditoría point-in-time
(`DASHBOARD_AUDIT`, `S0-*`, …) no rastreaban sus hallazgos entre revisiones. La mecánica se toma de
<https://github.com/nateherkai/AIS-OS> (MIT): solo la mecánica — «Three Ms» / «Four Cs» son marcas
de Nate Herk y no se adoptan.

**Alternativas consideradas:** (1) migrar la estructura de carpetas del kit completo — descartada:
`docs/plan/` ya es la hoja de ruta canónica y duplicarla viola el propio AGENTS.md; (2) registrar
conectores en un doc nuevo de conexiones — descartado: `docs/FASE1-MATRIZ-INTEGRACIONES.md` ya es
ese registro y la app ya pinta estado por conector.

**Owner:** Alex (decisión de adopción, 31-oct; implementación: Buffy).

---

## 2026-10-31 — Los hallazgos de auditoría viven en el ledger, no en reescribir los docs viejos

**Decisión:** los docs de auditoría ya publicados (`DASHBOARD_AUDIT.md`, `S0-*`,
`ATTRIBUTION_AUDIT_REPORT.md`, …) no se reescriben ni consolidan a posteriori: quedan como evidencia
point-in-time, y cada hallazgo que sigue vivo se lista en `docs/AUDIT_LEDGER.md` con su ID estable y
estado. Los hallazgos nuevos de auditorías futuras se añaden al ledger en el momento, no en un
doc ad hoc nuevo.

**Por qué:** las auditorías previas dejaron hallazgos abiertos cuyo seguimiento dependía de leer el
relevo de cada sesión; el tablero es estado de SUBIDA, no histórico de hallazgos. Un ledger con
IDs da continuidad sin tocar la evidencia original.

**Alternativas consideradas:** un doc consolidado que reescriba todas las auditorías — descartado:
destruye la trazabilidad de cada evidencia original y es trabajo grande de bajo valor.

**Owner:** Buffy (implementa), Alex (aprueba la práctica para futuras auditorías).

---

## 2026-11-29 — Registrar migraciones solo con efecto verificado; advisors contados hallazgo a hallazgo

**Decisión:** la deriva de `supabase_migrations.schema_migrations` se cierra con evidencia del catálogo,
no con el listado de ficheros: una migración se aplica y se registra solo después de comprobar en
`pg_catalog` su efecto (tablas, índices, políticas, triggers, funciones por nombre), una fila huérfana
se clasifica una a una (efecto vivo vs esquema retirado) y los advisors se comparan **por identificador**
antes y después de cada DDL, sin aceptar ningún hallazgo nuevo como ruido. Las reglas operativas quedan
en `AGENTS.md` §«Reglas de migraciones, advisors y deriva».

**Por qué:** en el cierre del 29-nov el auditor daba 149/149 mientras 13 filas no tenían fichero y una
migración de cold calling estaba sin aplicar con 43 referencias vivas en `lib/cold-calling/*`; el DDL
aplicado movió `unindexed_foreign_keys` de 31 a 37 y solo se vio al contar por identificador, no por
grupo. Registrarlo como «aceptado» habría dejado 6 FKs calientes sin índice, y registrar la versión
vieja re-ejecutando su cuerpo habría revertido la RPC de 5 args. Qué lo cambiaría: que Supabase exponga
un estado de migraciones fiable por API (hoy el catálogo se interroga a mano).

**Alternativas consideradas:** (1) reaplicar todo el historial desde cero — descartada: destructivo sobre
producción y sin rollback probado; (2) aceptar los 6 hallazgos nuevos de performance como deuda —
descartada: índice líder por FK es barato y medible; (3) borrar índices «unused» para bajar el advisor —
descartada: tablas nuevas sin tráfico, `W2-07` manda ventana de estadísticas.

**Owner:** Buffy (mide y documenta), Alex (decide los puntos bloqueados: data repair `20261009200000`,
`W2-04`, `W2-06`).

---

## 2026-11-29 — Ejecutar el data repair y revocar la escritura de `anon` (W2-04)

**Decisión:** con la autorización explícita del dueño en la misión, se ejecutan las dos piezas que
seguían bloqueadas por decisión: (1) el cuerpo de `20261009200000_link_sales_to_unambiguous_appointments`
—que estaba **registrado sin haberse ejecutado**— enlaza 9 ventas con su única cita con asistencia en
90 días (1 tenant, 7 filas de comisión con base afectada), dejando 0 candidatas y 0 enlaces
inconsistentes; (2) `20261129134000_revoke_anon_write_grants.sql` quita `INSERT/UPDATE/DELETE/TRUNCATE/
REFERENCES/TRIGGER` a `anon` y `TRUNCATE` a `authenticated`, tabla a tabla, más `ALTER DEFAULT
PRIVILEGES`, **sin tocar el `SELECT` de `anon`**.

**Por qué:** el data repair era la última migración con efecto ausente y su regla seguía siendo la
escrita (mismo tenant y contacto, una sola cita `show`/`attended`); el riesgo era de atribución, no de
integridad, y el dueño lo asumió. En grants, la duda era si el `REVOKE` masivo rompía lecturas
públicas: la medición dio **0 políticas con rol `anon`** y **0 `TO public` con predicado trivial** para
escritura, así que RLS ya negaba esas escrituras y el grant sobraba; el `SELECT` sí se conserva porque
116 de 150 tablas tienen política `TO public` (branding, VSL, formularios). El dry-run
`BEGIN…ROLLBACK` pasó y los advisors quedaron idénticos antes y después (security 6/3/1/18/1;
`unindexed_foreign_keys` 31). Qué lo cambiaría: que aparezca una pantalla pública que escriba con la
clave `anon` — hoy no existe ninguna política que lo permita.

**Alternativas consideradas:** (1) dejar el data repair sin ejecutar — descartada: era una fila
registrada sin efecto, el peor estado para `db push`; (2) `REVOKE … ON ALL TABLES` de una sola línea —
descartada: la migración por catálogo es idempotente, auditable y no toca el `SELECT`;
(3) cambiar las políticas `TO public` a `TO authenticated` — descartada: son 116 tablas y rompería
lecturas públicas sin ganancia medida.

**Owner:** Alex (autoriza), Buffy (ejecuta, mide y documenta).

---

## 2026-11-29 — Los informes generados se commitean crudos, no reformateados

**Decisión:** `docs/AUDITORIA_DRIFT_MIGRACIONES.md` se commitea exactamente como lo escribe
`npm run auditar:drift`; nadie lo pasa por `prettier` ni lo retoca a mano. Si el informe debe cambiar
de forma, se cambia el generador.

**Por qué:** en la re-auditoría del 29-nov el fichero estaba formateado por prettier y volver a correr
el auditor lo dejaba modificado (`git status` sucio) sin que hubiera cambiado ni una cifra: parece
deriva y obliga a distinguir «cambió el dato» de «cambió el formato». `format:check` solo cubre
`ts/tsx/mjs/json/css`, así que la salida cruda no rompe el gate.

**Alternativas consideradas:** añadirlo a `.prettierignore` — innecesario, porque el gate no mira
Markdown y basta con no formatearlo; formatear dentro del generador — añade una dependencia de formato
al script de auditoría sin beneficio medido.

**Owner:** Buffy (regla y generador), Alex (puede cambiarla si algún día el informe se publica).

---

## 2026-11-29 — Matiz: el único diff reproducible del informe es `_Medido:_`

**Decisión:** complementa la entrada anterior de hoy. El informe lleva la marca de medición
(`_Medido: <ISO> · 421 tablas/vistas…_`), así que cada ejecución cambia esa línea por diseño. Un diff
limitado a `_Medido:_` no es deriva; cualquier otra diferencia (cifras o formato) sí lo es y se investiga.

**Por qué:** se comprobó reproduciendo `npm run auditar:drift` dos veces: el diff era exactamente la
línea de medición, con las mismas 151/164/0/13. Fijar la regla evita que un agente «arregle» el árbol
reformateando el informe o reescribiendo una cifra que era correcta.

**Owner:** Buffy.

---

## 2026-11-29 — Capturas de verificación visual ignoradas y auditor reproducible

**Decisión:** (1) `verificacion-visual-*/` entra en `.gitignore`: son capturas locales de QA y pueden
mostrar datos de subcuenta. (2) `scripts/auditar-drift-migraciones.mjs` deja de reescribir el informe
cuando lo único que cambia es la línea `_Medido:_`.

**Por qué:** el cierre dejaba 3 PNG sin trackear mezclados con 9 fuentes reales del carril de
carruseles, así que `git status` no distinguía «artefacto mío» de «decisión pendiente de otro»; y cada
`npm run auditar:drift` marcaba el informe como modificado por la hora aunque las cifras fueran
idénticas. Con los dos cambios, dos ejecuciones seguidas dejan el árbol limpio y lo único sin trackear
son las 9 fuentes, nombradas con su motivo en `docs/ACTIVE_HANDOFF.md`.

**Alternativas consideradas:** borrar las capturas — descartada: son evidencia de otra sesión; commitearlas
— descartada: pueden contener datos de subcuenta y el repo puede ser público; quitar la marca de tiempo
del informe — descartada: la fecha de medición es información útil.

**Owner:** Buffy (implementa), Alex (dueño de las 9 fuentes de carruseles).

---

## 2026-12-05 — El despliegue automático depende de la Login Connection de GitHub

**Decisión:** la integración GitHub→Vercel se diagnostica por el **commit** (¿hay status `Vercel`?), no por el panel, y
**no se desconecta el proyecto para «reconectar» sin tener antes la Login Connection de GitHub**: sin ella el
`connect` devuelve 400 y el proyecto queda sin vínculo, que es peor que no desplegar.

**Por qué:** el merge `27fd4ac2` no desplegó sin dejar rastro — 0 deployments y 0 commit status para ese SHA, cuando
todos los anteriores tenían el status `Vercel`. Se descartó el repo: `vercel.json` no tiene `github.enabled`,
`git.deploymentEnabled` no incluye `main`, y un salto del `ignoreCommand` sí deja deployment `CANCELED` con status
«Canceled by Ignored Build Step» (`3e894783`). Se descartó «es el merge»: un push nuevo a `test/visor-factura-gastos` y
el PR #788 tampoco generaron nada, mientras un deployment del **mismo** SHA lanzado por API compiló y se promocionó.
La causa medida es de cuenta: `vercel git connect` → `400 «You need to add a Login Connection to your GitHub account
first»`. `vercel login --github` no es alternativa: está deprecado (CLI 68.6.0) y solo ejecuta el device flow de
Vercel, que no crea esa conexión. Último deployment automático: `b038b5fd` (4-dic 17:55Z).

**Alternativas consideradas:** reintentar `connect` o tocar `vercel.json` — no aplica, el 400 ocurre antes de cualquier
filtro de build; desplegar por API en cada merge — descartada, crea la divergencia que `AGENTS.md` prohíbe; dejar el
proyecto desconectado como estado estable — descartada: es un corte de servicio silencioso, solo se acepta mientras
dure la reparación.

**Owner:** Alex (conectar GitHub en Account Settings → Authentication y avisar); después, cualquier agente ejecuta
`vercel git connect`, hace un push real y verifica `READY`/`PROMOTED` con el SHA de `main` antes de fusionar el PR #788.

---

## 2026-12-06 — El despliegue automático de Vercel queda restaurado, y medido

**Decisión:** la entrada del 2026-12-05 se cierra **sin reescribirla** (este log es append-only). El despliegue
automático ya funciona: la Login Connection estaba puesta —`vercel git connect` responde «already connected to your
project»— y los deployments de `main` los crea la integración Git, sin lanzarlos por API. La comprobación que vale es
un merge que toque código, no un push de prueba.

**Evidencia (medida el 6-dic contra la API, no contra el panel):** el merge #793 (`f171b984`) generó solo
`dpl_5rScsAV4eM6qwWoggGsRAp1nmBbC` (`source: git`, `ref: main`, `readyState: READY`, `readySubstate: PROMOTED`, alias
`app.scalixsystems.com`). El merge docs-only #794 (`78eb456c`) generó `dpl_7ErLXmnXvJzUuHmpZy5RWyeUaGgp`, `CANCELED`
a las **15:22:15Z** por «the Ignored Build Step command returned exit code 0», con el alias de producción sin moverse:
el salto de un commit de docs es normal, no una avería. El build **sí arranca** —la v13 da `buildingAt`
`15:22:10.343Z`—: el `ignoreCommand` se evalúa dentro del build, tras clonar. Los build logs lo confirman, con dos muestras
(`vercel inspect --logs`): el #797 (`dpl_8TdQrA7dCcQsxPRaqehFRrZsTkhW`) da 10 líneas —arranque 16:44:16.515Z, clonado
en 1,4 s, caché de build restaurada del deployment anterior, `ignoreCommand` a las 16:44:22.069Z y cancelación 43 ms
después— y el #798 (merge `8d352388`, `dpl_7yDsw9nSeHY7Zh84fGhypYaYDs38`) las repite: clonado en 1,5 s, la misma
caché y cancelación 135 ms después del `ignoreCommand`. En ninguno hay **ninguna** línea de instalación ni de
compilación —lo que se ahorra es instalar y construir, no arrancar el build ni clonar (clonado y caché sí se pagan,
~5,5 s)—. La v6 devuelve `buildingAt: null` y ese null no prueba
que no haya empezado. Ojo al leerlo: `vercel inspect` no expone el substate, así que `PROMOTED` solo se confirma por el
v13 API.

**Por qué se cierra así:** el diagnóstico del 5-dic se escribió como avería abierta cuando el vínculo ya se había
restaurado, y su «prueba pendiente» (el PR #788) está fusionada desde entonces, así que no sirve como señal. La señal
de avería queda redefinida y es otra: **0 deployments para el SHA de `main` y ningún status `Vercel` en el commit**;
un `CANCELED` por Ignored Build Step no cuenta.

**Owner:** Buffy (medición). Sin acción pendiente de Alex.

## 2026-12-07 — El journey del alumno vive en su propio par de tablas, no en `sales`

**Contexto.** La pantalla Alumnos solo tenía cinco etapas derivadas de fechas (`graduado`, `coaching`, `onboarded`,
`agendado`, `pendiente`) y ninguna forma de decir en qué paso real va cada alumn@ (roleplays, captación, caso de éxito
grabado, formación finalizada). Se pedía un pipeline con vista de listado y kanban, filtrable por journey, categoría y paso.

**Decisión.** Dos tablas nuevas: `student_journey_steps` (catálogo de pasos por subcuenta: journey, categoría, slug,
nombre, orden, `is_terminal`) y `student_journey_progress` (una fila por venta: en qué paso está hoy, quién lo movió y
cuándo). El catálogo se siembra la primera vez con `PASOS_SEMILLA` (`lib/students/journey.ts`) y el `slug` único por
(tenant, journey) hace el sembrado idempotente. El histórico de movimientos no se duplica: va a `audit_logs`.

**Por qué no una columna de texto en `sales`.** (1) Un nombre de paso repetido en N ventas se renombra N veces y el
kanban depende de que esté escrito igual en todas. (2) `sales` solo tiene RLS de SELECT e INSERT, así que un cambio de
paso obligaba a otra ruta de servicio; con tabla propia el progreso tiene su ruta (`students/journey`) y `sales` no se
toca. (3) El modelo admite varios journeys por subcuenta sin migrar de nuevo.

**Por qué «Formación Finalizada» aparece una sola vez.** La lista pedida la traía duplicada. Dos pasos con el mismo
nombre son dos columnas indistinguibles en el kanban y el `slug` único lo impide; se sembró una vez, como cierre
(`is_terminal`).

**Cómo se aplicó.** `20261207120000_student_journey.sql` con dry-run `BEGIN … ROLLBACK` comprobando comportamiento
(sembrado idempotente, una sola fila de progreso al mover dos veces, FK compuesta rechazando el paso de otra subcuenta,
RLS activa y 0 grants a anon/authenticated), y `20261207120100_student_journey_indices_fk.sql` porque el recuento de
`unindexed_foreign_keys` subió a 38 al marcar la FK nueva de `sale_id` (la PK es `(tenant_id, sale_id)` y no empieza por
`sale_id`); con el índice vuelve a 37, que era la cifra de antes. Ambas registradas en
`supabase_migrations.schema_migrations` tras verificar el efecto en catálogo (166 filas).

**Owner:** Buffy.

## 2026-12-07 — El catálogo de pasos del journey se edita desde la app, no desde la semilla

**Contexto.** El catálogo de pasos nació sembrado desde `PASOS_SEMILLA` (`lib/students/journey.ts`). Eso servía para
arrancar, pero dejaba el pipeline de cada subcuenta atado al código: Evergreen y WDC comparten la lista de WDC, y
cambiar un paso exigía una migración o un `UPDATE` a mano.

**Decisión.** El catálogo pasa a gestionarse desde la app, siempre sobre la tabla que ya existía: `POST` añade un paso al
final, `PATCH` con `{ id, name }` lo renombra y `PATCH` con `{ journey, order }` reordena el journey
(`app/api/[tenant]/evergreen/students/journey/steps/route.ts`). La pantalla Alumnos lo expone en un diálogo «Editar
pasos» (`components/students/StudentsJourneyStepsDialog.tsx`) visible para admin/director/manager. La semilla se queda
como **estado inicial** de una subcuenta sin pasos, no como definición del pipeline.

**Por qué así.** (1) Renombrar cambia `name` y **no** recalcula `slug`: el slug es la clave de sembrado
(`tenant_id, journey, slug`) y la identidad del paso, mientras que el progreso de cada alumn@ apunta al `id`; corregir
una tilde no puede reescribir ni desconectar nada. (2) El orden viaja **completo** (`[ids]`) y se escribe en un único
`UPSERT … ON CONFLICT (id)`: con «sube este uno» dos personas reordenando a la vez dejan el pipeline en un orden que
nadie eligió, y con N `UPDATE` sueltos una caída a mitad deja el catálogo a medias. Las filas del upsert se construyen
desde lo leído de la subcuenta, no desde el cuerpo de la petición, así que ningún `id` ajeno puede colarse en el
conflicto. (3) Un orden que no coincide exactamente con los pasos del journey (falta uno, sobra uno, se repite) se
rechaza entero en vez de aplicarse a medias. (4) Nombres repetidos dentro del journey se rechazan con 409: dos
columnas con el mismo título son indistinguibles en el kanban. (5) Cada cambio deja traza en `audit_logs`
(`student_journey_step_created`, `_renamed`, `_reordered`). Sin migración nueva: el esquema ya tenía `position`, el
`slug` único y el `CHECK` de longitud.

**Alternativas consideradas.** (a) Guardar el paso como texto en `sales`: se descartó al crear el modelo (renombrar
reescribiría N ventas). (b) Un `DELETE` de pasos: fuera del alcance pedido y con una decisión abierta —la FK de
`student_journey_progress` es `ON DELETE RESTRICT`, así que borrar un paso con alumn@s dentro tiene que reasignarlos
antes, y eso es una acción de producto, no un efecto colateral del catálogo—. (c) `is_terminal` editable: los pasos
nuevos nacen sin ser cierre y el cierre sigue decidiéndose en el modelo, no en la UI.

**Owner:** Buffy.

## 2026-12-08 — El paso inicial del journey lo asigna la base, no cada alta de venta

**Contexto.** El backfill del 8-dic dejó a las alumnas existentes en «Roleplay - Inicio de llamada», pero una matrícula
nueva nacía en «Sin paso» y había que moverla a mano. Una venta nace por cuatro vías y no todas pasan por código de
aplicación: el alta manual (`app/[tenant]/ventas/registro/nueva/page.tsx`, INSERT desde el navegador con RLS
`created_by = auth.uid()`), la RPC `resolve_payment_inbox` (pago conciliado), el backfill de Stripe
(`/evergreen/stripe-backfill/registrar`) y el alta de la venta real de una reserva completada (fila nueva con
`converted_from_reservation_id`, por el mismo formulario).

**Decisión.** Un trigger `AFTER INSERT` en `public.sales` (`student_journey_paso_inicial` →
`student_journey_asignar_paso_inicial()`, migración `20261208140000`) escribe la fila de `student_journey_progress` con el
paso de slug `roleplay_inicio_llamada` de la misma subcuenta. `SECURITY DEFINER` porque el alta manual entra con la
sesión del usuario y el progreso solo es escribible por service-role (RLS RESTRICTIVE). Excluye reservas
(`payment_plans.method = 'reserva'`), no pisa filas existentes (`ON CONFLICT DO NOTHING`), deja `moved_by` NULL y solo
actúa en INSERT: mover a alguien a «Sin paso» sigue siendo definitivo. Una prueba lee la migración y falla si el slug del
trigger desaparece de `PASOS_SEMILLA`, que es la única forma de romperlo en silencio.

**Por qué así.** Repetir la asignación en las cuatro altas era duplicar la regla en cuatro sitios que ya difieren en todo
lo demás, y la quinta vía —la que aún no existe— se olvidaría. `sales` es el único sitio por el que pasan todas. Y el
alta manual no puede escribir el progreso desde el navegador: la política es RESTRICTIVE y service-role no está ahí.

**Alternativas consideradas.** (a) Una función de servidor que cada alta llame después de insertar: cubre tres de las
cuatro vías y deja fuera la del navegador salvo que se añada una ruta de API solo para esto. (b) Asignar «al vuelo» en
la lectura del journey (GET): haría imposible el estado «Sin paso» —la pantalla lo volvería a rellenar— y escribiría en
un GET. (c) Un default de columna: el paso depende de la subcuenta, no de la fila.

**Owner:** Buffy.

## 2026-12-08 — Incidencias fuera del camino feliz, y una venta cancelada no es un alumno

**Contexto.** El kanban enseñaba dos tarjetas de la misma persona. No era un fallo de render: tres personas tenían **dos
ventas de la misma compra**, una `cancelled` (a veces con el contrato firmado colgando) y otra `active` (con el cobro y
la comisión). La pantalla solo excluía reservas, así que pintaba las dos. Además el journey no tenía dónde poner a quien
deja de pagar o pide la devolución, y el paso inicial automático apuntaba al roleplay en vez de a la puerta de entrada.

**Decisión.** (1) La pantalla Alumnos excluye `sales.status = 'cancelled'` además de las reservas: una matrícula anulada
no es un alumno, y es el mismo criterio que Ventas → Pagos, que no cuenta ni la cancelada ni la reembolsada. (2) El
catálogo gana la categoría **Incidencias** con «Devoluciones» e «Impagos» al final del pipeline (`is_terminal` sigue
siendo solo de «Formación Finalizada»), en la semilla **y** en el catálogo de las subcuentas que ya tenían pasos: la
semilla solo siembra subcuentas vacías, así que sin el `INSERT` por subcuenta la categoría no habría llegado a las que
están en marcha. (3) El trigger de alta asigna **Onboarding**, el primer paso, en vez del roleplay.

**Por qué así.** Borrar las ventas canceladas habría sido lo rápido y lo peor: una de ellas sostiene el contrato firmado
y varias tienen histórico financiero colgando; esconderlas en la pantalla arregla el duplicado sin tocar dinero ni
papeles. Deduplicar por contacto tampoco: quien compra dos programas distintos en fechas distintas es dos matrículas
legítimas y una sola tarjeta escondería la segunda. Las incidencias van al final porque no son un avance del programa, y
en categoría propia para poder filtrarlas solas.

**Alternativas consideradas.** (a) Un paso único «Incidencia» con el motivo en notas: dos columnas se leen de un golpe y
no obligan a abrir la ficha. (b) Borrar los pasos al cerrar la incidencia: el histórico de `audit_logs` ya cuenta el
recorrido; el progreso guarda dónde está hoy.

**Owner:** Buffy.

## 2026-12-08 — El impago se mueve solo, y solo con la cuota marcada en mora

**Contexto.** Marcar una cuota en mora en Finanzas → Morosidad no cambiaba nada en el journey: había que acordarse de
mover a la alumna a «Impagos» a mano, en otra pantalla.

**Decisión.** Un trigger `AFTER INSERT OR UPDATE OF flagged_delinquent, status` en `sale_expected_installments`, con
`WHEN (flagged_delinquent AND status = 'overdue')`, mueve la venta al paso `impagos` de su subcuenta (migración
`20261208180000`). Excluye ventas canceladas y reservas; no reescribe si ya está en «Impagos»; `moved_by` NULL y una fila
de `audit_logs` con `origen: 'cuota_en_mora'`. Incluye el relleno de las morosas que ya existían.

**Por qué así.** El estado ya vive en la cuota, así que el disparador correcto es la cuota y no un cron que barra la
tabla cada hora: cero latencia, cero ejecuciones de más y una sola definición de «en mora». Se exige el flag **y**
`overdue` porque el cron de recordatorios marca `overdue` sin flag: una cuota vencida sin reclamar no es todavía una
incidencia. El trigger no devuelve a nadie al cobrar: no se guarda el paso de origen y adivinar a dónde volver (¿al
roleplay? ¿a formación finalizada?) sería inventarse el journey de cada persona; esa vuelta la decide el equipo, y queda
a mano si algún día hace falta (bastaría registrar el paso previo en `audit_logs` al entrar).

**Alternativas consideradas.** (a) Un cron de barrido: latencia y una copia más de la regla. (b) Mover desde la ruta
`payments/mark`: solo cubre el camino manual y deja fuera cualquier otro escritor del flag. (c) Devolver al paso anterior
al cobrar: necesita guardar el origen y decidir el destino cuando el origen ya no existe (paso borrado o journey
reordenado).

**Owner:** Buffy.

---

## 2026-12-10 — La segunda responsabilidad va en una capacidad por persona, no en un segundo rol

**Decisión:** quien tiene un rol funcional de ventas (p. ej. `closer`) y además hace el seguimiento de alumnos conserva
su rol y recibe una capacidad explícita, `users.also_csm` (Ajustes → Usuarios). Esa capacidad suma las pantallas de
alumnos —menú, búsqueda, guard de pantalla y las rutas de seguimiento— y, en la base, una rama de lectura en
`sales_select_scope` y `contacts_select_scope` a través del helper `is_student_staff()`. No crea un segundo rol.

**Por qué:** `users.role_id` es único por identidad y el modelo entero (permisos, RLS, comisiones, atribución) razona
con un solo rol. Un segundo rol obliga a decidir cuál manda en cada comprobación, y la que se olvide abre o cierra de
más. Una capacidad booleana que solo amplía no puede escalar nada por sí sola: la escritura sigue en las políticas que
ya existían y la capacidad la cambia únicamente quien administra al usuario.

**Alternativas consideradas:** (a) cambiar el rol a `csm` — pierde las pantallas de ventas y sus métricas; (b) tabla de
roles múltiples — rehacer cada comprobación de rol del repo y las políticas RLS; (c) `page_overrides` a mano — funciona
para el menú, pero no da lectura en `sales`: la pantalla seguiría vacía.

**Owner:** Buffy.

---

## 2026-12-22 — Fathom: evidencia fuerte para marcar asistencia, cola limpia sin `no_show`

**Decisión:** una reunión de Fathom solo marca `show` con evidencia fuerte (identificador estable, correo externo con contacto único, una única cita a 15 minutos o menos, ninguna otra cita del contacto en 90 minutos y cita sin otra reunión importada); cualquier duda va a revisión humana y la ausencia de reunión nunca escribe `no_show`. Las reuniones sin invitado externo (dominios internos derivados de los usuarios del tenant) se omiten antes de encolar. La cola existente se limpia con `status = 'descartada'`, `resolved_by` y `resolved_at`, nunca con `DELETE`. Si el correo coincide con el único contacto y su única cita, la hora de la reunión en Fathom es la válida aunque la cita esté a horas de distancia: los closers reprograman en Google Calendar y la app puede no reflejarlo; esas filas se mantienen pendientes y justificadas para resolución manual.

**Por qué:** el sync anterior usaba el primer invitado cuando no había externo y llenó la cola de 209 ruido interno; además, emparejar por cercanía o escribir en varias citas duplicaba llamadas y estampaba identificadores falsos. En producción la limpieza descartó 204 filas (189 internas, 15 externas sin contacto), dejó 5 externas lejanas justificadas y verificó 0 citas modificadas y 0 `no_show` nuevos. Lo cambiaría: que negocio deje de usar Google Calendar para reprogramar o que aparezca un cliente legítimo usando el dominio interno.

**Alternativas consideradas:** (a) borrar filas de la cola — destruye auditoría y no es reversible; (b) emparejar automáticamente por cercanía o por la reunión más próxima — corrompe atribución; (c) descartar las 5 externas lejanas — negocio confirmó que son reprogramaciones válidas; (d) marcar `no_show` cuando no hay reunión — una conexión caída no prueba inasistencia.

**Owner:** Alex (decisión de negocio), Buffy (implementación y limpieza).

---

## 2026-12-23 — Funciones trigger del journey: `EXECUTE` revocado aunque no sean invocables

**Decisión:** `student_journey_asignar_paso_inicial()` y `student_journey_mover_a_impagos()` pasan a tener `EXECUTE` solo para `postgres` y `service_role` (migración `20261223010000`, `REVOKE ALL … FROM PUBLIC, anon, authenticated`).

**Por qué:** son `SECURITY DEFINER` y heredaban el `EXECUTE` por defecto, así que el advisor `anon_security_definer_function_executable` las marcaba como ejecutables por `anon`. Probado en producción el 23-dic: no eran invocables (llamada SQL directa con rol `anon` → `0A000: trigger functions can only be called as triggers`; `POST /rest/v1/rpc/<nombre>` con clave anon → 404 PGRST202; no aparecen en el OpenAPI de PostgREST). Pero el permiso no hacía falta, el resto de funciones trigger `SECURITY DEFINER` del repo ya lo tenían revocado (`guard_reservation_refund`, `proteger_campos_factura_comision`) y el advisor no distingue entre función trigger y RPC. El permiso `EXECUTE` se comprueba al crear el trigger, no al dispararlo: los dos triggers siguen vivos y probados. Qué lo cambiaría: si alguna vez una de estas funciones tuviera que llamarse directamente por RPC (hoy no).

**Alternativas consideradas:** (1) no tocar nada y justificar con la prueba — descartada: deja dos avisos permanentes en el advisor y el permiso sobrante; (2) cambiar a `SECURITY INVOKER` — descartada: rompe la escritura del progreso desde el alta manual con RLS RESTRICTIVE; (3) revocar solo a `anon` — descartada: `authenticated` tampoco necesita `EXECUTE` y también sale en el advisor.

**Owner:** Buffy (decide y aplica).
