-- MCP: arregla "permission denied to set role mcp_reader" y completa la lectura que pide el equipo.
--
-- 1) CAUSA RAÍZ del "permiso denegado": el ejecutor se conecta con POSTGRES_URL y hace `SET LOCAL ROLE mcp_reader`,
--    pero en Postgres solo se puede cambiar a un rol del que se es miembro. Ninguna migración anterior concedía esa
--    membresía (CREATE ROLE no la da; desde PG16 ni siquiera el creador la tiene implícita). Se concede a `postgres`
--    y al rol que ejecuta esta migración (el de POSTGRES_URL en Supabase).
--    mcp_reader sigue siendo NOLOGIN, sin BYPASSRLS y solo con SELECT: la membresía solo permite BAJAR a ese rol.
-- 2) Lectura de los mensajes de conversaciones (por contacto). El RLS del usuario sigue mandando:
--    `conversation_messages_select_roles` + la restrictiva de tenant. Decisión de producto de 15-dic-2026
--    (antes se excluían por llevar texto personal de leads; ahora se piden expresamente y solo los ve quien ya los ve en la app).
-- 3) Embudos: `meta_custom_funnels` y `campaign_funnel_assignments` (la tabla `funnels` no existe en producción).
-- Idempotente. No aplicar en producción sin confirmación (dry-run + advisors después).
DO $$
DECLARE
  yo text := current_user;
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_reader') THEN
    RAISE EXCEPTION 'mcp_reader no existe: aplica antes 20261009160000_mcp_server_oauth_and_reader.sql';
  END IF;

  -- WITH SET TRUE es lo que permite SET ROLE. El creador del rol ya es miembro con set_option=false (solo admin), así
  -- que NO se puede condicionar a pg_has_role(..., 'MEMBER'): daría true y se saltaría el GRANT. Idempotente.
  EXECUTE format('GRANT mcp_reader TO %I WITH SET TRUE', yo);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') THEN
    GRANT mcp_reader TO postgres WITH SET TRUE;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'conversation_messages') THEN
    RAISE EXCEPTION 'public.conversation_messages no existe: aplica antes 20261022100000_conversaciones.sql';
  END IF;
  GRANT SELECT ON TABLE public.conversations, public.conversation_messages TO mcp_reader;

  -- Embudos: no existe `funnels`; las tablas reales son estas dos. Si desaparece alguna, se aborta (deriva del catálogo).
  FOREACH t IN ARRAY ARRAY['meta_custom_funnels', 'campaign_funnel_assignments'] LOOP
    IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      RAISE EXCEPTION 'public.% no existe: la whitelist de embudos del MCP derivó', t;
    END IF;
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO mcp_reader', t);
  END LOOP;
END $$;
