-- MCP con escritura para el super administrador. Rol `mcp_writer` (NOLOGIN, sin BYPASSRLS): DML solo sobre tablas de
-- negocio (nunca mcp_oauth_*, auth.*). El servidor solo baja a este rol si el token lleva scope `write`, y la
-- transacción exige is_super_admin() en BD. RLS manda: si una tabla no tiene política de escritura para el super
-- admin, el UPDATE afecta 0 filas (no falla en silencio: la respuesta informa de las filas afectadas).
-- No aplicar en producción sin confirmación; después: dry-run, test de aislamiento y get_advisors.
DO $$
DECLARE
  yo text := current_user;
  t text;
  tablas text[] := ARRAY[
    'tenants','users','contacts','appointments','sales','collections','payment_plans','refunds','commissions',
    'affiliate_campaigns','contract_templates','contracts','campaigns','campaign_targets','contact_attributions',
    'canonical_events','raw_events','event_types','integration_sync_runs','stripe_payments','integration_settings',
    'conversations','conversation_messages','conversation_events'
  ];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_writer') THEN
    CREATE ROLE mcp_writer NOLOGIN NOBYPASSRLS;
  END IF;
  REVOKE ALL ON SCHEMA public FROM mcp_writer;
  GRANT USAGE ON SCHEMA public TO mcp_writer;
  IF NOT pg_has_role(yo, 'mcp_writer', 'MEMBER') THEN EXECUTE format('GRANT mcp_writer TO %I', yo); END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') AND NOT pg_has_role('postgres', 'mcp_writer', 'MEMBER') THEN
    GRANT mcp_writer TO postgres;
  END IF;

  FOREACH t IN ARRAY tablas LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=t) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO mcp_writer', t);
    END IF;
  END LOOP;

  GRANT EXECUTE ON FUNCTION public.auth_tenant_ids(), public.is_super_admin(), public.is_admin_or_director(),
    public.auth_can_manage_user(uuid), public.auth_can_view_user(uuid), public.get_my_role(),
    public.is_my_collaborator_row(uuid), public.is_my_collaborator_sale(uuid), public.is_team_scope_allowed(),
    public.is_tenant_admin(uuid), public.rol_recortado_en(uuid) TO mcp_writer;
END $$;

CREATE TABLE IF NOT EXISTS public.mcp_audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id uuid NOT NULL,
  email text NOT NULL DEFAULT '',
  client_id text,
  tool text NOT NULL,
  statement text NOT NULL,
  affected_rows integer NOT NULL DEFAULT 0,
  ok boolean NOT NULL,
  error text
);
CREATE INDEX IF NOT EXISTS mcp_audit_log_user_idx ON public.mcp_audit_log (user_id, created_at DESC);
ALTER TABLE public.mcp_audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.mcp_audit_log FROM mcp_reader, mcp_writer;
DROP POLICY IF EXISTS mcp_audit_super_admin_select ON public.mcp_audit_log;
CREATE POLICY mcp_audit_super_admin_select ON public.mcp_audit_log FOR SELECT TO authenticated USING ((select public.is_super_admin()));
