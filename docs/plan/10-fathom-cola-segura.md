# Plan Fathom: emparejador seguro y limpieza de la cola

**Cuándo cargarlo:** antes de tocar `lib/fathom/*`, `fathom_match_review`, el sync de Fathom o la cola de revisión.

**Estado:** plan propuesto. Evidencia medida en solo lectura el 2026-12-22.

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

## Fase 0 — Línea base y salvaguardas (P0)

- [ ] Repetir la foto de la cola y guardar los agregados (pendientes por motivo, dominio interno/externo, contactos y citas cercanas) sin copiar correos ni nombres.
- [ ] Confirmar que ningún cambio de esta unidad toca el checkout principal ni datos de producción sin aprobación.
- [ ] Fijar el criterio de evidencia fuerte: identificador estable de Fathom, email externo, una única cita dentro de 15 minutos, ninguna otra cita del contacto dentro de 90 minutos y cita sin otra reunión importada.
- [ ] Definir el registro de auditoría de la limpieza: ids de filas, categoría, fecha y responsable; sin PII en documentos del repo.

**Cierre de fase:** baseline medido y reglas de seguridad aceptadas por el equipo.

## Fase 1 — Emparejador de evidencia fuerte (P0)

La lógica está preparada en el PR #890 (rama `fix/fathom-sync-closers`); esta rama solo documenta el plan.

- [ ] Fusionar o portar el matcher con ventana fuerte de 15 minutos y ventana de candidatos de 90 minutos.
- [ ] Mantener `ya_importada` como primera comprobación y rechazar reuniones sin identificador, hora o email.
- [ ] Enviar a `ambigua` los casos con varias citas, candidata única fuera de 15 minutos o cita ya ocupada, conservando todos los `candidateIds` y un motivo legible.
- [ ] Devolver `sin_candidatos` cuando no haya a qué vincular; no tocar el estado de ninguna cita.
- [ ] Verificar que la ingesta solo escribe `status = 'show'` en emparejamientos fuertes y solo sobre estados sin resolver; nunca escribe `no_show`.
- [ ] Añadir o ajustar pruebas de regresión para borde de 15 minutos, 16 minutos, 90 minutos, múltiples candidatos, cita ocupada y ausencia de `no_show`.
- [ ] Pasar por alto las reuniones de dominio interno antes de encolarlas (se implementa en Fase 2); no confundir reunión interna con cita de cliente.

**Cierre de fase:** pruebas de Fathom y métricas en verde, sin escrituras de `no_show` y con la regla aplicada en todos los caminos de emparejamiento.

## Fase 2 — Cortar el ruido interno en la ingesta (P0)

- [ ] Decidir la lista canónica de dominios internos (por usuarios del tenant, no escrita a mano).
- [ ] Cambiar la extracción de invitado para no usar `invitees[0]` como sustituto de un invitado externo.
- [ ] Si no hay invitado externo o el correo es interno, no crear una fila en `fathom_match_review`; registrar el resultado como omitido en los contadores del sync.
- [ ] Añadir pruebas: reunión solo interna se omite, reunión con externo + interno elige al externo, reunión sin invitados no entra en la cola.
- [ ] Verificar que el cambio no altera las citas ni la transcripción de reuniones ya importadas.

**Cierre de fase:** un sync de prueba no añade filas internas a la cola y los contadores del sync explican cuántas se omitieron.

## Fase 3 — Limpiar las 209 pendientes actuales (P1)

Orden propuesto, con dry-run y aprobación antes de escribir:

- [ ] **Descartar 189 filas de dominio interno:** 64 con usuario exacto y 125 del mismo dominio sin usuario actual. Motivo de auditoría: reunión interna o sin invitado externo.
- [ ] **Descartar 15 filas externas sin contacto:** no hay contacto en el CRM al que atribuir la reunión.
- [ ] **Revisar a mano las 5 externas con contacto y cita lejana:** no emparejar automáticamente. Solo mantenerlas si una persona confirma que hubo reprogramación; si no, descartarlas.
- [ ] Ejecutar la limpieza con una operación idempotente que use `status = 'descartada'`, `resolved_by` y `resolved_at`; nunca `DELETE`.
- [ ] Verificar antes y después: pendientes 209 → 0 o solo las 5 en revisión manual; 0 citas modificadas; 0 `no_show` escritos.
- [ ] Guardar el resumen de la ejecución (conteos por categoría, sin emails ni nombres).

**Cierre de fase:** cola sin filas que se puedan emparejar por evidencia fuerte y con cada fila descartada o justificada.

## Fase 4 — Operación de la cola y reintentos (P1)

- [ ] Revisar que `fathom-revision/reintentar` use exactamente el mismo matcher y solo cierre casos `match` o `ya_importada`.
- [ ] Al reintentar, actualizar también `candidate_appointment_ids` y `reason` cuando el caso pase de `sin_candidatos` a `ambigua`; no dejar al revisor sin candidatos visibles.
- [ ] Confirmar que el reintento marca `show` solo tras un `match` fuerte y solo sobre citas sin resolver.
- [ ] Añadir una prueba de regresión para ese reintento y para el caso de cita ocupada.
- [ ] Revisar en la pantalla de revisión que el revisor ve el motivo, los candidatos y la acción de descartar sin preselección automática.
- [ ] Medir la cobertura mensual antes y después de la limpieza y documentar la cifra en el relevo.

**Cierre de fase:** reintento y pantalla usan la misma regla; no hay caminos alternativos que puedan marcar asistencia con evidencia débil.

## Fase 5 — Verificación, documentación y cierre (P0)

- [ ] Ejecutar `npm run quality` y `npm run build` en la rama final; si `quality` falla por deriva de tipos ajena, registrar el fallo exacto y no ocultarlo.
- [ ] Verificar en producción el deployment con `readyState: READY`, `readySubstate: PROMOTED` y el mismo SHA de `main` solo cuando el cambio se despliegue.
- [ ] Actualizar `docs/ACTIVE_HANDOFF.md`, `docs/decisions/log.md` y el ledger si aparece un hallazgo nuevo; sin duplicar estado entre documentos.
- [ ] Cerrar la rama y el PR; si no se puede fusionar, dejar la rama activa con commit, push y bloqueo escrito.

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
