-- P2 — Journey 0 → éxito, señales de inactividad, bandeja «necesitan atención» y reactivación.
--
-- Extiende la ficha de formación (P1) sin duplicar alumnos, ventas ni tareas:
--   · `student_formations` gana las marcas de visita al hub (`hub_first_view_at`, `hub_last_view_at`,
--     `hub_tracking_since`) para medir «sin entrar al hub» con fechas reales; si no hay histórico
--     suficiente la señal dirá «sin datos», nunca un cero.
--   · `student_formation_milestones` guarda un hito por formación (clave única) con origen
--     automático o manual. Los hitos automáticos (`acceso_entregado`, `primera_conexion`) los
--     escribe un trigger a partir de `access_url` y de la primera visita al hub; los manuales
--     (`primer_modulo`, `clase_asistida`, `primer_resultado`) se marcan desde la bandeja.
--   · `student_outreach_log` registra cada contacto de reactivación (canal, plantilla, mensaje,
--     resultado y notas). No envía correo ni WhatsApp por sí sola: la pantalla abre el canal y aquí
--     queda el registro de lo hecho.
--   · Índice único parcial en `tasks` para las tareas creadas desde la bandeja
--     (`source` con prefijo `alumno_atencion:`): reintentar no duplica la tarea.
--
-- Seguridad:
--   · Las tablas nuevas tienen `tenant_id`, RLS RESTRICTIVE por subcuenta y ningún grant a
--     anon/authenticated. El acceso va por rutas de servidor con service-role y `tenant_id`
--     explícito.
--   · FKs compuestas `(tenant_id, formation_id)` para que un hito o un contacto no cuelguen de una
--     formación de otra subcuenta.
--
-- Estado: aplicada y registrada en producción el 2026-12-22 (dry-run con rollback antes).
-- Sonda: migración en `schema_migrations`, columnas de hub, tablas con RLS RESTRICTIVE, trigger de
-- hitos, índice único de tareas y sin grants a anon/authenticated; 0 hitos previos que rellenar.
-- Aditiva e idempotente. Marcha atrás:
--   DROP INDEX IF EXISTS public.tasks_alumno_atencion_uidx;
--   DROP TABLE IF EXISTS public.student_outreach_log;
--   DROP TABLE IF EXISTS public.student_formation_milestones;
--   DROP FUNCTION IF EXISTS public.student_formations_hitos_automaticos();
--   ALTER TABLE public.student_formations DROP COLUMN IF EXISTS hub_tracking_since,
--     DROP COLUMN IF EXISTS hub_last_view_at, DROP COLUMN IF EXISTS hub_first_view_at;

ALTER TABLE public.student_formations
  ADD COLUMN IF NOT EXISTS hub_first_view_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS hub_last_view_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS hub_tracking_since TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.student_formation_milestones (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id  UUID NOT NULL,
  milestone     TEXT NOT NULL
                  CHECK (milestone IN (
                    'acceso_entregado',
                    'primera_conexion',
                    'primer_modulo',
                    'clase_asistida',
                    'primer_resultado'
                  )),
  achieved_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  source        TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('auto', 'manual')),
  created_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE,
  -- Un hito por formación: repetir la marca no duplica ni pisa la fecha original.
  UNIQUE (tenant_id, formation_id, milestone)
);

CREATE INDEX IF NOT EXISTS student_formation_milestones_formation_idx
  ON public.student_formation_milestones (tenant_id, formation_id);
CREATE INDEX IF NOT EXISTS student_formation_milestones_created_by_idx
  ON public.student_formation_milestones (created_by)
  WHERE created_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.student_outreach_log (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id  UUID NOT NULL,
  channel       TEXT NOT NULL CHECK (channel IN ('email', 'whatsapp')),
  template_key  TEXT NOT NULL CHECK (char_length(template_key) BETWEEN 1 AND 60),
  message       TEXT NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  outcome       TEXT NOT NULL
                  CHECK (outcome IN ('enviado', 'sin_respuesta', 'respondido', 'reactivado', 'no_interesado')),
  notes         TEXT CHECK (notes IS NULL OR char_length(notes) <= 1000),
  contacted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS student_outreach_log_formation_idx
  ON public.student_outreach_log (tenant_id, formation_id, contacted_at DESC);
CREATE INDEX IF NOT EXISTS student_outreach_log_created_by_idx
  ON public.student_outreach_log (created_by)
  WHERE created_by IS NOT NULL;

-- Hitos automáticos: acceso entregado (hay enlace de acceso) y primera conexión (primera visita al
-- hub). Se ejecuta como dueño de la tabla para que el trigger funcione aunque la escritura venga de
-- una ruta con service-role; el trigger no acepta datos de fuera.
CREATE OR REPLACE FUNCTION public.student_formations_hitos_automaticos()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.access_url IS NOT NULL THEN
    INSERT INTO public.student_formation_milestones
      (tenant_id, formation_id, milestone, achieved_at, source)
    VALUES
      (NEW.tenant_id, NEW.id, 'acceso_entregado', COALESCE(NEW.updated_at, NEW.created_at, now()), 'auto')
    ON CONFLICT (tenant_id, formation_id, milestone) DO NOTHING;
  END IF;

  IF NEW.hub_first_view_at IS NOT NULL THEN
    INSERT INTO public.student_formation_milestones
      (tenant_id, formation_id, milestone, achieved_at, source)
    VALUES
      (NEW.tenant_id, NEW.id, 'primera_conexion', NEW.hub_first_view_at, 'auto')
    ON CONFLICT (tenant_id, formation_id, milestone) DO NOTHING;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.student_formations_hitos_automaticos() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS student_formations_hitos_automaticos ON public.student_formations;
CREATE TRIGGER student_formations_hitos_automaticos
  AFTER INSERT OR UPDATE OF access_url, hub_first_view_at ON public.student_formations
  FOR EACH ROW EXECUTE FUNCTION public.student_formations_hitos_automaticos();

-- Backfill de hitos automáticos para las formaciones que ya existían antes de esta migración.
INSERT INTO public.student_formation_milestones
  (tenant_id, formation_id, milestone, achieved_at, source)
SELECT f.tenant_id, f.id, 'acceso_entregado', COALESCE(f.updated_at, f.created_at), 'auto'
FROM public.student_formations f
WHERE f.access_url IS NOT NULL
ON CONFLICT (tenant_id, formation_id, milestone) DO NOTHING;

INSERT INTO public.student_formation_milestones
  (tenant_id, formation_id, milestone, achieved_at, source)
SELECT f.tenant_id, f.id, 'primera_conexion', f.hub_first_view_at, 'auto'
FROM public.student_formations f
WHERE f.hub_first_view_at IS NOT NULL
ON CONFLICT (tenant_id, formation_id, milestone) DO NOTHING;

-- Una tarea de atención por formación y regla. El prefijo `alumno_atencion:` distingue estas tareas
-- de las manuales; el índice parcial hace idempotente el botón «Crear tarea».
CREATE UNIQUE INDEX IF NOT EXISTS tasks_alumno_atencion_uidx
  ON public.tasks (tenant_id, source)
  WHERE source LIKE 'alumno_atencion:%' AND stage <> 'hecho';

-- Acceso solo por rutas de servidor con service-role y `tenant_id` explícito.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['student_formation_milestones', 'student_outreach_log'] LOOP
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
