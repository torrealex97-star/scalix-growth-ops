-- ESTADO: APLICADA en producción el 2026-12-08 (dry-run previo con SELECT de recuento: 50 filas candidatas en la
-- subcuenta con catálogo; se registró en supabase_migrations.schema_migrations con esta misma versión).
--
-- Punto de partida del journey (8-dic-2026): toda venta de una subcuenta con catálogo de pasos arranca en «Roleplay -
-- Inicio de llamada», no en «Sin paso». Antes de esto el kanban abría con las 8 columnas a cero y todo el mundo
-- amontonado en «Sin paso»: mover a cada alumn@ costaba un clic por persona solo para empezar.
--
-- Por qué así:
--   · Solo toca ventas SIN progreso (`NOT EXISTS`): quien ya se movió no vuelve atrás. Idempotente, se puede reejecutar
--     sin duplicar ni reasignar nada.
--   · Se cuelga del slug `roleplay_inicio_llamada` del catálogo de CADA subcuenta, no de un id fijo: una subcuenta sin
--     catálogo sembrado no recibe filas, y el paso que se asigna es el suyo, nunca el de otra.
--   · Excluye las reservas (`payment_plans.method = 'reserva'`), que todavía no son alumnas: es el mismo filtro que
--     aplica la pantalla Alumnos antes de pintarlas.
--   · `moved_by` queda NULL a propósito: no lo movió una persona.
--
-- Marcha atrás: DELETE FROM public.student_journey_progress WHERE moved_by IS NULL AND step_id IN
--   (SELECT id FROM public.student_journey_steps WHERE slug = 'roleplay_inicio_llamada');

INSERT INTO public.student_journey_progress (tenant_id, sale_id, step_id, moved_at)
SELECT s.tenant_id, s.id, p.id, now()
FROM public.student_journey_steps p
JOIN public.sales s ON s.tenant_id = p.tenant_id
LEFT JOIN public.payment_plans pp ON pp.id = s.payment_plan_id
WHERE p.slug = 'roleplay_inicio_llamada'
  AND coalesce(pp.method, '') <> 'reserva'
  AND NOT EXISTS (
    SELECT 1
    FROM public.student_journey_progress g
    WHERE g.tenant_id = s.tenant_id
      AND g.sale_id = s.id
  )
ON CONFLICT (tenant_id, sale_id) DO NOTHING;
