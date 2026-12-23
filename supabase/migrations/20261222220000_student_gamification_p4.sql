-- P4 — Gamificación: puntos por hitos, rachas, insignias, misiones y ranking opt-in.
--
-- Sobre la ficha del alumno (P1) y sus hitos (P2), sin duplicar identidad:
--   · `student_gamification_config` – configuración por subcuenta: interruptor general, ranking
--     activo (apagado por defecto), puntos por hito (JSON), puntos por día de racha y racha mínima.
--   · `student_gamification_points` – libro de puntos por formación. Clave única
--     `(tenant_id, formation_id, source_key)` para no contar dos veces el mismo hito, misión o día
--     de racha (`hito:<clave>`, `mision:<id>`, `racha:<AAAA-MM-DD>`).
--   · `student_gamification_days` – días con actividad real (visita al hub o hito conseguido), para
--     calcular la racha. Sin días registrados no hay racha: no se inventa.
--   · `student_missions` – misiones configurables por subcuenta (título, descripción, puntos).
--   · `student_mission_completions` – qué alumno completó qué misión. Al completarla se suman sus
--     puntos (una vez); al quitarla o borrar la misión se retiran sus puntos.
--   · `student_gamification_optin` – participación VOLUNTARIA en el ranking por cohorte, con alias
--     visible (nunca nombre completo ni email). Sin opt-in, el alumno no aparece en el ranking.
--
-- Triggers:
--   · Al insertar un hito (`student_formation_milestones`) se registra el día y se suman los
--     puntos configurados para ese hito (idempotente).
--   · Al actualizar `student_formations.hub_last_view_at` se registra el día y, si la racha de
--     días consecutivos alcanza la mínima, se suman los puntos de racha de ese día (una vez).
--   · Al insertar o borrar una misión completada se suman o retiran sus puntos.
--
-- Seguridad: todas las tablas tienen `tenant_id` NOT NULL, RLS RESTRICTIVE por subcuenta y ningún
-- grant a anon/authenticated. Las funciones de puntos son SECURITY DEFINER y no aceptan entradas
-- de fuera (solo las llaman los triggers).
--
-- Estado: APLICADA Y REGISTRADA en producción (22-dic-2026, dry-run con rollback previo OK; sonda: fila en schema_migrations, 6 tablas con RLS RESTRICTIVE y sin grants a anon/authenticated, 6 triggers, 4 funciones SECURITY DEFINER sin EXECUTE para anon/authenticated, 0 filas previas).
-- Aditiva e idempotente. Marcha atrás:
--   DROP TRIGGER IF EXISTS student_formations_dia_hub ON public.student_formations;
--   DROP TRIGGER IF EXISTS student_formation_milestones_gamificacion ON public.student_formation_milestones;
--   DROP TRIGGER IF EXISTS student_mission_completions_puntos ON public.student_mission_completions;
--   DROP TABLE IF EXISTS public.student_mission_completions;
--   DROP TABLE IF EXISTS public.student_gamification_optin;
--   DROP TABLE IF EXISTS public.student_gamification_points;
--   DROP TABLE IF EXISTS public.student_gamification_days;
--   DROP TABLE IF EXISTS public.student_missions;
--   DROP TABLE IF EXISTS public.student_gamification_config;
--   DROP FUNCTION IF EXISTS public.student_gamification_registrar_puntos(uuid, uuid, text, integer, text);
--   DROP FUNCTION IF EXISTS public.student_formations_hitos_gamificacion();
--   DROP FUNCTION IF EXISTS public.student_gamification_dia_hub();
--   DROP FUNCTION IF EXISTS public.student_missions_completadas_puntos();

CREATE TABLE IF NOT EXISTS public.student_gamification_config (
  tenant_id      UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  activa         BOOLEAN NOT NULL DEFAULT true,
  ranking_activo BOOLEAN NOT NULL DEFAULT false,
  puntos_hito    JSONB NOT NULL DEFAULT
    '{"acceso_entregado":10,"primera_conexion":20,"primer_modulo":30,"clase_asistida":20,"primer_resultado":50}'::jsonb,
  puntos_racha   INTEGER NOT NULL DEFAULT 5 CHECK (puntos_racha BETWEEN 0 AND 1000),
  racha_minima   INTEGER NOT NULL DEFAULT 3 CHECK (racha_minima BETWEEN 1 AND 365),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.student_missions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  description TEXT CHECK (description IS NULL OR char_length(description) <= 500),
  points      INTEGER NOT NULL CHECK (points BETWEEN 1 AND 1000),
  active      BOOLEAN NOT NULL DEFAULT true,
  created_by  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);

CREATE INDEX IF NOT EXISTS student_missions_tenant_active_idx
  ON public.student_missions (tenant_id, active);
