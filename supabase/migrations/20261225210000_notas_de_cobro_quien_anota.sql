-- ESTADO: APLICADA en producción el 2026-12-25, registrada en schema_migrations con esta versión.
--
-- Notas de cobro: solo añade notas quien gestiona los cobros. Mismos roles que `canManagePayments`
-- (lib/auth/permissions.ts). La lectura no cambia.

DROP POLICY IF EXISTS payment_follow_ups_insert ON public.payment_follow_ups;
CREATE POLICY payment_follow_ups_insert ON public.payment_follow_ups FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.is_super_admin())
    OR public.rol_en_tenant(tenant_id) IN ('admin', 'director', 'cobros')
  );
