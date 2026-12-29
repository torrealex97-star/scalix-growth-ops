-- Cuotas: cada persona lee solo las de las ventas que puede ver.
--
-- Hasta ahora `installments_select_team` dejaba leer las cuotas de TODA la subcuenta a cualquiera de sus miembros, aunque
-- `sales` y `collections` ya se recortan por persona. La cuota hereda ahora la regla de su venta, sin copiarla: la
-- subconsulta pasa por la RLS de `sales` (dirección, visibilidad de equipo, alumnos, setter, closer o quien la captó).
--
-- No cambia: quién crea o edita cuotas, el aislamiento entre subcuentas, las rutas con service-role ni `payment_plans`, que
-- es la lista de precios de los productos y no lleva datos de ningún lead.
--
-- Estado: SIN APLICAR en producción. Marcha atrás:
--   DROP POLICY installments_select_de_venta_visible ON public.sale_expected_installments;
--   CREATE POLICY installments_select_team ON public.sale_expected_installments FOR SELECT TO authenticated
--     USING ((tenant_id IN (SELECT public.auth_tenant_ids())) OR public.is_super_admin() OR public.is_admin_or_director());

SET LOCAL lock_timeout = '5s';

DROP POLICY IF EXISTS installments_select_team ON public.sale_expected_installments;
DROP POLICY IF EXISTS installments_select_de_venta_visible ON public.sale_expected_installments;

-- `IN (SELECT …)` sin referencia a la fila: la base de datos calcula una vez las ventas visibles, no una vez por cuota.
CREATE POLICY installments_select_de_venta_visible ON public.sale_expected_installments
  FOR SELECT TO authenticated
  USING (sale_id IN (SELECT s.id FROM public.sales s));
