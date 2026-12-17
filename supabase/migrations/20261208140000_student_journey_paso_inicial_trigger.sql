-- ESTADO: APLICADA en producción el 2026-12-08 (dry-run `BEGIN … ROLLBACK` con dos sondas: una venta nueva clonada
-- quedó en «Roleplay - Inicio de llamada» y una reserva clonada quedó con 0 filas de progreso; registrada en
-- supabase_migrations.schema_migrations con esta misma versión).
--
-- Paso inicial automático (8-dic-2026): una matrícula NUEVA entra directamente en «Roleplay - Inicio de llamada» en vez
-- de quedarse en «Sin paso». El backfill del 8-dic ya colocó a las ventas existentes; esto cubre las futuras sin que
-- nadie tenga que moverlas a mano.
--
-- Por qué un TRIGGER y no una línea en el alta de venta: hoy una venta nace por cuatro vías distintas y no todas pasan
-- por código de aplicación — el alta manual (INSERT desde el cliente con RLS), la RPC `resolve_payment_inbox`, el
-- backfill de Stripe (`/evergreen/stripe-backfill/registrar`) y la reserva que se completa (fila nueva con
-- `converted_from_reservation_id`). Repetir el alta del progreso en las cuatro es la clase de duplicación que se
-- desincroniza a la primera vía nueva; la tabla `sales` es el único sitio por el que pasan todas.
--
-- Reglas:
--   · Slug `roleplay_inicio_llamada` del catálogo de la MISMA subcuenta. Sin catálogo sembrado no se escribe nada (la
--     semilla se siembra al abrir el pipeline y entonces el paso ya existe; las ventas anteriores las recogió el
--     backfill del 8-dic). Si alguna subcuenta tuviera dos journeys con ese slug, manda la posición más baja.
--   · Las reservas (`payment_plans.method = 'reserva'`) NO entran: no son alumnas todavía y la pantalla Alumnos las
--     excluye. Al completarse, el alta crea una venta nueva y esa sí recibe su paso.
--   · `moved_by` queda NULL: no lo movió una persona.
--   · `ON CONFLICT DO NOTHING`: si la fila de progreso ya existiera (reintento, restore), no se pisa nada.
--   · Solo INSERT: mover a «Sin paso» desde la pantalla borra la fila y ahí se queda; el trigger no la resucita.
--
-- Marcha atrás: DROP TRIGGER student_journey_paso_inicial ON public.sales;
--               DROP FUNCTION public.student_journey_asignar_paso_inicial();

CREATE OR REPLACE FUNCTION public.student_journey_asignar_paso_inicial()
RETURNS TRIGGER
LANGUAGE plpgsql
-- SECURITY DEFINER: el alta manual entra con la sesión del usuario, y `student_journey_progress` solo es escribible por
-- service-role (RLS RESTRICTIVE). Sin esto, la venta se crearía y el paso no.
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
    AND p.slug = 'roleplay_inicio_llamada'
  ORDER BY p.position
  LIMIT 1
  ON CONFLICT (tenant_id, sale_id) DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS student_journey_paso_inicial ON public.sales;
CREATE TRIGGER student_journey_paso_inicial
  AFTER INSERT ON public.sales
  FOR EACH ROW
  EXECUTE FUNCTION public.student_journey_asignar_paso_inicial();
