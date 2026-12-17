-- ESTADO: APLICADA en producción el 2026-12-07 (dry-run BEGIN … ROLLBACK previo; registrada en
-- supabase_migrations.schema_migrations con esta misma versión).
--
-- Índice de la FK `student_journey_progress.sale_id` (7-dic-2026). Lo pidió el advisor, no la intuición: al aplicar
-- 20261207120000 el recuento de `unindexed_foreign_keys` marcó la FK nueva
-- (`student_journey_progress_sale_id_fkey`) porque la clave primaria es (tenant_id, sale_id) y NO empieza por
-- `sale_id`. Sin este índice, borrar una venta recorre la tabla de progreso entera para comprobar la FK.
--
-- Las otras dos FK de las tablas nuevas ya están cubiertas y no se duplican aquí:
--   · (tenant_id, step_id) → índice `student_journey_progress_step_idx` (migración anterior)
--   · (moved_by)          → índice parcial `student_journey_progress_moved_by_idx`
--
-- Aditivo e idempotente. Marcha atrás: DROP INDEX public.student_journey_progress_sale_idx;

CREATE INDEX IF NOT EXISTS student_journey_progress_sale_idx
  ON public.student_journey_progress (sale_id);
