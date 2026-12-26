-- ─────────────────────────────────────────────────────────────────────────────
-- 'omitida' en integration_sync_runs: la subcuenta no entró en el turno del cron por falta de
-- tiempo (reparto por turnos, CB-5). No es un fallo —va primera en la pasada siguiente— pero
-- deja registro para que Salud de datos y el historial no digan «nunca ejecutada» o «atrasada»
-- cuando en realidad el cron la dejó fuera a propósito.
--
-- Las lecturas de última ejecución (lastRunsByJob, historialPorJob, ultimasEjecuciones) ignoran
-- las filas 'omitida': no son pasadas hechas.
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.integration_sync_runs DROP CONSTRAINT IF EXISTS integration_sync_runs_status_check;
ALTER TABLE public.integration_sync_runs
  ADD CONSTRAINT integration_sync_runs_status_check
  CHECK (status = ANY (ARRAY['running'::text, 'ok'::text, 'error'::text, 'timeout'::text, 'omitida'::text]));
