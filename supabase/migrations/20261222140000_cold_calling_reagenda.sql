-- Cold calling CC-3 — Reagenda con trazabilidad (22-dic-2026). Idempotente.
--
-- La reagenda sigue siendo la canónica de citas (`appointments/reschedule`). Aquí solo se añade lo
-- que la base garantiza en UNA transacción: guardar fecha y estado anteriores y nuevos en
-- `audit_logs`, resetear la confirmación de cold calling del lead y persistir el pendiente de
-- cancelación del evento Calendly anterior ANTES de intentar cancelarlo (el cron diario reintenta
-- si falla). Nada de esto duplica filas de `appointments`.

BEGIN;

ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS rescheduled_from_datetime TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rescheduled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rescheduled_by UUID REFERENCES public.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_appointments_rescheduled_by
  ON public.appointments (rescheduled_by);

-- La reagenda reinicia la confirmación (confirmed_at pasa a NULL). Eso no es un cambio de estado
-- manual: no debe quedar bloqueado por una captura pendiente de subir del lead.
CREATE OR REPLACE FUNCTION public.cold_calling_evidencia_pendiente_bloquea()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF NEW.confirmed_at IS NULL AND OLD.confirmed_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM public.cold_calling_evidences e
    WHERE e.tenant_id = NEW.tenant_id
      AND e.assignment_id = NEW.id
      AND e.status = 'pendiente'
  ) THEN
    RAISE EXCEPTION 'Hay una captura de llamada pendiente de subir. Complétala o quítala antes de cambiar el estado.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.cold_calling_evidencia_pendiente_bloquea() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.registrar_reagenda_cita(
  p_tenant_id UUID,
  p_appointment_id UUID,
  p_actor_id UUID,
  p_nueva_fecha TIMESTAMPTZ,
  p_nueva_duracion INT,
  p_nuevo_closer UUID,
  p_external_id TEXT,
  p_calendly_event_uuid TEXT,
  p_reschedule_url TEXT,
  p_limpiar_meeting BOOLEAN,
  p_cleanup_pending BOOLEAN,
  p_cleanup_event_uuid TEXT,
  p_old_fecha TIMESTAMPTZ,
  p_old_estado TEXT
) RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_old public.appointments%ROWTYPE;
  v_ahora TIMESTAMPTZ := now();
BEGIN
  SELECT * INTO v_old
    FROM public.appointments
   WHERE id = p_appointment_id
     AND tenant_id = p_tenant_id
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- Condición de concurrencia: si otra persona ya movió o está cancelando la cita, no se pisa.
  IF v_old.appointment_datetime IS DISTINCT FROM p_old_fecha
     OR v_old.status IS DISTINCT FROM p_old_estado
     OR COALESCE(v_old.calendly_cleanup_pending, false) THEN
    RETURN NULL;
  END IF;

  UPDATE public.appointments
     SET appointment_datetime = p_nueva_fecha,
         duration_minutes = COALESCE(p_nueva_duracion, duration_minutes),
         closer_id = COALESCE(p_nuevo_closer, closer_id),
         external_id = COALESCE(p_external_id, external_id),
         calendly_event_uuid = COALESCE(p_calendly_event_uuid, calendly_event_uuid),
         reschedule_url = COALESCE(p_reschedule_url, reschedule_url),
         meeting_url = CASE WHEN p_limpiar_meeting THEN NULL ELSE meeting_url END,
         status = 'scheduled',
         rescheduled_from_status = v_old.status,
         rescheduled_from_datetime = v_old.appointment_datetime,
         rescheduled_at = v_ahora,
         rescheduled_by = p_actor_id,
         calendly_cleanup_pending = COALESCE(p_cleanup_pending, false),
         calendly_cleanup_event_uuid = p_cleanup_event_uuid
   WHERE id = p_appointment_id
     AND tenant_id = p_tenant_id;

  INSERT INTO public.audit_logs (
    tenant_id, actor_user_id, entity_type, entity_id, action, old_values, new_values
  ) VALUES (
    p_tenant_id,
    p_actor_id,
    'appointment',
    p_appointment_id::text,
    'reschedule',
    jsonb_build_object(
      'appointment_datetime', v_old.appointment_datetime,
      'status', v_old.status,
      'duration_minutes', v_old.duration_minutes,
      'closer_id', v_old.closer_id
    ),
    jsonb_build_object(
      'appointment_datetime', p_nueva_fecha,
      'status', 'scheduled',
      'duration_minutes', COALESCE(p_nueva_duracion, v_old.duration_minutes),
      'closer_id', COALESCE(p_nuevo_closer, v_old.closer_id),
      'calendly_cleanup_pending', COALESCE(p_cleanup_pending, false)
    )
  );

  -- Resetear la confirmación de cold calling del lead: lo que confirmó era la cita anterior.
  WITH reiniciadas AS (
    UPDATE public.cold_calling_assignments a
       SET confirmed_at = NULL,
           status = CASE WHEN a.status = 'confirmado' THEN 'llamado' ELSE a.status END,
           updated_at = v_ahora
     WHERE a.tenant_id = p_tenant_id
       AND a.contact_id = v_old.contact_id
       AND (a.confirmed_at IS NOT NULL OR a.status = 'confirmado')
     RETURNING a.id, a.launch_id, a.contact_id, a.caller_id, a.status
  )
  INSERT INTO public.cold_calling_events (
    tenant_id, assignment_id, launch_id, contact_id, caller_id, actor_id, tipo, status, nota
  )
  SELECT p_tenant_id, r.id, r.launch_id, r.contact_id, r.caller_id, p_actor_id,
         'estado', r.status, 'Cita reagendada: se reinicia la confirmación'
    FROM reiniciadas r;

  RETURN p_appointment_id;
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_reagenda_cita(
  UUID, UUID, UUID, TIMESTAMPTZ, INT, UUID, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TIMESTAMPTZ, TEXT
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.registrar_reagenda_cita(
  UUID, UUID, UUID, TIMESTAMPTZ, INT, UUID, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN, TEXT, TIMESTAMPTZ, TEXT
) TO service_role;

COMMIT;
