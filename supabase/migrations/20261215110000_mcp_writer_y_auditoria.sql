-- MCP con escritura para el super administrador. Rol `mcp_writer` (NOLOGIN, sin BYPASSRLS): DML solo sobre tablas de
-- negocio (nunca mcp_oauth_*, auth.*). El servidor solo baja a este rol si el token lleva scope `write`, y la
-- transacción exige is_super_admin() en BD. RLS manda: si una tabla no tiene política de escritura para el super
-- admin, el UPDATE afecta 0 filas (no falla en silencio: la respuesta informa de las filas afectadas).
-- No aplicar en producción sin confirmación; después: dry-run, test de aislamiento y get_advisors.
DO $$
DECLARE
  yo text := current_user;
  t text;
  -- Todo el catálogo de negocio salvo: DINERO (docs/MONEY.md D8-D10: ventas, cobros, planes de pago, reembolsos,
  -- comisiones, gastos, Stripe, facturas — se escriben con los servicios canónicos, no con SQL), credenciales OAuth,
  -- auditoría y métricas internas de Postgres.
  tablas text[] := ARRAY[
    'activities','affiliate_campaign_members','affiliate_campaigns','affiliate_profiles','affiliate_program_settings',
    'ai_business_facts','annotations','app_settings','appointments','call_recordings','campaign_ads',
    'campaign_funnel_assignments','campaign_targets','campaigns','canonical_events','carrusel_brand','carrusel_projects',
    'carrusel_templates','cold_calling_assignments','cold_calling_events','cold_calling_settings','collaborator_profiles',
    'company_profile','contact_attributions','contact_launches','contact_notes','contacts','content_items',
    'contract_templates','contracts','conversation_events','conversation_messages','conversation_notes','conversations',
    'csm_events','custom_field_defs','email_templates','event_types','form_versions','forms','growth_context',
    'integration_settings','integration_sync_runs','knowledge_chunks','launch_checklist','launch_content','launch_reports',
    'launches','link_templates','manual_platform_records','meta_custom_funnels','partners','positive_notes',
    'product_extras','products','qualification_questions','raw_events','reel_drafts','resource_link_divisions',
    'resource_links','roleplays','roles','saved_dashboard_views','social_posts','social_profiles','student_journey_progress',
    'student_journey_steps','suggestions','targets','tasks','tenant_email_settings','tenant_members','tenants',
    'testimonios','tracking_sites','training_courses','training_lessons','training_progress','training_resources',
    'users','youtube_uploads'
  ];
  faltantes text := '';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_writer') THEN
    CREATE ROLE mcp_writer NOLOGIN NOBYPASSRLS;
  END IF;
  REVOKE ALL ON SCHEMA public FROM mcp_writer;
  GRANT USAGE ON SCHEMA public TO mcp_writer;
  -- WITH SET TRUE: el creador del rol solo recibe admin_option; sin SET no se puede hacer SET ROLE. Sin guard MEMBER.
  EXECUTE format('GRANT mcp_writer TO %I WITH SET TRUE', yo);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    GRANT mcp_writer TO postgres WITH SET TRUE;
  END IF;

  FOREACH t IN ARRAY tablas LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name=t) THEN
      EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO mcp_writer', t);
    ELSE
      faltantes := faltantes || t || ' ';
    END IF;
  END LOOP;
  IF faltantes <> '' THEN
    RAISE EXCEPTION 'whitelist de escritura con tablas ausentes: %', faltantes;
  END IF;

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
