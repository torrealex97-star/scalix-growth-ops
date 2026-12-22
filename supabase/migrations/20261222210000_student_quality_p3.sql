-- P3 — Calidad de clases grabadas y en directo, profesores y feedback de clases.
--
-- Extiende la ficha de formación (P1) sin duplicar alumnos ni contenidos:
--   · `student_sessions` registra cada clase como evento con enlace (Zoom, Meet, Skool, Whop o
--     grabación); NO aloja el vídeo. Cuelga de una formación con FK compuesta `(tenant_id,
--     formation_id)`.
--   · `student_session_ratings` guarda la valoración del alumno desde su hub: nota rápida de la
--     clase (1-5 obligatoria), nota del profesor (1-5 opcional, solo si la clase tiene profesor)
--     y comentario opcional. Una valoración por formación y sesión: repetirla la actualiza, no
--     duplica.
--   · `student_session_quality` es la checklist del equipo por sesión: audio, imagen, orden,
--     claridad y materiales (sí/no), con notas y quién la revisó. Una por sesión.
--
-- Honestidad de los datos: sin valoraciones, la media es `null` y la pantalla dice «sin datos»;
-- no se pinta un cero. La tendencia solo se calcula con muestra en las dos ventanas.
--
-- Seguridad:
--   · Las tres tablas tienen `tenant_id` NOT NULL, RLS RESTRICTIVE por subcuenta y ningún grant a
--     anon/authenticated. El acceso va por rutas de servidor con service-role y `tenant_id`
--     explícito; la valoración pública solo resuelve el token aleatorio del hub.
--   · FKs compuestas impiden que una sesión, valoración o checklist cuelgue de otra subcuenta.
--
-- Estado: aplicada y registrada en producción el 2026-12-22 (dry-run con rollback antes).
-- Sonda: fila en `schema_migrations`, 3 tablas con RLS RESTRICTIVE y sin grants a
-- anon/authenticated, 3 triggers de `updated_at`; 0 sesiones, valoraciones o checklists previas.
-- Aditiva e idempotente. Marcha atrás:
--   DROP TABLE IF EXISTS public.student_session_quality;
--   DROP TABLE IF EXISTS public.student_session_ratings;
--   DROP TABLE IF EXISTS public.student_sessions;

CREATE TABLE IF NOT EXISTS public.student_sessions (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id  UUID NOT NULL,
  title         TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  kind          TEXT NOT NULL DEFAULT 'directa' CHECK (kind IN ('directa', 'grabada')),
  module        TEXT CHECK (module IS NULL OR char_length(module) <= 120),
  teacher       TEXT CHECK (teacher IS NULL OR char_length(teacher) <= 120),
  held_at       DATE NOT NULL,
  url           TEXT CHECK (url IS NULL OR (char_length(url) <= 600 AND url ~ '^https://')),
  created_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE,
  UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS student_sessions_formation_fecha_idx
  ON public.student_sessions (tenant_id, formation_id, held_at DESC);
CREATE INDEX IF NOT EXISTS student_sessions_created_by_idx
  ON public.student_sessions (created_by)
  WHERE created_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.student_session_ratings (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  session_id     UUID NOT NULL,
  formation_id   UUID NOT NULL,
  class_rating   SMALLINT NOT NULL CHECK (class_rating BETWEEN 1 AND 5),
  teacher_rating SMALLINT CHECK (teacher_rating IS NULL OR teacher_rating BETWEEN 1 AND 5),
  comment        TEXT CHECK (comment IS NULL OR char_length(comment) <= 1000),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, session_id)
    REFERENCES public.student_sessions (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE,
  -- Una valoración por alumno (formación) y sesión.
  UNIQUE (tenant_id, session_id, formation_id)
);

CREATE INDEX IF NOT EXISTS student_session_ratings_formation_idx
  ON public.student_session_ratings (tenant_id, formation_id);

CREATE TABLE IF NOT EXISTS public.student_session_quality (
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  session_id    UUID NOT NULL,
  audio         BOOLEAN NOT NULL,
  imagen        BOOLEAN NOT NULL,
  orden         BOOLEAN NOT NULL,
  claridad      BOOLEAN NOT NULL,
  materiales    BOOLEAN NOT NULL,
  notes         TEXT CHECK (notes IS NULL OR char_length(notes) <= 1000),
  reviewed_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, session_id),
  FOREIGN KEY (tenant_id, session_id)
    REFERENCES public.student_sessions (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS student_session_quality_reviewed_by_idx
  ON public.student_session_quality (reviewed_by)
  WHERE reviewed_by IS NOT NULL;

DROP TRIGGER IF EXISTS student_sessions_updated_at ON public.student_sessions;
CREATE TRIGGER student_sessions_updated_at
  BEFORE UPDATE ON public.student_sessions
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS student_session_ratings_updated_at ON public.student_session_ratings;
CREATE TRIGGER student_session_ratings_updated_at
  BEFORE UPDATE ON public.student_session_ratings
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS student_session_quality_updated_at ON public.student_session_quality;
CREATE TRIGGER student_session_quality_updated_at
  BEFORE UPDATE ON public.student_session_quality
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Acceso solo por rutas de servidor con service-role y `tenant_id` explícito.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['student_sessions', 'student_session_ratings', 'student_session_quality'] LOOP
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
