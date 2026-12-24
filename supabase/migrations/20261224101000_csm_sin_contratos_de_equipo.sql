-- ESTADO: APLICADA en producción el 2026-12-24 (ficha C-14), registrada en schema_migrations con esta versión.
-- Ensayo revertido antes de aplicar: customer success pasa de ver 1 contrato de equipo a 0 ajenos y conserva los de alumno; administración los sigue viendo.
--
-- `contracts_select` y `contracts_modify` dejan a customer success leer, cambiar y borrar TODOS los contratos de su
-- subcuenta, también los de equipo, que llevan las condiciones de cada trabajador. La pantalla no lo enseña, pero la API
-- sí respondería. Se limita a los de alumno, y a leer el suyo propio.
--
-- Políticas RESTRICTIVAS: solo quitan, y solo a `csm`. El resto de roles no cambia.
-- Marcha atrás: DROP POLICY de las cuatro políticas creadas aquí.

CREATE POLICY contracts_csm_select ON public.contracts AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    kind IS DISTINCT FROM 'equipo'
    OR user_id = (SELECT auth.uid())
    OR (SELECT public.get_my_role()) IS DISTINCT FROM 'csm'
  );
CREATE POLICY contracts_csm_insert ON public.contracts AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (kind IS DISTINCT FROM 'equipo' OR (SELECT public.get_my_role()) IS DISTINCT FROM 'csm');
CREATE POLICY contracts_csm_update ON public.contracts AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (kind IS DISTINCT FROM 'equipo' OR (SELECT public.get_my_role()) IS DISTINCT FROM 'csm')
  WITH CHECK (kind IS DISTINCT FROM 'equipo' OR (SELECT public.get_my_role()) IS DISTINCT FROM 'csm');
CREATE POLICY contracts_csm_delete ON public.contracts AS RESTRICTIVE FOR DELETE TO authenticated
  USING (kind IS DISTINCT FROM 'equipo' OR (SELECT public.get_my_role()) IS DISTINCT FROM 'csm');
