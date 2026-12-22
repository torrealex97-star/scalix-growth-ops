# Plan Fathom: emparejador seguro y limpieza de la cola

**Cuándo cargarlo:** antes de tocar `lib/fathom/*`, `fathom_match_review`, el sync de Fathom o la cola de revisión.

**Estado:** plan completo y desplegado. Fases 1–5 ejecutadas el 2026-12-22. PR #892 (tipos y registro RLS) fusionado; PR #890 (código Fathom, `874d651b`) fusionado y desplegado (`dpl_FwQEMwz3oYfFjmbjCaZ5EddgZG7K`, `READY`, alias `app.scalixsystems.com`, `/` 200); PR #891 (plan y relevo) cerrado. Datos de producción: 204 filas descartadas, 5 externas lejanas justificadas y pendientes, 0 citas cambiadas.

**Objetivo:** marcar asistencia solo con evidencia fuerte, mandar las dudas a revisión humana, dejar el resto sin resolver sin marcar `no_show` y sacar de la cola el ruido que nunca se podrá atribuir.

**Fuera de alcance:** inventar citas, borrar filas de la cola, escribir `no_show` por ausencia de reunión o aplicar cambios en producción sin aprobación explícita.

## Evidencia de partida (solo lectura)

- Cola de revisión: **209 pendientes**, todas `sin_candidatos`.
- Candidatos dentro de 90 minutos: **0**. Identificadores de reunión ya estampados en citas: **0**.
- **189** filas usan correo del dominio de la empresa: 64 son el correo exacto de un usuario del equipo y 125 comparten dominio sin usuario actual. Son reuniones internas o sin invitado externo real.
- **15** filas tienen correo externo sin contacto en el CRM.
- **5** filas tienen correo externo y contacto, pero la única cita está a 5,5–24,5 h (fuera de la ventana).
- Emparejables sin riesgo con la regla actual: **0**.
- Causa del ruido: la ingesta usa el primer invitado cuando no encuentra uno externo (`invitees.find(is_external) || invitees[0]`).

## Prioridades

- **P0:** bloquea escrituras o decisiones sobre citas. Debe estar cerrado antes de limpiar la cola o desplegar.
- **P1:** necesario para dejar la cola vacía o con casos realmente revisables.
- **P2:** mejora operativa y de seguimiento; no bloquea el cierre.

## División en sesiones pequeñas

Cada sesión se hace de una sentada: implementar, ejecutar pruebas, revisar el código, revisar visualmente si hay UI, corregir y dejar el criterio de avance cumplido.

| Sesión | Fase | Parte | Revisión | Criterio para avanzar |
| ------ | ----- | ----- | -------- | --------------------- |
| 0.1 | 0 | Foto de la cola, criterio de evidencia y registro de auditoría | Datos (solo lectura) | Baseline y reglas aceptadas |
| 1.1 | 1 | Matcher puro: ventanas, evidencia fuerte y dudas | Código + pruebas | Pruebas del matcher en verde |
| 1.2 | 1 | Ingesta y reintento: contacto canónico, `show` solo fuerte, `status` nulo y comprobación de 0 filas | Código + pruebas | Pruebas de Fathom y métricas en verde |
| 1.3 | 1 | Revisión final de la fase, regresión y gate local | Código + gate | Sin escrituras de `no_show` y gate en verde o bloqueo documentado |
| 2.1 | 2 | Dominios internos canónicos por usuarios del tenant | Código | Lista derivada de datos, sin hardcode |
| 2.2 | 2 | Invitado externo obligatorio, omisión y contadores del sync | Código + pruebas | Pruebas de reunión interna/externa en verde |
| 2.3 | 2 | Verificación de no afectar citas ni transcripciones existentes | Código + datos | Cierre de Fase 2 documentado |
| 3.1 | 3 | Dry-run de las 209 filas y clasificación por categoría — hecha 2026-12-22 | Datos | Conteos que cuadran con el baseline |
| 3.2 | 3 | Descarte idempotente de 189 internas y 15 sin contacto — hecha 2026-12-22 | Datos + auditoría | `status = 'descartada'`, sin `DELETE`, 0 citas tocadas |
| 3.3 | 3 | Revisión manual de las 5 externas lejanas — hecha 2026-12-22 | Datos + pantalla | Cada una justificada o descartada |
| 3.4 | 3 | Verificación posterior de la cola — hecha 2026-12-22 | Datos | Pendientes esperados y 0 `no_show` |
| 4.1 | 4 | Reintento actualiza candidatos y motivo cuando pasa a `ambigua` — hecha 2026-12-22 | Código + pruebas | Prueba de regresión en verde |
| 4.2 | 4 | Revisión visual de la pantalla de cola: motivo, candidatos y descartar — hecha 2026-12-22 | Visual + código | Captura revisada y sin preselección automática |
| 4.3 | 4 | Medición de cobertura mensual antes/después — hecha 2026-12-22 | Datos | Cifras anotadas en el relevo |
| 5.1 | 5 | Gate local final (`quality`, `build`, dead-code si aplica) — hecha 2026-12-22 | Código + gate | Verde o bloqueo ajeno reproducido |
| 5.2 | 5 | Documentación, despliegue verificado y cierre de rama/PR — hecha 2026-12-22 | Datos + despliegue | Relevo actualizado y cierre explícito |

