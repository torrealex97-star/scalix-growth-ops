-- P8 — Outbox de accesos: los avisos salientes a la plataforma de formación (contrato firmado,
-- conceder o revocar acceso) que fallan se guardan para reintentarlos. Sin esto, un fallo del
-- webhook dejaba al cliente sin accesos y sin rastro.
--
-- Seguridad: acceso solo por rutas de servidor (service-role) con `tenant_id` explícito. RLS
-- RESTRICTIVE por subcuenta y ningún grant a anon/authenticated.
-- Estado: APLICADA Y REGISTRADA en producción el 2026-12-27.

CREATE TABLE IF NOT EXISTS public.student_access_outbox (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  event         TEXT NOT NULL CHECK (event IN ('contract.signed', 'course_access.grant', 'course_access.revoke')),
  contract_id   UUID REFERENCES public.contracts(id) ON DELETE SET NULL,
  sale_id       UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  contact_id    UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  payload       JSONB NOT NULL DEFAULT '{}'::jsonb,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts      INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error    TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  next_retry_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Un solo pendiente por contrato o por (venta, evento): repetir el intento actualiza la misma fila.
CREATE UNIQUE INDEX IF NOT EXISTS student_access_outbox_contrato_pendiente_idx
  ON public.student_access_outbox (tenant_id, contract_id)
  WHERE event = 'contract.signed' AND contract_id IS NOT NULL AND status <> 'sent';

CREATE UNIQUE INDEX IF NOT EXISTS student_access_outbox_venta_pendiente_idx
  ON public.student_access_outbox (tenant_id, sale_id, event)
  WHERE event <> 'contract.signed' AND sale_id IS NOT NULL AND status <> 'sent';

CREATE INDEX IF NOT EXISTS student_access_outbox_pendientes_idx
  ON public.student_access_outbox (status, next_retry_at);

CREATE INDEX IF NOT EXISTS student_access_outbox_contract_idx
  ON public.student_access_outbox (contract_id)
  WHERE contract_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS student_access_outbox_sale_idx
  ON public.student_access_outbox (sale_id)
  WHERE sale_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS student_access_outbox_contact_idx
  ON public.student_access_outbox (contact_id)
  WHERE contact_id IS NOT NULL;

DROP TRIGGER IF EXISTS student_access_outbox_updated_at ON public.student_access_outbox;
CREATE TRIGGER student_access_outbox_updated_at
  BEFORE UPDATE ON public.student_access_outbox
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['student_access_outbox'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', t);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', t || '_tenant_isolation', t);
    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL '
      || 'USING (tenant_id IN (SELECT public.auth_tenant_ids()) OR (SELECT public.is_super_admin())) '
      || 'WITH CHECK (tenant_id IN (SELECT public.auth_tenant_ids()) OR (SELECT public.is_super_admin()))',
      t || '_tenant_isolation', t
    );
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
