-- Colaboraciones — varias cuentas de Apify por subcuenta.
--
-- Un tenant puede tener varias cuentas de Apify (por ejemplo, cada empleado con su cuenta gratuita
-- o de pago) y las búsquedas se reparten entre las activas. La tabla guarda el token CIFRADO con
-- la misma llave de integraciones (`enc:v1:`, CONFIG_ENC_KEY); nunca se devuelve en claro.
--
-- `colab_search_jobs.apify_account_id` fija con qué cuenta se lanzó cada búsqueda para que el
-- webhook y la reconciliación usen su token aunque la rotación haya cambiado después.
-- `colab_search_jobs.procesando_desde` es el lease atómico de quien está descargando el dataset:
-- `started_at` es la hora de inicio del run de Apify y no sirve para eso (un webhook que llega
-- en menos de 5 minutos se rechazaba a sí mismo como «ya procesándose»).
--
-- Seguridad: RLS RESTRICTIVE por subcuenta, sin grants a anon/authenticated. Se accede solo por
-- rutas de servidor con service-role y tenant_id explícito.
--
-- Aditiva e idempotente. Marcha atrás:
--   ALTER TABLE public.colab_search_jobs DROP COLUMN IF EXISTS procesando_desde;
--   ALTER TABLE public.colab_search_jobs DROP COLUMN IF EXISTS apify_account_id;
--   DROP TABLE IF EXISTS public.colab_apify_accounts;

CREATE TABLE IF NOT EXISTS public.colab_apify_accounts (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id         UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  etiqueta          TEXT NOT NULL CHECK (char_length(etiqueta) BETWEEN 1 AND 80),
  titular           TEXT CHECK (titular IS NULL OR char_length(titular) <= 120),
  token_encrypted   TEXT NOT NULL,
  token_fingerprint TEXT,
  token_hash        TEXT NOT NULL CHECK (char_length(token_hash) = 64),
  apify_username    TEXT CHECK (apify_username IS NULL OR char_length(apify_username) <= 120),
  estado            TEXT NOT NULL DEFAULT 'activa' CHECK (estado IN ('activa', 'pausada')),
  ultimo_error      TEXT CHECK (ultimo_error IS NULL OR char_length(ultimo_error) <= 500),
  ultimo_error_at   TIMESTAMPTZ,
  ultimo_uso_at     TIMESTAMPTZ,
  created_by        UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, token_hash)
);

CREATE INDEX IF NOT EXISTS colab_apify_accounts_tenant_estado_idx
  ON public.colab_apify_accounts (tenant_id, estado);
CREATE INDEX IF NOT EXISTS colab_apify_accounts_created_by_idx
  ON public.colab_apify_accounts (created_by)
  WHERE created_by IS NOT NULL;

ALTER TABLE public.colab_search_jobs
  ADD COLUMN IF NOT EXISTS apify_account_id UUID REFERENCES public.colab_apify_accounts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS procesando_desde TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS colab_search_jobs_apify_account_idx
  ON public.colab_search_jobs (apify_account_id)
  WHERE apify_account_id IS NOT NULL;

ALTER TABLE public.colab_apify_accounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.colab_apify_accounts FROM anon, authenticated;
DROP POLICY IF EXISTS colab_apify_accounts_tenant_isolation ON public.colab_apify_accounts;
CREATE POLICY colab_apify_accounts_tenant_isolation ON public.colab_apify_accounts AS RESTRICTIVE FOR ALL
  USING (tenant_id IN (SELECT public.auth_tenant_ids()) OR (SELECT public.is_super_admin()))
  WITH CHECK (tenant_id IN (SELECT public.auth_tenant_ids()) OR (SELECT public.is_super_admin()));

NOTIFY pgrst, 'reload schema';