## Fase 0 — Línea base y salvaguardas (P0)

- [ ] Repetir la foto de la cola y guardar los agregados (pendientes por motivo, dominio interno/externo, contactos y citas cercanas) sin copiar correos ni nombres.
- [ ] Confirmar que ningún cambio de esta unidad toca el checkout principal ni datos de producción sin aprobación.
- [ ] Fijar el criterio de evidencia fuerte: identificador estable de Fathom, email externo, una única cita dentro de 15 minutos, ninguna otra cita del contacto dentro de 90 minutos y cita sin otra reunión importada.
- [ ] Definir el registro de auditoría de la limpieza: ids de filas, categoría, fecha y responsable; sin PII en documentos del repo.

**Cierre de fase:** baseline medido y reglas de seguridad aceptadas por el equipo.

## Fase 1 — Emparejador de evidencia fuerte (P0)

La lógica está preparada en el PR #890 (rama `fix/fathom-sync-closers`); esta rama solo documenta el plan.

- [ ] Fusionar o portar el matcher con ventana fuerte de 15 minutos y ventana de candidatos de 90 minutos.
- [x] Mantener `ya_importada` como primera comprobación y rechazar reuniones sin identificador, hora o email; si el identificador ya está en varias citas, mandar a revisión.
- [x] Enviar a `ambigua` los casos con varias citas, candidata única fuera de 15 minutos o cita ya ocupada, conservando todos los `candidateIds` y un motivo legible.
- [x] Devolver `sin_candidatos` cuando no haya a qué vincular; no tocar el estado de ninguna cita.
- [x] Verificar que la ingesta solo escribe `status = 'show'` en emparejamientos fuertes y solo sobre estados sin resolver, incluido `status` nulo; nunca escribe `no_show`.
- [x] Usar el helper canónico de contacto por correo en todos los caminos de emparejamiento y comprobar que la cita se actualizó antes de marcar asistencia o cerrar la cola.
- [x] Añadir o ajustar pruebas de regresión para borde de 15 minutos, 16 minutos, 90 minutos, múltiples candidatos, cita ocupada, identificador duplicado y ausencia de `no_show`.
- [ ] Pasar por alto las reuniones de dominio interno antes de encolarlas (se implementa en Fase 2); no confundir reunión interna con cita de cliente.

**Cierre de fase:** pruebas de Fathom y métricas en verde, sin escrituras de `no_show` y con la regla aplicada en todos los caminos de emparejamiento. No hay cambio visual en esta fase.

**Avance del 2026-12-22:** sesiones 1.1–1.3 ejecutadas en el PR #890. Comprobado: 76/76 pruebas enfocadas, 791/791 métricas, `lint`, `format:check`, `typecheck` y `build` en verde. `npm test`: 3571/3572; el único fallo es la deriva de tipos ajena del esquema vivo. Queda fusionar el PR #890 con CI verde y verificar el despliegue si aplica; la revisión visual no aplica porque esta fase no cambia UI.

## Fase 2 — Cortar el ruido interno en la ingesta (P0)

- [x] Decidir la lista canónica de dominios internos (por usuarios del tenant, no escrita a mano).
- [x] Cambiar la extracción de invitado para no usar `invitees[0]` como sustituto de un invitado externo.
- [x] Si no hay invitado externo o el correo es interno, no crear una fila en `fathom_match_review`; registrar el resultado como omitido en los contadores del sync.
- [x] Añadir pruebas: reunión solo interna se omite, reunión con externo + interno elige al externo, reunión sin invitados no entra en la cola.
- [x] Verificar que el cambio no altera las citas ni la transcripción de reuniones ya importadas.

**Cierre de fase:** un sync de prueba no añade filas internas a la cola y los contadores del sync explican cuántas se omitieron.

**Avance del 2026-12-22:** sesiones 2.1–2.3 ejecutadas en el PR #890. Los dominios internos se cargan de los usuarios del tenant y se pasan una vez por sync; sin invitado externo la ingesta devuelve `omitida: true` antes de buscar candidatos o escribir. `omitidas` queda en el resumen del sync y en el historial del cron. Pruebas enfocadas: 83/83; métricas: 791/791; `lint`, `format:check`, `typecheck` y `build` en verde. `npm test`: 3578/3579; único fallo por deriva de tipos ajena. No hay cambio visual en esta fase.

