-- Colaboraciones — contabilidad del pipeline, canales de contacto y enlace con CRM/colaboradores.
--
-- Extiende `colab_prospects` (migración 20261222100000) sin duplicar identidades:
--   · canal_contacto guarda por dónde se contactó (email, Instagram, TikTok, LinkedIn, WhatsApp…).
--   · Los timestamps de etapa (fecha_contacto, respondido_at, reunion_at, alta_at, descartado_at)
--     permiten contar el embudo acumulado: quien ya respondió o se dio de alta también cuenta como
--     contactado. El estado actual no bastaba para medir «cuántos contactados».
--   · crm_contact_id y colaborador_id enlazan con `contacts` y `collaborator_profiles` de la MISMA
--     subcuenta (FK simple + validación en la ruta; ambas con índice líder por FK).
--   · motivo_descarte documenta por qué se descartó.
--   · `colab_prospect_metricas(p_tenant_id)` agrega en Postgres por plataforma y estado para no
--     traer todas las filas al navegador. Solo la puede ejecutar service_role.
--
-- Seguridad: no hay tablas nuevas; las columnas heredan la RLS RESTRICTIVE de `colab_prospects` y
-- siguen sin grants a anon/authenticated. La función filtra por el tenant recibido desde la ruta
-- (service-role) y se revoca de PUBLIC/anon/authenticated.
--
-- Aditiva e idempotente. Marcha atrás:
--   DROP FUNCTION IF EXISTS public.colab_prospect_metricas(UUID);
--   DROP INDEX IF EXISTS public.colab_prospects_crm_contact_idx;
--   DROP INDEX IF EXISTS public.colab_prospects_colaborador_idx;
--   ALTER TABLE public.colab_prospects
--     DROP COLUMN IF EXISTS motivo_descarte, DROP COLUMN IF EXISTS colaborador_id,
--     DROP COLUMN IF EXISTS crm_contact_id, DROP COLUMN IF EXISTS descartado_at,
--     DROP COLUMN IF EXISTS alta_at, DROP COLUMN IF EXISTS reunion_at,
--     DROP COLUMN IF EXISTS respondido_at, DROP COLUMN IF EXISTS canal_contacto;

ALTER TABLE public.colab_prospects
  ADD COLUMN IF NOT EXISTS canal_contacto TEXT
    CHECK (canal_contacto IS NULL OR canal_contacto IN ('email', 'instagram', 'tiktok', 'linkedin', 'whatsapp', 'telefono', 'otro')),
  ADD COLUMN IF NOT EXISTS respondido_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS reunion_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS alta_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS descartado_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS motivo_descarte TEXT CHECK (motivo_descarte IS NULL OR char_length(motivo_descarte) <= 500),
  ADD COLUMN IF NOT EXISTS crm_contact_id UUID REFERENCES public.contacts(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS colaborador_id UUID REFERENCES public.collaborator_profiles(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS colab_prospects_crm_contact_idx
  ON public.colab_prospects (crm_contact_id)
  WHERE crm_contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS colab_prospects_colaborador_idx
  ON public.colab_prospects (colaborador_id)
  WHERE colaborador_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS colab_prospects_tenant_plataforma_idx
  ON public.colab_prospects (tenant_id, plataforma);

CREATE OR REPLACE FUNCTION public.colab_prospect_metricas(p_tenant_id UUID)
RETURNS TABLE (
  plataforma TEXT,
  estado TEXT,
  total BIGINT,
  contactados BIGINT,
  respondidos BIGINT,
  reuniones BIGINT,
  altas BIGINT,
  descartados BIGINT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.plataforma,
    p.estado,
    COUNT(*)::bigint AS total,
    COUNT(*) FILTER (WHERE p.fecha_contacto IS NOT NULL)::bigint AS contactados,
    COUNT(*) FILTER (WHERE p.respondido_at IS NOT NULL)::bigint AS respondidos,
    COUNT(*) FILTER (WHERE p.reunion_at IS NOT NULL)::bigint AS reuniones,
    COUNT(*) FILTER (WHERE p.alta_at IS NOT NULL OR p.colaborador_id IS NOT NULL)::bigint AS altas,
    COUNT(*) FILTER (WHERE p.descartado_at IS NOT NULL OR p.estado = 'descartado')::bigint AS descartados
  FROM public.colab_prospects p
  WHERE p.tenant_id = p_tenant_id
  GROUP BY p.plataforma, p.estado
$$;

REVOKE ALL ON FUNCTION public.colab_prospect_metricas(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.colab_prospect_metricas(UUID) TO service_role;

NOTIFY pgrst, 'reload schema';
