-- Customer Success (rol `csm` o capacidad `also_csm`) ve TODOS los alumnos de su subcuenta en la pantalla Alumnos.
--
-- Causa: Alumnos (`app/[tenant]/students/page.tsx`) lee `sales` y `contacts` con el cliente del navegador, es
-- decir, con RLS. `sales_select_scope` solo deja ver a quien es admin/director, tiene `data_scope='team'` con rol
-- de liderazgo, o es setter/closer/colaborador de la venta. El rol `csm` no estaba en ninguna rama: la pantalla le
-- salía vacía (o con solo las ventas en las que figurase como closer). Las APIs de seguimiento (`/students/journey`,
-- `/students/course-access`, `/sales/[id]`) ya admitían a `csm`; solo faltaba la lectura.
--
-- El USING de estas dos políticas SUSTITUYE la expresión entera: se copia de la definición VIVA en producción
-- (`pg_policies`) con TODAS sus ramas, incluida `cold_caller_id` en las citas, y solo se le añade la de
-- `is_student_staff()`. Compara `pg_policies.qual` antes de aplicar; si una rama se pierde, se pierde acceso.
--
-- Alcance acotado a propósito: solo lectura, solo `sales` y `contacts` (con venta), solo rol `csm` o `also_csm`. No toca
-- cobros, comisiones, gastos ni atribución (reglas de dinero de docs/MONEY.md). El aislamiento entre subcuentas
-- sigue siendo el de las políticas RESTRICTIVE `*_tenant_isolation`, que se aplican además de estas.
-- Helper con InitPlan (`(select ...)`) según docs/FREE_TIER_OPERATIONS.md.
--
-- ORDEN DE DESPLIEGUE: aplicar ESTA migración ANTES de desplegar el código que lee/escribe `users.also_csm`
-- (Ajustes → Usuarios, rutas de alumnos). Las lecturas fallan cerradas (sin capacidad) si la columna falta.
--
-- NO APLICAR EN PRODUCCIÓN SIN CONFIRMACIÓN. Antes: dry-run (BEGIN … ROLLBACK) con un csm real, comprobar que
-- un closer y un afiliado de control siguen sin ganar filas, y correr get_advisors.

-- «También CSM»: quien conserva su rol funcional (p. ej. closer) y además hace el seguimiento de alumnos. El rol es
-- único por persona, así que va en una columna aparte. La escribe solo quien administra al usuario (política
-- `users_update_tenant` → `auth_can_manage_user`), no la propia persona.
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS also_csm boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.is_student_staff()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users u
    JOIN public.roles r ON r.id = u.role_id
    WHERE u.id = auth.uid()
      AND (r.key = 'csm' OR u.also_csm)
  );
$$;

REVOKE ALL ON FUNCTION public.is_student_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_student_staff() TO authenticated;

ALTER POLICY sales_select_scope ON public.sales
  USING (
    is_admin_or_director()
    OR is_team_scope_allowed()
    OR (select is_student_staff())
    OR (setter_id = (select auth.uid()))
    OR (closer_id = (select auth.uid()))
    OR is_my_collaborator_sale(id)
  );

ALTER POLICY contacts_select_scope ON public.contacts
  USING (
    is_admin_or_director()
    OR is_team_scope_allowed()
    OR (
      (select is_team_scheduling_scope_allowed())
      AND EXISTS (SELECT 1 FROM appointments a WHERE a.contact_id = contacts.id)
    )
    OR (
      (select is_student_staff())
      AND EXISTS (SELECT 1 FROM sales s WHERE s.contact_id = contacts.id)
    )
    OR (EXISTS ( SELECT 1 FROM appointments a WHERE (a.contact_id = contacts.id) AND ((a.setter_id = (select auth.uid())) OR (a.closer_id = (select auth.uid())) OR (a.cold_caller_id = (select auth.uid()))))) OR (EXISTS ( SELECT 1 FROM sales s WHERE (s.contact_id = contacts.id) AND ((s.setter_id = (select auth.uid())) OR (s.closer_id = (select auth.uid())))))
    OR is_my_collaborator_row(id)
  );