## Fase 3 — Limpiar las 209 pendientes actuales (P1)

Orden propuesto, con dry-run y aprobación antes de escribir:

- [x] **Descartar 189 filas de dominio interno:** 64 con usuario exacto y 125 del mismo dominio sin usuario actual. Motivo de auditoría: reunión interna o sin invitado externo.
- [x] **Descartar 15 filas externas sin contacto:** no hay contacto en el CRM al que atribuir la reunión.
- [x] **Revisar a mano las 5 externas con contacto y cita lejana:** no emparejar automáticamente. Solo mantenerlas si una persona confirma que hubo reprogramación; si no, descartarlas.
- [x] Ejecutar la limpieza con una operación idempotente que use `status = 'descartada'`, `resolved_by` y `resolved_at`; nunca `DELETE`.
- [x] Verificar antes y después: pendientes 209 → 5 (solo las 5 en revisión manual); 0 citas modificadas; 0 `no_show` escritos.
- [x] Guardar el resumen de la ejecución (conteos por categoría, sin emails ni nombres). El detalle por id y el responsable quedaron fuera del repo, en `/tmp/fathom-limpieza-3.2-auditoria.json`.
- [x] **Verificación final (sesión 3.4):** cola 204 `descartada` + 5 `pendiente`, 0 `resuelta`; las 204 descartadas tienen responsable y fecha; las 5 pendientes tienen correo coincidente, un único contacto y una única cita, sin la reunión estampada; huella de citas idéntica a la de 3.2 (1.035 citas, 112 `no_show`, 438 `show`).

**Avance del 2026-12-22 (sesión 3.1, solo lectura):** 209 pendientes, todas `sin_candidatos`. Clasificación: 64 correo exacto de usuario del equipo, 125 mismo dominio interno sin usuario actual, 15 externas sin contacto, 5 externas con contacto y una cita lejana (5,5–24,5 h). Emparejables por evidencia fuerte: 0. `fathom_meeting_id` ya estampado en citas: 0. Candidatos dentro de 90 min: 0. Filas con `candidate_appointment_ids`: 0. Tenants con pendientes: 1. Los conteos cuadran con el baseline. No se escribió nada en producción.

**Avance del 2026-12-22 (sesiones 3.1–3.2):** dry-run de solo lectura con conteos que cuadran con el baseline (ver arriba). Descarte aprobado y ejecutado en una transacción: 204 filas (`status = 'descartada'`, `resolved_by`, `resolved_at`), repartidas en 64 internas exactas, 125 mismo dominio sin usuario y 15 externas sin contacto. Verificación antes/después: cola 209 pendientes → 204 descartadas + 5 pendientes; 0 filas `resuelta`; 0 `DELETE`; huella completa de `appointments` idéntica (1.035 citas, 112 `no_show`, 438 `show`, mismo md5); 204 descartadas con responsable y fecha, 0 con cita resuelta. Las 5 pendientes son externas con contacto y una cita a 5,5–24,5 h; quedan para revisión manual (sesión 3.3).

**Avance del 2026-12-22 (sesiones 3.3–3.4):** las 5 externas lejanas tienen correo coincidente con el contacto, un único contacto y una única cita. Negocio confirma que los closers reprograman en Google Calendar y no en la app, así que la llamada vale a la hora grabada en Fathom: se mantienen pendientes y justificadas para resolución manual, sin descartarlas. Dos de las citas ya tienen otra reunión de Fathom importada, así que esas filas no se pueden asignar sin pisar la reunión existente. Verificación final: 204 descartadas (todas con responsable y fecha, ninguna con cita resuelta) + 5 pendientes justificadas + 0 resueltas; huella de citas idéntica a la de 3.2; 0 `no_show` escritos.

**Cierre de fase:** cola sin filas que se puedan emparejar por evidencia fuerte y con cada fila descartada o justificada.

## Fase 4 — Operación de la cola y reintentos (P1)

- [x] Revisar que `fathom-revision/reintentar` use exactamente el mismo matcher y solo cierre casos `match` o `ya_importada`.
- [x] Al reintentar, actualizar también `candidate_appointment_ids` y `reason` cuando el caso pase de `sin_candidatos` a `ambigua`; no dejar al revisor sin candidatos visibles.
- [x] Confirmar que el reintento marca `show` solo tras un `match` fuerte y solo sobre citas sin resolver.
- [x] Añadir una prueba de regresión para ese reintento y para el caso de cita ocupada.
- [x] Revisar visualmente la pantalla de revisión: motivo, candidatos y acción de descartar sin preselección automática.
- [x] Medir la cobertura mensual antes y después de la limpieza y documentar la cifra en el relevo.

