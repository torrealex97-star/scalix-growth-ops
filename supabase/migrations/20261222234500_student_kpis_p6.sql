-- P6 — Panel de KPIs por cohorte y conectores de origen por prioridad.
--
--   · `student_source_connectors` — orden de prioridad (1..5) de los conectores de origen de la
--     subcuenta: ghl, skool, whop, propia y otra. La ausencia de filas se resuelve en servidor con
--     el orden por defecto: aquí no se inventan conexiones ni credenciales.
--     El estado de conexión NO se guarda: se deriva de las claves ya existentes en
--     `integration_settings` (solo presencia, nunca se devuelven valores).
--
-- Seguridad: acceso solo por rutas de servidor (service-role) con `tenant_id` explícito. RLS
-- RESTRICTIVE por subcuenta y ningún grant a anon/authenticated.

CREATE TABLE IF NOT EXISTS public.student_source_connectors (
  tenant_id  UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  platform   TEXT NOT NULL CHECK (platform IN ('ghl', 'skool', 'whop', 'propia', 'otra')),
  priority   SMALLINT NOT NULL CHECK (priority BETWEEN 1 AND 5),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, platform)
);

CREATE INDEX IF NOT EXISTS student_source_connectors_tenant_priority_idx
  ON public.student_source_connectors (tenant_id, priority);

DROP TRIGGER IF EXISTS student_source_connectors_updated_at ON public.student_source_connectors;
CREATE TRIGGER student_source_connectors_updated_at
  BEFORE UPDATE ON public.student_source_connectors
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Acceso solo por rutas de servidor con service-role y `tenant_id` explícito.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['student_source_connectors'] LOOP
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
