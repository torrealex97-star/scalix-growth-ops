-- ESTADO: APLICADA en producción el 2026-12-25, registrada en schema_migrations con esta versión.
--
-- Conexiones con otras apps: cada subcuenta puede dar a otra aplicación una clave de SOLO LECTURA para saber qué
-- clientes tienen derecho de acceso (al día, impago, devuelta…). Vale para la API y para el servidor MCP.
--
-- La clave no se guarda: solo su sha256 y los 4 últimos caracteres, para reconocerla en pantalla.
-- RLS activada y sin permisos para anon/authenticated: se llega solo por rutas de servidor, que filtran por
-- `tenant_id` y exigen administrar la subcuenta.
--
-- Aditiva. Marcha atrás: DROP TABLE IF EXISTS public.conexiones_app;

CREATE TABLE public.conexiones_app (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  nombre        TEXT NOT NULL CHECK (char_length(nombre) BETWEEN 1 AND 80),
  clave_hash    TEXT NOT NULL UNIQUE CHECK (clave_hash ~ '^[0-9a-f]{64}$'),
  clave_final   TEXT NOT NULL CHECK (char_length(clave_final) = 4),
  -- NULL = todos los productos de la subcuenta.
  producto_ids  UUID[],
  creada_por    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  creada_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  ultimo_uso_at TIMESTAMPTZ,
  revocada_at   TIMESTAMPTZ
);

CREATE INDEX conexiones_app_tenant_idx ON public.conexiones_app (tenant_id, creada_at DESC);
CREATE INDEX conexiones_app_creada_por_idx ON public.conexiones_app (creada_por) WHERE creada_por IS NOT NULL;

ALTER TABLE public.conexiones_app ENABLE ROW LEVEL SECURITY;
CREATE POLICY conexiones_app_aislamiento ON public.conexiones_app AS RESTRICTIVE FOR ALL TO authenticated
  USING (tenant_id IN (SELECT public.auth_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.auth_tenant_ids()));
REVOKE ALL ON public.conexiones_app FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.conexiones_app TO service_role;