**Avance del 2026-12-22 (sesiones 4.1–4.3):** el reintento actualiza `candidate_appointment_ids`, `reason_kind` y `reason` en los casos que siguen `ambigua` o `sin_candidatos`, comprueba el error de la lectura de citas, registra `resolved_by` al cerrar y solo marca `show` tras `match` fuerte (prueba de regresión en `tests/fathom-reintento.test.mjs`; 91/91 pruebas enfocadas, `typecheck`, `lint` y formato en verde). Revisión visual de la pantalla de cola con 5 pendientes reales y con una respuesta simulada de dos candidatos: sin preselección (0 radios marcados al abrir), botón de asignar deshabilitado hasta elegir, motivo visible, aviso de cita ocupada, descartar visible y sin desbordamiento horizontal. Cobertura mensual medida (solo lectura, últimos 12 meses): 201 de 984 citas pasadas con reunión de Fathom (20 %); por mes entre 10 % y 33 %; cobertura baja en todos los meses. Cola tras la limpieza: 5 pendientes justificadas, 204 descartadas, 0 resueltas.

**Cierre de fase:** reintento y pantalla usan la misma regla; no hay caminos alternativos que puedan marcar asistencia con evidencia débil.

## Fase 5 — Verificación, documentación y cierre (P0)

- [x] Ejecutar `npm run quality` y `npm run build` en la rama final; si `quality` falla por deriva de tipos ajena, registrar el fallo exacto y no ocultarlo.
- [x] Verificar en producción el deployment con `readyState: READY`, `readySubstate: PROMOTED` y el mismo SHA de `main` solo cuando el cambio se despliegue.
- [x] Actualizar `docs/ACTIVE_HANDOFF.md`, `docs/decisions/log.md` y el ledger si aparece un hallazgo nuevo; sin duplicar estado entre documentos.
- [x] Cerrar la rama y el PR; si no se puede fusionar, dejar la rama activa con commit, push y bloqueo escrito.

**Avance del 2026-12-22 (sesión 5.1):** `build` en verde; `format:check`, `lint` y `typecheck` en verde; 791/791 métricas; `npm run quality` 3580/3581 y CI del PR #890 en rojo por el fallo ajeno del test 1515 (`lib/types/database-generated.ts` sin `StudentFormationMilestones`, `StudentFormations`, `StudentHubResources` ni `StudentOutreachLog`). Resuelto en el PR #892, que regeneró los tipos y registró las 4 tablas en `tests/fixtures/tablas-con-subcuenta.json` tras verificar en producción su RLS activa, `tenant_id` NOT NULL y política `*_tenant_isolation` RESTRICTIVE. **Sesión 5.2:** CI de #892 y #890 en verde; ambos fusionados a `main`; deployment de producción `dpl_FwQEMwz3oYfFjmbjCaZ5EddgZG7K` con `readyState: READY`, alias `app.scalixsystems.com`, SHA `874d651b` y `/` 200 (la herramienta MCP no expone `readySubstate`; el alias asignado confirma la promoción). Relevo y log de decisiones actualizados; #891 cerrado con este plan.

**Cierre de fase:** gate local en verde o bloqueo ajeno documentado, despliegue verificado si aplica y relevo actualizado.

## Criterios de cierre globales

- [ ] 0 reuniones pendientes con evidencia fuerte sin emparejar.
- [ ] 0 emparejamientos automáticos fuera de la ventana de 15 minutos.
- [ ] 0 filas nuevas de dominio interno en la cola tras un sync de prueba.
- [ ] 0 escrituras de `no_show` por parte de Fathom.
- [ ] 209 filas iniciales clasificadas: 0 emparejadas sin riesgo, 204 descartadas y 5 revisadas o descartadas con motivo.
- [ ] Pruebas de Fathom, métricas, lint, format, typecheck y build en verde; `npm run quality` en verde o bloqueo ajeno reproducido y documentado.
- [ ] Sin PII ni credenciales en commits, documentos ni mensajes.

## Riesgos y decisiones abiertas

- **Umbral de 15 minutos:** reduce falsos positivos y aumenta la revisión humana; validar con una muestra antes de ampliar.
- **Dominio interno:** confirmar que no existe un cliente legítimo usando el mismo dominio antes de descartar.
- **5 casos externos lejanos:** solo una persona puede decidir si son reprogramaciones; el matcher no debe relajar la regla para cubrirlos.
- **Deriva de tipos en `main`:** puede bloquear el gate; no mezclar su arreglo con este plan.
