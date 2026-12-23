-- P5 — Reseñas y vídeos testimoniales + referidos del alumno sobre afiliados.
--
-- Sobre la ficha del alumno (P1), sus hitos (P2) y la gamificación (P4), sin duplicar identidad
-- ni el sistema de afiliados:
--   · `student_reviews` — reseña ESCRITA del alumno (nota 1-5, título y texto, permiso de uso y
--     publicación opcional en landing). Se solicita sola cuando el alumno consigue el hito
--     `primer_resultado`; el equipo también puede pedirla a mano (milestone `manual`). Estado:
--     solicitada → recibida → aprobada o rechazada. Una reseña no es un testimonio: no se mezclan.
--   · `student_video_testimonials` — vídeo testimonio del alumno (enlace https, permiso de uso y
--     publicación opcional en landing), uno por formación. Estado: recibido → aprobado o rechazado.
--     No toca la biblioteca global `testimonios` (sin tenant_id).
--   · `student_formations.referral_code` — código público del alumno para recomendar (AL + 6
--     caracteres), único dentro de la subcuenta; se genera solo y se rellena en las formaciones
--     que ya existían.
--   · `student_referral_config` — configuración por subcuenta: interruptor, URL base del enlace,
--     momento de la recompensa (registro, activo o pagado) y su descripción.
--   · `student_referrals` — seguimiento de referidos: registrado (llegó con el código), activo
--     (tiene venta) y pagado (recompensa entregada, se marca a mano). Un contacto cuenta para un
--     solo alumno (first wins). Al crearse una venta de ese contacto, un trigger lo pasa a activo.
--
-- Reutiliza el sistema de afiliados existente: el código del colaborador (`?ref=` / utm_content)
-- se sigue resolviendo en `lib/collaborators/ref-signal.ts`; si NO es de un colaborador activo y
-- tiene forma de código de alumno, el webhook lo registra aquí. No se crean comisiones ni un
-- segundo sistema de afiliados.
--
-- Seguridad: tablas nuevas con `tenant_id`, RLS RESTRICTIVE por subcuenta y ningún grant a
-- anon/authenticated. Funciones SECURITY DEFINER revocadas de public/anon/authenticated.
--
-- Estado: APLICADA Y REGISTRADA en producción (22-dic-2026, dry-run con rollback previo OK; sonda: fila en schema_migrations, 4 tablas con RLS RESTRICTIVE y sin grants a anon/authenticated, índice único de código de referido, 7 triggers y 4 funciones SECURITY DEFINER sin EXECUTE para anon/authenticated; 0 formaciones, 0 hitos primer_resultado y 0 filas previas).
-- Aditiva e idempotente. Marcha atrás:
--   DROP TRIGGER IF EXISTS student_referrals_venta ON public.sales;
--   DROP TRIGGER IF EXISTS student_formation_milestones_review ON public.student_formation_milestones;
--   DROP TRIGGER IF EXISTS student_formations_referral_code ON public.student_formations;
--   DROP TABLE IF EXISTS public.student_video_testimonials;
--   DROP TABLE IF EXISTS public.student_reviews;
--   DROP TABLE IF EXISTS public.student_referrals;
--   DROP TABLE IF EXISTS public.student_referral_config;
--   DROP INDEX IF EXISTS public.student_formations_tenant_referral_code_uidx;
--   ALTER TABLE public.student_formations DROP COLUMN IF EXISTS referral_code;
--   DROP FUNCTION IF EXISTS public.student_reviews_solicitud_hito();
--   DROP FUNCTION IF EXISTS public.student_referrals_activar_venta();
--   DROP FUNCTION IF EXISTS public.student_formations_referral_code();
--   DROP FUNCTION IF EXISTS public.student_generar_codigo_referido(uuid);

-- ── Código de referido del alumno ────────────────────────────────────────────
ALTER TABLE public.student_formations
  ADD COLUMN IF NOT EXISTS referral_code TEXT
    CHECK (referral_code IS NULL OR referral_code ~ '^[A-Z0-9]{8}$');

CREATE OR REPLACE FUNCTION public.student_generar_codigo_referido(p_tenant UUID)
RETURNS TEXT
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code TEXT;
  v_intento INT;
BEGIN
  FOR v_intento IN 1..25 LOOP
    v_code := 'AL' || upper(substr(md5(gen_random_uuid()::text || clock_timestamp()::text || v_intento::text), 1, 6));
    IF NOT EXISTS (
      SELECT 1 FROM public.student_formations
      WHERE tenant_id = p_tenant AND referral_code = v_code
    ) THEN
      RETURN v_code;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'No se pudo generar un código de referido único';
