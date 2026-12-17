-- ESTADO: APLICADA en producción el 2026-12-08 (dry-run `BEGIN … ROLLBACK`: una venta clonada quedó en «Onboarding» y
-- una reserva con 0 filas de progreso; registrada en supabase_migrations.schema_migrations con esta misma versión).
--
-- Punto de partida corregido (8-dic-2026): una matrícula nueva entra en **Onboarding**, no en «Roleplay - Inicio de
-- llamada». Onboarding es el primer paso del journey (posición 0) y el que el equipo usa como puerta de entrada; el
-- roleplay es el segundo, al que se llega después.
--
-- Solo cambia el paso que asigna el trigger; el resto de su contrato se mantiene igual que en
-- `20261208140000_student_journey_paso_inicial_trigger.sql`: `SECURITY DEFINER` (el alta manual entra con la sesión del
-- usuario y el progreso solo es escribible por service-role), excluye reservas (`payment_plans.method = 'reserva'`),
-- `ON CONFLICT DO NOTHING`, `moved_by` NULL y solo INSERT — mover a alguien a «Sin paso» sigue siendo definitivo.
--
-- No reasigna a nadie: quien ya está en un paso se queda donde está (las altas anteriores conservan el suyo).
--
-- Marcha atrás: volver a ejecutar el cuerpo de `20261208140000` (slug `roleplay_inicio_llamada`).

CREATE OR REPLACE FUNCTION public.student_journey_asignar_paso_inicial()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.payment_plans pp
    WHERE pp.id = NEW.payment_plan_id
      AND pp.method = 'reserva'
  ) THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.student_journey_progress (tenant_id, sale_id, step_id, moved_at)
  SELECT NEW.tenant_id, NEW.id, p.id, now()
  FROM public.student_journey_steps p
  WHERE p.tenant_id = NEW.tenant_id
    AND p.slug = 'onboarding'
  ORDER BY p.position
  LIMIT 1
  ON CONFLICT (tenant_id, sale_id) DO NOTHING;

  RETURN NEW;
END;
$$;
