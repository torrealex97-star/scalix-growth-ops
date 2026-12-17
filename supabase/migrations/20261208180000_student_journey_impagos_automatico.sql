-- ESTADO: APLICADA en producción el 2026-12-08 (dry-run `BEGIN … ROLLBACK`: una alumna sacada de «Onboarding» y
-- marcada en mora volvió a «Impagos» con su fila de auditoría `origen: cuota_en_mora`, una venta cancelada no recibió
-- ninguna fila; registrada en supabase_migrations.schema_migrations con esta misma versión).
--
-- Impagos automáticos (8-dic-2026): quien tenga una cuota VENCIDA y MARCADA EN MORA pasa solo a «Impagos» del journey.
--
-- Qué dispara el movimiento: `sale_expected_installments` queda con `flagged_delinquent = true` y `status = 'overdue'`.
-- Hoy el flag solo lo escribe un sitio —marcar la cuota como morosa desde Finanzas → Morosidad, que hace
-- `PATCH /evergreen/payments/mark` con `action: 'delinquent'`—; el cron de recordatorios marca `overdue` sin flag, así
-- que una cuota solo vencida NO mueve a nadie. Cobrar la cuota (`collected`) o desmarcarla (`pending`) tampoco: pagar
-- no devuelve a nadie al paso anterior por su cuenta, eso lo decide el equipo (no sabemos a qué paso volver).
--
-- Reglas:
--   · Se cuelga del slug `impagos` del catálogo de la MISMA subcuenta; sin catálogo sembrado no hace nada.
--   · Excluye ventas canceladas y reservas, igual que la pantalla Alumnos: no son alumnas.
--   · Solo escribe cuando el paso cambia de verdad (ni `moved_at` ni `audit_logs` se tocan si ya está en «Impagos»).
--   · `moved_by` queda NULL y `audit_logs` guarda el movimiento con `origen: 'cuota_en_mora'`: así se distingue de un
--     arrastre manual, que sí lleva actor.
--
-- Incluye el relleno de las cuotas que YA están en mora, con la misma condición (idempotente: si ya está en «Impagos»
-- no reescribe nada).
--
-- Marcha atrás: DROP TRIGGER student_journey_impago ON public.sale_expected_installments;
--               DROP FUNCTION public.student_journey_mover_a_impagos();

CREATE OR REPLACE FUNCTION public.student_journey_mover_a_impagos()
RETURNS TRIGGER
LANGUAGE plpgsql
-- El flag lo escribe la app con service-role, pero el progreso solo es escribible por service-role (RLS RESTRICTIVE):
-- con definer, el trigger funciona igual si algún día lo marca otro rol con permiso sobre las cuotas.
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sale public.sales%ROWTYPE;
  v_step UUID;
  v_previo UUID;
BEGIN
  SELECT * INTO v_sale FROM public.sales WHERE id = NEW.sale_id;
  IF v_sale.id IS NULL OR v_sale.status = 'cancelled' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.payment_plans pp
    WHERE pp.id = v_sale.payment_plan_id AND pp.method = 'reserva'
  ) THEN
    RETURN NEW;
  END IF;

  SELECT p.id INTO v_step
  FROM public.student_journey_steps p
  WHERE p.tenant_id = v_sale.tenant_id AND p.slug = 'impagos'
  ORDER BY p.position
  LIMIT 1;
  IF v_step IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT g.step_id INTO v_previo
  FROM public.student_journey_progress g
  WHERE g.tenant_id = v_sale.tenant_id AND g.sale_id = v_sale.id;
  IF v_previo IS NOT DISTINCT FROM v_step THEN
    RETURN NEW;
  END IF;

  INSERT INTO public.student_journey_progress (tenant_id, sale_id, step_id, moved_at)
  VALUES (v_sale.tenant_id, v_sale.id, v_step, now())
  ON CONFLICT (tenant_id, sale_id) DO UPDATE
    SET step_id = excluded.step_id,
        moved_at = excluded.moved_at;

  INSERT INTO public.audit_logs (tenant_id, actor_user_id, entity_type, entity_id, action, old_values, new_values)
  VALUES (
    v_sale.tenant_id,
    NULL,
    'sale',
    v_sale.id,
    'student_journey_step',
    jsonb_build_object('step_id', v_previo),
    jsonb_build_object('step_id', v_step, 'moved_at', now(), 'origen', 'cuota_en_mora')
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS student_journey_impago ON public.sale_expected_installments;
CREATE TRIGGER student_journey_impago
  AFTER INSERT OR UPDATE OF flagged_delinquent, status ON public.sale_expected_installments
  FOR EACH ROW
  WHEN (NEW.flagged_delinquent AND NEW.status = 'overdue')
  EXECUTE FUNCTION public.student_journey_mover_a_impagos();

-- Relleno de las cuotas que ya están vencidas y marcadas en mora.
INSERT INTO public.student_journey_progress (tenant_id, sale_id, step_id, moved_at)
SELECT s.tenant_id, s.id, p.id, now()
FROM public.sales s
JOIN public.student_journey_steps p
  ON p.tenant_id = s.tenant_id AND p.slug = 'impagos'
LEFT JOIN public.payment_plans pp ON pp.id = s.payment_plan_id
WHERE s.status <> 'cancelled'
  AND coalesce(pp.method, '') <> 'reserva'
  AND EXISTS (
    SELECT 1 FROM public.sale_expected_installments e
    WHERE e.sale_id = s.id
      AND e.flagged_delinquent
      AND e.status = 'overdue'
  )
ON CONFLICT (tenant_id, sale_id) DO UPDATE
  SET step_id = excluded.step_id,
      moved_at = excluded.moved_at
  WHERE public.student_journey_progress.step_id IS DISTINCT FROM excluded.step_id;