END;
$$;

REVOKE ALL ON FUNCTION public.student_generar_codigo_referido(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.student_formations_referral_code()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.referral_code IS NULL THEN
    NEW.referral_code := public.student_generar_codigo_referido(NEW.tenant_id);
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.student_formations_referral_code() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS student_formations_referral_code ON public.student_formations;
CREATE TRIGGER student_formations_referral_code
  BEFORE INSERT ON public.student_formations
  FOR EACH ROW EXECUTE FUNCTION public.student_formations_referral_code();

UPDATE public.student_formations
SET referral_code = public.student_generar_codigo_referido(tenant_id)
WHERE referral_code IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS student_formations_tenant_referral_code_uidx
  ON public.student_formations (tenant_id, referral_code)
  WHERE referral_code IS NOT NULL;

-- ── Configuración de referidos por subcuenta ────────────────────────────────
CREATE TABLE IF NOT EXISTS public.student_referral_config (
  tenant_id               UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  activa                  BOOLEAN NOT NULL DEFAULT true,
  enlace_base             TEXT CHECK (enlace_base IS NULL OR (char_length(enlace_base) <= 600 AND enlace_base ~ '^https://')),
  recompensa_momento      TEXT NOT NULL DEFAULT 'activo'
                            CHECK (recompensa_momento IN ('registro', 'activo', 'pagado')),
  recompensa_descripcion  TEXT CHECK (recompensa_descripcion IS NULL OR char_length(recompensa_descripcion) <= 300),
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS student_referral_config_updated_at ON public.student_referral_config;
CREATE TRIGGER student_referral_config_updated_at
  BEFORE UPDATE ON public.student_referral_config
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ── Referidos del alumno ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.student_referrals (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id   UUID NOT NULL,
  code           TEXT NOT NULL CHECK (char_length(code) BETWEEN 4 AND 20),
  contact_id     UUID NOT NULL REFERENCES public.contacts(id) ON DELETE CASCADE,
  sale_id        UUID REFERENCES public.sales(id) ON DELETE SET NULL,
  status         TEXT NOT NULL DEFAULT 'registrado'
                   CHECK (status IN ('registrado', 'activo', 'pagado')),
  reward_paid_at TIMESTAMPTZ,
  reward_note    TEXT CHECK (reward_note IS NULL OR char_length(reward_note) <= 300),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE,
  -- Un contacto referido cuenta para un solo alumno (el primero que llegó con código válido).
  UNIQUE (tenant_id, contact_id)
);

CREATE INDEX IF NOT EXISTS student_referrals_tenant_formation_idx
  ON public.student_referrals (tenant_id, formation_id, created_at DESC);
CREATE INDEX IF NOT EXISTS student_referrals_contact_idx
  ON public.student_referrals (contact_id);
CREATE INDEX IF NOT EXISTS student_referrals_sale_idx
  ON public.student_referrals (sale_id)
  WHERE sale_id IS NOT NULL;

DROP TRIGGER IF EXISTS student_referrals_updated_at ON public.student_referrals;
CREATE TRIGGER student_referrals_updated_at
  BEFORE UPDATE ON public.student_referrals
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Al crearse una venta del contacto referido, el referido pasa a activo (una sola vez).
CREATE OR REPLACE FUNCTION public.student_referrals_activar_venta()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.student_referrals
     SET sale_id = NEW.id,
         status = CASE WHEN status = 'registrado' THEN 'activo' ELSE status END,
         updated_at = now()
   WHERE tenant_id = NEW.tenant_id
     AND contact_id = NEW.contact_id
     AND sale_id IS NULL;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.student_referrals_activar_venta() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS student_referrals_venta ON public.sales;
CREATE TRIGGER student_referrals_venta
  AFTER INSERT ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.student_referrals_activar_venta();

-- ── Reseñas escritas ────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.student_reviews (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id     UUID NOT NULL,
  milestone        TEXT NOT NULL DEFAULT 'primer_resultado' CHECK (char_length(milestone) BETWEEN 1 AND 60),
  status           TEXT NOT NULL DEFAULT 'solicitada'
                     CHECK (status IN ('solicitada', 'recibida', 'aprobada', 'rechazada')),
  rating           SMALLINT CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
  title            TEXT CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 120),
  body             TEXT CHECK (body IS NULL OR char_length(body) BETWEEN 1 AND 1500),
  use_permission   BOOLEAN NOT NULL DEFAULT false,
  publish_landing  BOOLEAN NOT NULL DEFAULT false,
  requested_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_at     TIMESTAMPTZ,
  reviewed_at      TIMESTAMPTZ,
  reviewed_by      UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_by       UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE,
  -- Una solicitud por formación e hito: reintentar no duplica.
  UNIQUE (tenant_id, formation_id, milestone),
  -- Permiso de uso antes de publicar en landing.
  CHECK (NOT publish_landing OR use_permission),
  -- Una solicitud pendiente aún no tiene respuesta; una recibida sí (nota y texto).
  CHECK (
    (status = 'solicitada' AND submitted_at IS NULL)
    OR (
      status <> 'solicitada'
      AND submitted_at IS NOT NULL
      AND rating IS NOT NULL
      AND body IS NOT NULL
      AND char_length(body) >= 10
      AND (NOT publish_landing OR use_permission)
    )
  )
);

CREATE INDEX IF NOT EXISTS student_reviews_tenant_status_idx
  ON public.student_reviews (tenant_id, status);
CREATE INDEX IF NOT EXISTS student_reviews_reviewed_by_idx
  ON public.student_reviews (reviewed_by)
  WHERE reviewed_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS student_reviews_created_by_idx
  ON public.student_reviews (created_by)
  WHERE created_by IS NOT NULL;

DROP TRIGGER IF EXISTS student_reviews_updated_at ON public.student_reviews;
CREATE TRIGGER student_reviews_updated_at
  BEFORE UPDATE ON public.student_reviews
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Al conseguir el hito de éxito `primer_resultado`, se crea la solicitud de reseña.
CREATE OR REPLACE FUNCTION public.student_reviews_solicitud_hito()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.milestone = 'primer_resultado' THEN
    INSERT INTO public.student_reviews (tenant_id, formation_id, milestone, status, requested_at)
    VALUES (NEW.tenant_id, NEW.formation_id, NEW.milestone, 'solicitada', now())
    ON CONFLICT (tenant_id, formation_id, milestone) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.student_reviews_solicitud_hito() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS student_formation_milestones_review ON public.student_formation_milestones;
CREATE TRIGGER student_formation_milestones_review
  AFTER INSERT ON public.student_formation_milestones
  FOR EACH ROW EXECUTE FUNCTION public.student_reviews_solicitud_hito();

-- Backfill honesto: los alumnos que ya tenían `primer_resultado` reciben su solicitud.
INSERT INTO public.student_reviews (tenant_id, formation_id, milestone, status, requested_at)
SELECT m.tenant_id, m.formation_id, m.milestone, 'solicitada', m.achieved_at
FROM public.student_formation_milestones m
WHERE m.milestone = 'primer_resultado'
ON CONFLICT (tenant_id, formation_id, milestone) DO NOTHING;

-- ── Vídeos testimoniales ────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.student_video_testimonials (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id     UUID NOT NULL,
  video_url        TEXT NOT NULL CHECK (char_length(video_url) <= 600 AND video_url ~ '^https://'),
  use_permission   BOOLEAN NOT NULL DEFAULT false,
  publish_landing  BOOLEAN NOT NULL DEFAULT false,
  status           TEXT NOT NULL DEFAULT 'recibido'
                     CHECK (status IN ('recibido', 'aprobado', 'rechazado')),
  submitted_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at      TIMESTAMPTZ,
  reviewed_by      UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE,
  -- Un vídeo testimonio por alumno y formación.
  UNIQUE (tenant_id, formation_id),
  CHECK (NOT publish_landing OR use_permission)
);

CREATE INDEX IF NOT EXISTS student_video_testimonials_tenant_status_idx
  ON public.student_video_testimonials (tenant_id, status);
CREATE INDEX IF NOT EXISTS student_video_testimonials_reviewed_by_idx
  ON public.student_video_testimonials (reviewed_by)
  WHERE reviewed_by IS NOT NULL;

DROP TRIGGER IF EXISTS student_video_testimonials_updated_at ON public.student_video_testimonials;
CREATE TRIGGER student_video_testimonials_updated_at
  BEFORE UPDATE ON public.student_video_testimonials
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- ── Seguridad: acceso solo por rutas de servidor y RLS RESTRICTIVE ──────────
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'student_referral_config',
    'student_referrals',
    'student_reviews',
    'student_video_testimonials'
  ] LOOP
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
