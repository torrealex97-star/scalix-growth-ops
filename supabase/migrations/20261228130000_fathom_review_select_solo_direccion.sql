-- fathom_match_review contiene invitee_email, enlaces de grabación y citas candidatas: la cola de
-- llamadas sin atribuir es de admin y dirección, no de cualquier miembro del tenant.
--
-- La policy de SELECT anterior (`tenant_id IN auth_tenant_ids()`) dejaba leer a todo el equipo,
-- incluidos setters y colaboradoras. Ahora solo pasan admin, director y superadmin, con el rol
-- efectivo en la subcuenta (`rol_en_tenant`): un director global invitado como member no cuenta
-- como dirección aquí.
--
-- Esta migración NO se aplica en producción desde este PR.

DROP POLICY IF EXISTS fathom_review_select_team ON public.fathom_match_review;
CREATE POLICY fathom_review_select_team ON public.fathom_match_review
  FOR SELECT TO authenticated
  USING (
    (SELECT public.is_super_admin())
    OR (
      tenant_id IN (SELECT public.auth_tenant_ids())
      AND public.rol_en_tenant(tenant_id) IN ('admin', 'director')
    )
  );

-- La policy de escritura era FOR ALL con `is_admin_or_director()` global, así que también concedía
-- SELECT sin acotar por subcuenta. Se redefine acotada igual que la lectura.
DROP POLICY IF EXISTS fathom_review_admin_write ON public.fathom_match_review;
CREATE POLICY fathom_review_admin_write ON public.fathom_match_review
  FOR ALL TO authenticated
  USING (
    (SELECT public.is_super_admin())
    OR (
      tenant_id IN (SELECT public.auth_tenant_ids())
      AND public.rol_en_tenant(tenant_id) IN ('admin', 'director')
    )
  )
  WITH CHECK (
    (SELECT public.is_super_admin())
    OR (
      tenant_id IN (SELECT public.auth_tenant_ids())
      AND public.rol_en_tenant(tenant_id) IN ('admin', 'director')
    )
  );
