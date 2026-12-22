-- P1 — Ficha del alumno y su formación + hub privado de recursos.
--
-- El alumno sigue naciendo de una venta (`sales`) y su contacto (`contacts`): aquí no se duplica
-- identidad ni se inventan ventas. `student_formations` guarda la formación concreta de esa venta
-- (programa, edición, cohorte, fecha de inicio, plataforma de origen, enlace de acceso) y el token
-- privado del hub. `student_hub_resources` guarda los recursos de ese alumno (enlaces https) y,
-- opcionalmente, la etapa del journey (`student_journey_steps`) a la que pertenecen.
--
-- Seguridad:
--   · Las dos tablas tienen `tenant_id` y RLS RESTRICTIVE por subcuenta (sin grants a
--     anon/authenticated). El acceso de gestión va por rutas de servidor con service-role y
--     `tenant_id` explícito; el hub público solo resuelve el token aleatorio con service-role.
--   · La FK compuesta impide que un recurso cuelgue de una formación o etapa de otra subcuenta.
--   · `hub_token` es único global (UUID aleatorio); se puede rotar desde la ruta de gestión.
--   · El hub solo se muestra si `access_active` está activo y la venta no está cancelada ni con el
--     acceso revocado en `sales.course_access_revoked_at` (flujo canónico de accesos/recobros).
--
-- Aditivo e idempotente. Marcha atrás: DROP TABLE public.student_hub_resources;
-- DROP TABLE public.student_formations;

CREATE TABLE IF NOT EXISTS public.student_formations (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  sale_id          UUID NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  program_name     TEXT NOT NULL CHECK (char_length(program_name) BETWEEN 1 AND 160),
  edition          TEXT CHECK (edition IS NULL OR char_length(edition) BETWEEN 1 AND 120),
  cohort           TEXT CHECK (cohort IS NULL OR char_length(cohort) BETWEEN 1 AND 120),
  start_date       DATE,
  source_platform  TEXT NOT NULL DEFAULT 'otra'
                     CHECK (source_platform IN ('ghl', 'skool', 'whop', 'propia', 'otra')),
  access_url       TEXT CHECK (access_url IS NULL OR (char_length(access_url) <= 600 AND access_url ~ '^https://')),
  access_active    BOOLEAN NOT NULL DEFAULT true,
  hub_token        UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
  created_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Una formación por venta y subcuenta (idempotencia del alta manual y del CSV).
  UNIQUE (tenant_id, sale_id),
  -- FK compuesta para los recursos de esta formación.
  UNIQUE (tenant_id, id)
);

-- FK sale_id (ON DELETE CASCADE): índice líder; el unique (tenant_id, sale_id) no lo cubre.
CREATE INDEX IF NOT EXISTS student_formations_sale_idx
  ON public.student_formations (sale_id);
-- Listado de la pantalla por subcuenta y fecha de inicio.
CREATE INDEX IF NOT EXISTS student_formations_tenant_start_idx
  ON public.student_formations (tenant_id, start_date DESC);
CREATE INDEX IF NOT EXISTS student_formations_created_by_idx
  ON public.student_formations (created_by)
  WHERE created_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.student_hub_resources (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id  UUID NOT NULL,
  step_id       UUID,
  kind          TEXT NOT NULL
                  CHECK (kind IN ('plataforma', 'grabacion', 'documento', 'plantilla', 'biblioteca', 'enlace')),
  title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description   TEXT CHECK (description IS NULL OR char_length(description) <= 500),
  url           TEXT NOT NULL CHECK (char_length(url) <= 600 AND url ~ '^https://'),
  position      INTEGER NOT NULL DEFAULT 0,
  created_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE,
  -- Al borrar una etapa del journey, el recurso sigue en el hub como «Recursos generales».
  FOREIGN KEY (tenant_id, step_id)
    REFERENCES public.student_journey_steps (tenant_id, id) ON DELETE SET NULL (step_id)
);

-- Recursos de un alumno en orden (y FK compuesta de formación).
CREATE INDEX IF NOT EXISTS student_hub_resources_formation_pos_idx
  ON public.student_hub_resources (tenant_id, formation_id, position);
-- FK compuesta de etapa.
CREATE INDEX IF NOT EXISTS student_hub_resources_step_idx
  ON public.student_hub_resources (tenant_id, step_id);
CREATE INDEX IF NOT EXISTS student_hub_resources_created_by_idx
  ON public.student_hub_resources (created_by)
  WHERE created_by IS NOT NULL;

DROP TRIGGER IF EXISTS student_formations_updated_at ON public.student_formations;
CREATE TRIGGER student_formations_updated_at
  BEFORE UPDATE ON public.student_formations
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS student_hub_resources_updated_at ON public.student_hub_resources;
CREATE TRIGGER student_hub_resources_updated_at
  BEFORE UPDATE ON public.student_hub_resources
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Acceso solo por las rutas de servidor con service-role y `tenant_id` explícito (mismo patrón
-- que el journey del alumno y las tablas de formación): sin superficie nueva de PostgREST.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['student_formations', 'student_hub_resources'] LOOP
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
