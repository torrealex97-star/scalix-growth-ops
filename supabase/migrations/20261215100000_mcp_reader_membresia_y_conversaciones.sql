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
-- 3) funnels / funnel_steps: se conceden SI existen (la whitelist original las retiró porque no existían).
-- Idempotente. No aplicar en producción sin confirmación (dry-run + advisors después).
DO $$
DECLARE
  yo text := current_user;
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mcp_reader') THEN
    RAISE EXCEPTION 'mcp_reader no existe: aplica antes 20261009160000_mcp_server_oauth_and_reader.sql';
  END IF;

  IF NOT pg_has_role(yo, 'mcp_reader', 'MEMBER') THEN
    EXECUTE format('GRANT mcp_reader TO %I', yo);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'postgres') AND NOT pg_has_role('postgres', 'mcp_reader', 'MEMBER') THEN
    GRANT mcp_reader TO postgres;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'conversation_messages') THEN
    RAISE EXCEPTION 'public.conversation_messages no existe: aplica antes 20261022100000_conversaciones.sql';
  END IF;
  GRANT SELECT ON TABLE public.conversations, public.conversation_messages TO mcp_reader;

  FOREACH t IN ARRAY ARRAY['funnels', 'funnel_steps'] LOOP
    IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = t) THEN
      EXECUTE format('GRANT SELECT ON TABLE public.%I TO mcp_reader', t);
    END IF;
  END LOOP;
END $$;
