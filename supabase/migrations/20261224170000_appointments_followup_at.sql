-- ESTADO: APLICADA en producción el 2026-12-24, registrada en schema_migrations con esta versión.
-- Ensayo revertido antes de aplicar: una columna nueva sin valores, RLS y políticas intactas.
--
-- Cuándo toca volver a hablar con la persona de esa cita. Vacío = sin fecha puesta. La escribe solo la ruta
-- appointments/followup-at; la leen el tablero de Seguimiento y la campana (siempre por subcuenta y fecha).
--
-- Marcha atrás (pierde las fechas puestas): ALTER TABLE public.appointments DROP COLUMN followup_at;

ALTER TABLE public.appointments ADD COLUMN followup_at timestamptz;

CREATE INDEX idx_appointments_followup_at ON public.appointments (tenant_id, followup_at)
  WHERE followup_at IS NOT NULL;
