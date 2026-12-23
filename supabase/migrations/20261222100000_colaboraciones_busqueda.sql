-- Búsqueda de colaboraciones — prospección de colaboradores y partners desde fuentes públicas.
--
-- Dos tablas nuevas:
--   · `colab_search_jobs` guarda cada búsqueda lanzada a un actor de Apify (plataforma, tipo de
--     colaborador, filtros, run del proveedor y estado). El resultado entra por el webhook de
--     Apify o por la reconciliación de la propia pantalla.
--   · `colab_prospects` es el pipeline de contacto de colaboradores: una fila por prospecto
--     deduplicado por (subcuenta, plataforma, dedupe_key), con estado, notas, email y fecha de
--     contacto. Los reintentos del webhook actualizan el enriquecimiento sin pisar el trabajo
--     manual (estado, notas, fecha de contacto).
--
-- Seguridad: ambas tablas llevan `tenant_id`, RLS RESTRICTIVE por subcuenta y ningún grant a
-- anon/authenticated. Se accede solo por rutas de servidor con service-role y `tenant_id`
-- explícito (mismo patrón que student_formation_milestones / student_outreach_log).
--
-- Aditiva e idempotente. Marcha atrás:
--   DROP TABLE IF EXISTS public.colab_prospects;
--   DROP TABLE IF EXISTS public.colab_search_jobs;

CREATE TABLE IF NOT EXISTS public.colab_search_jobs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  proveedor        TEXT NOT NULL DEFAULT 'apify' CHECK (proveedor IN ('apify')),
  plataforma       TEXT NOT NULL
                     CHECK (plataforma IN ('youtube', 'instagram', 'tiktok', 'linkedin', 'google_maps', 'podcast', 'empleo', 'web')),
  tipo             TEXT NOT NULL
                     CHECK (tipo IN ('influencer', 'b2b', 'podcast', 'canal_youtube', 'empresa_local', 'trabajador', 'afiliado', 'otro')),
  actor_id         TEXT NOT NULL,
  estado           TEXT NOT NULL DEFAULT 'pendiente'
                     CHECK (estado IN ('pendiente', 'procesando', 'completada', 'fallida', 'abortada')),
  input_json       JSONB NOT NULL,
  run_id           TEXT,
  dataset_id       TEXT,
  idempotency_key  TEXT NOT NULL,
  resultados       INTEGER NOT NULL DEFAULT 0 CHECK (resultados >= 0),
  error            TEXT,
  created_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  started_at       TIMESTAMPTZ,
  completed_at     TIMESTAMPTZ,
  UNIQUE (tenant_id, idempotency_key)
);

CREATE UNIQUE INDEX IF NOT EXISTS colab_search_jobs_run_uidx
  ON public.colab_search_jobs (proveedor, run_id)
  WHERE run_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS colab_search_jobs_tenant_created_idx
  ON public.colab_search_jobs (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS colab_search_jobs_tenant_estado_idx
  ON public.colab_search_jobs (tenant_id, estado);
CREATE INDEX IF NOT EXISTS colab_search_jobs_created_by_idx
  ON public.colab_search_jobs (created_by)
  WHERE created_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.colab_prospects (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  job_id         UUID REFERENCES public.colab_search_jobs(id) ON DELETE SET NULL,
  plataforma     TEXT NOT NULL
                   CHECK (plataforma IN ('youtube', 'instagram', 'tiktok', 'linkedin', 'google_maps', 'podcast', 'empleo', 'web')),
  tipo           TEXT NOT NULL
                   CHECK (tipo IN ('influencer', 'b2b', 'podcast', 'canal_youtube', 'empresa_local', 'trabajador', 'afiliado', 'otro')),
  nombre         TEXT NOT NULL CHECK (char_length(nombre) BETWEEN 1 AND 300),
  handle         TEXT CHECK (handle IS NULL OR char_length(handle) <= 200),
  url_perfil     TEXT CHECK (url_perfil IS NULL OR url_perfil ~* '^https?://'),
  email          TEXT CHECK (email IS NULL OR char_length(email) <= 320),
  telefono       TEXT CHECK (telefono IS NULL OR char_length(telefono) <= 80),
  seguidores     BIGINT CHECK (seguidores IS NULL OR seguidores >= 0),
  nicho          TEXT CHECK (nicho IS NULL OR char_length(nicho) <= 300),
  pais           TEXT CHECK (pais IS NULL OR char_length(pais) <= 120),
  ciudad         TEXT CHECK (ciudad IS NULL OR char_length(ciudad) <= 120),
  bio            TEXT CHECK (bio IS NULL OR char_length(bio) <= 2000),
  dedupe_key     TEXT NOT NULL CHECK (char_length(dedupe_key) BETWEEN 1 AND 500),
  estado         TEXT NOT NULL DEFAULT 'nuevo'
                   CHECK (estado IN ('nuevo', 'cualificado', 'contactado', 'respondido', 'reunion', 'ganado', 'descartado')),
  email_origen   TEXT CHECK (email_origen IS NULL OR email_origen IN ('perfil', 'bio', 'web')),
  fecha_contacto TIMESTAMPTZ,
  notas          TEXT CHECK (notas IS NULL OR char_length(notas) <= 2000),
  metadata_json  JSONB,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, plataforma, dedupe_key)
);

CREATE INDEX IF NOT EXISTS colab_prospects_tenant_estado_idx
  ON public.colab_prospects (tenant_id, estado);
CREATE INDEX IF NOT EXISTS colab_prospects_tenant_created_idx
  ON public.colab_prospects (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS colab_prospects_job_idx
  ON public.colab_prospects (job_id)
  WHERE job_id IS NOT NULL;

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['colab_search_jobs', 'colab_prospects'] LOOP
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