CREATE INDEX IF NOT EXISTS student_missions_created_by_idx
  ON public.student_missions (created_by)
  WHERE created_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.student_gamification_days (
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id UUID NOT NULL,
  day          DATE NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, formation_id, day),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.student_gamification_points (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id UUID NOT NULL,
  source_key   TEXT NOT NULL CHECK (char_length(source_key) BETWEEN 1 AND 120),
  points       INTEGER NOT NULL CHECK (points BETWEEN 0 AND 100000),
  reason       TEXT NOT NULL CHECK (char_length(reason) BETWEEN 1 AND 200),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE,
  -- Clave única por alumno y origen: repetir el mismo hito, misión o día no duplica puntos.
  UNIQUE (tenant_id, formation_id, source_key)
);

CREATE TABLE IF NOT EXISTS public.student_gamification_optin (
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id UUID NOT NULL,
  alias        TEXT NOT NULL CHECK (char_length(alias) BETWEEN 1 AND 40),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, formation_id),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS public.student_mission_completions (
  tenant_id    UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  mission_id   UUID NOT NULL,
  formation_id UUID NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  PRIMARY KEY (tenant_id, mission_id, formation_id),
  FOREIGN KEY (tenant_id, mission_id)
    REFERENCES public.student_missions (tenant_id, id) ON DELETE CASCADE,
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS student_mission_completions_formation_idx
  ON public.student_mission_completions (tenant_id, formation_id);
CREATE INDEX IF NOT EXISTS student_mission_completions_created_by_idx
  ON public.student_mission_completions (created_by)
  WHERE created_by IS NOT NULL;

DROP TRIGGER IF EXISTS student_gamification_config_updated_at ON public.student_gamification_config;
CREATE TRIGGER student_gamification_config_updated_at
  BEFORE UPDATE ON public.student_gamification_config
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS student_missions_updated_at ON public.student_missions;
CREATE TRIGGER student_missions_updated_at
  BEFORE UPDATE ON public.student_missions
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS student_gamification_optin_updated_at ON public.student_gamification_optin;
CREATE TRIGGER student_gamification_optin_updated_at
  BEFORE UPDATE ON public.student_gamification_optin
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Suma puntos de forma idempotente por (subcuenta, formación, origen).
CREATE OR REPLACE FUNCTION public.student_gamification_registrar_puntos(
  p_tenant UUID,
  p_formation UUID,
  p_source TEXT,
  p_points INTEGER,
  p_reason TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_points IS NULL OR p_points <= 0 THEN
    RETURN;
  END IF;
  INSERT INTO public.student_gamification_points (tenant_id, formation_id, source_key, points, reason)
  VALUES (p_tenant, p_formation, p_source, p_points, left(p_reason, 200))
  ON CONFLICT (tenant_id, formation_id, source_key) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.student_gamification_registrar_puntos(UUID, UUID, TEXT, INTEGER, TEXT)
  FROM PUBLIC, anon, authenticated;

-- Al conseguir un hito: registra el día y suma los puntos configurados para ese hito.
CREATE OR REPLACE FUNCTION public.student_formations_hitos_gamificacion()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_activa BOOLEAN;
  v_puntos JSONB;
  v_pts INTEGER;
  v_dia DATE;
BEGIN
  SELECT activa, puntos_hito
    INTO v_activa, v_puntos
    FROM public.student_gamification_config
    WHERE tenant_id = NEW.tenant_id;
  IF NOT FOUND THEN
    v_activa := true;
    v_puntos := '{"acceso_entregado":10,"primera_conexion":20,"primer_modulo":30,"clase_asistida":20,"primer_resultado":50}'::jsonb;
  END IF;
  IF NOT COALESCE(v_activa, true) THEN
    RETURN NEW;
  END IF;

  v_dia := (COALESCE(NEW.achieved_at, now()) AT TIME ZONE 'UTC')::date;
  INSERT INTO public.student_gamification_days (tenant_id, formation_id, day)
  VALUES (NEW.tenant_id, NEW.formation_id, v_dia)
  ON CONFLICT DO NOTHING;

  v_pts := COALESCE((v_puntos ->> NEW.milestone)::integer, 0);
  PERFORM public.student_gamification_registrar_puntos(
    NEW.tenant_id,
    NEW.formation_id,
    'hito:' || NEW.milestone,
    v_pts,
    'Hito: ' || NEW.milestone
  );
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.student_formations_hitos_gamificacion() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS student_formation_milestones_gamificacion ON public.student_formation_milestones;
CREATE TRIGGER student_formation_milestones_gamificacion
  AFTER INSERT ON public.student_formation_milestones
  FOR EACH ROW EXECUTE FUNCTION public.student_formations_hitos_gamificacion();

-- Visita al hub: registra el día y, si la racha de días consecutivos alcanza la mínima, suma los
-- puntos de racha de ese día una sola vez.
CREATE OR REPLACE FUNCTION public.student_gamification_dia_hub()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_activa BOOLEAN;
  v_puntos_racha INTEGER;
  v_minima INTEGER;
  v_dia DATE;
  v_racha INTEGER;
  v_prev DATE;
BEGIN
  IF NEW.hub_last_view_at IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT activa, puntos_racha, racha_minima
    INTO v_activa, v_puntos_racha, v_minima
    FROM public.student_gamification_config
    WHERE tenant_id = NEW.tenant_id;
  IF NOT FOUND THEN
    v_activa := true;
    v_puntos_racha := 5;
    v_minima := 3;
  END IF;
  IF NOT COALESCE(v_activa, true) THEN
    RETURN NEW;
  END IF;

  v_dia := (NEW.hub_last_view_at AT TIME ZONE 'UTC')::date;
  INSERT INTO public.student_gamification_days (tenant_id, formation_id, day)
  VALUES (NEW.tenant_id, NEW.id, v_dia)
  ON CONFLICT DO NOTHING;

  v_racha := 1;
  v_prev := v_dia - 1;
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.student_gamification_days
      WHERE tenant_id = NEW.tenant_id AND formation_id = NEW.id AND day = v_prev
    ) THEN
      EXIT;
    END IF;
    v_racha := v_racha + 1;
    v_prev := v_prev - 1;
    EXIT WHEN v_racha > 3650;
  END LOOP;

  IF v_racha >= v_minima THEN
    PERFORM public.student_gamification_registrar_puntos(
      NEW.tenant_id,
      NEW.id,
      'racha:' || to_char(v_dia, 'YYYY-MM-DD'),
      v_puntos_racha,
      'Racha de ' || v_racha || ' días'
    );
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.student_gamification_dia_hub() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS student_formations_dia_hub ON public.student_formations;
CREATE TRIGGER student_formations_dia_hub
  AFTER UPDATE OF hub_last_view_at ON public.student_formations
  FOR EACH ROW
  WHEN (NEW.hub_last_view_at IS NOT NULL)
  EXECUTE FUNCTION public.student_gamification_dia_hub();

-- Misión completada: suma sus puntos; al quitarla o borrar la misión, retira sus puntos.
CREATE OR REPLACE FUNCTION public.student_missions_completadas_puntos()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_points INTEGER;
  v_title TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT points, title
      INTO v_points, v_title
      FROM public.student_missions
      WHERE id = NEW.mission_id AND tenant_id = NEW.tenant_id;
    IF NOT FOUND THEN
      RETURN NEW;
    END IF;
    PERFORM public.student_gamification_registrar_puntos(
      NEW.tenant_id,
      NEW.formation_id,
      'mision:' || NEW.mission_id,
      v_points,
      'Misión: ' || v_title
    );
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    DELETE FROM public.student_gamification_points
    WHERE tenant_id = OLD.tenant_id
      AND formation_id = OLD.formation_id
      AND source_key = 'mision:' || OLD.mission_id;
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.student_missions_completadas_puntos() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS student_mission_completions_puntos ON public.student_mission_completions;
CREATE TRIGGER student_mission_completions_puntos
  AFTER INSERT OR DELETE ON public.student_mission_completions
  FOR EACH ROW EXECUTE FUNCTION public.student_missions_completadas_puntos();

-- Backfill honesto de los hitos que ya existían: su día y sus puntos con la configuración vigente
-- (o la de por defecto si la subcuenta aún no tiene fila de configuración).
INSERT INTO public.student_gamification_days (tenant_id, formation_id, day)
SELECT m.tenant_id, m.formation_id, (m.achieved_at AT TIME ZONE 'UTC')::date
FROM public.student_formation_milestones m
ON CONFLICT DO NOTHING;

INSERT INTO public.student_gamification_points (tenant_id, formation_id, source_key, points, reason)
SELECT
  m.tenant_id,
  m.formation_id,
  'hito:' || m.milestone,
  COALESCE(
    (COALESCE(
      c.puntos_hito,
      '{"acceso_entregado":10,"primera_conexion":20,"primer_modulo":30,"clase_asistida":20,"primer_resultado":50}'::jsonb
    ) ->> m.milestone)::integer,
    0
  ),
  'Hito: ' || m.milestone
FROM public.student_formation_milestones m
LEFT JOIN public.student_gamification_config c ON c.tenant_id = m.tenant_id
WHERE COALESCE(c.activa, true)
  AND COALESCE(
    (COALESCE(
      c.puntos_hito,
      '{"acceso_entregado":10,"primera_conexion":20,"primer_modulo":30,"clase_asistida":20,"primer_resultado":50}'::jsonb
    ) ->> m.milestone)::integer,
    0
  ) > 0
ON CONFLICT (tenant_id, formation_id, source_key) DO NOTHING;

-- Acceso solo por rutas de servidor con service-role y `tenant_id` explícito.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'student_gamification_config',
    'student_missions',
    'student_gamification_days',
    'student_gamification_points',
    'student_gamification_optin',
    'student_mission_completions'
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
