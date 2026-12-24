-- ESTADO: APLICADA en producción el 2026-12-24 (ficha C-11), registrada en schema_migrations con esta versión.
-- Ensayo revertido antes de aplicar: manager simulado: antes todo denegado; después crea contenido, campañas y contratos de alumno en su subcuenta;
-- otra subcuenta, contratos de equipo y gastos, denegados; no borra.
--
-- El manager ve los botones de crear contenido, guiones, campañas, contratos y objetivos, pero la base de datos se lo
-- rechaza. Le permite CREAR y EDITAR esas cuatro tablas. No le permite borrar, y `expenses` no se toca: sigue sin poder
-- escribir gastos.
--
-- Políticas PERMISIVAS que se suman a las actuales. Las RESTRICTIVAS `*_tenant_isolation` siguen mandando: solo
-- alcanza su subcuenta. Contratos: solo los de alumno; los de equipo son confidenciales.
-- El rol va en subconsulta para que se evalúe una vez por consulta (InitPlan), no por fila.
--
-- Marcha atrás: DROP POLICY de las nueve políticas creadas aquí.

-- Contenido: hoy tampoco puede VERLO.
CREATE POLICY content_manager_select ON public.content_items FOR SELECT TO authenticated
  USING ((SELECT public.get_my_role()) = 'manager');
CREATE POLICY content_manager_insert ON public.content_items FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_my_role()) = 'manager');
CREATE POLICY content_manager_update ON public.content_items FOR UPDATE TO authenticated
  USING ((SELECT public.get_my_role()) = 'manager')
  WITH CHECK ((SELECT public.get_my_role()) = 'manager');

CREATE POLICY campaigns_manager_insert ON public.campaigns FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_my_role()) = 'manager');
CREATE POLICY campaigns_manager_update ON public.campaigns FOR UPDATE TO authenticated
  USING ((SELECT public.get_my_role()) = 'manager')
  WITH CHECK ((SELECT public.get_my_role()) = 'manager');

CREATE POLICY targets_manager_insert ON public.targets FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_my_role()) = 'manager');
CREATE POLICY targets_manager_update ON public.targets FOR UPDATE TO authenticated
  USING ((SELECT public.get_my_role()) = 'manager')
  WITH CHECK ((SELECT public.get_my_role()) = 'manager');

CREATE POLICY contracts_manager_insert ON public.contracts FOR INSERT TO authenticated
  WITH CHECK ((SELECT public.get_my_role()) = 'manager' AND kind IS DISTINCT FROM 'equipo');
CREATE POLICY contracts_manager_update ON public.contracts FOR UPDATE TO authenticated
  USING ((SELECT public.get_my_role()) = 'manager' AND kind IS DISTINCT FROM 'equipo')
  WITH CHECK ((SELECT public.get_my_role()) = 'manager' AND kind IS DISTINCT FROM 'equipo');
