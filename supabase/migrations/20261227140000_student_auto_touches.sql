-- P7-bis — Toques automáticos a clientes: bienvenida (día 1), mensaje humano (día 3) y recordatorio (día 7).
--
--   · `student_auto_touch_settings` guarda el interruptor global por subcuenta. Si no hay fila, está
--     DESACTIVADO (fail-closed): nada sale sin activarlo expresamente.
--   · `student_auto_touch_optouts` permite excluir a un cliente concreto. Si no tiene fila, hereda
--     el global (activado); si tiene fila, no recibe toques. El global apagado manda sobre todos.
--   · `student_auto_touch_log` registra cada toque con clave única `(tenant_id, formation_id, touch_key)`.
--     El cron reclama la fila (estado `sending`) ANTES de enviar: repetir la pasada no duplica correos.
--     Si el envío falla, queda `failed` y se reintenta como máximo 3 veces.
--
-- Seguridad:
--   · Tablas con `tenant_id`, RLS RESTRICTIVE por subcuenta y ningún grant a anon/authenticated.
--     Acceso solo por rutas de servidor y el cron (service-role, `tenant_id` explícito).
--   · FK compuesta `(tenant_id, formation_id)` para que un registro no cuelgue de una formación
--     de otra subcuenta.
--
-- Estado: PENDIENTE de aplicar en producción. Aditiva e idempotente. Marcha atrás:
--   DROP TABLE IF EXISTS public.student_auto_touch_optouts;
--   DROP TABLE IF EXISTS public.student_auto_touch_log;
--   DROP TABLE IF EXISTS public.student_auto_touch_settings;

CREATE TABLE IF NOT EXISTS public.student_auto_touch_settings (
  tenant_id   UUID PRIMARY KEY REFERENCES public.tenants(id) ON DELETE CASCADE,
  enabled     BOOLEAN NOT NULL DEFAULT false,
  updated_by  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS student_auto_touch_settings_updated_by_idx
  ON public.student_auto_touch_settings (updated_by)
  WHERE updated_by IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.student_auto_touch_log (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id  UUID NOT NULL,
  touch_key     TEXT NOT NULL CHECK (touch_key IN ('day_1', 'day_3', 'day_7')),
  status        TEXT NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  attempts      INTEGER NOT NULL DEFAULT 1 CHECK (attempts BETWEEN 1 AND 3),
  last_error    TEXT CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  claimed_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  sent_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE,
  -- Un toque por cliente y día de secuencia: el registro es la idempotencia del envío.
  UNIQUE (tenant_id, formation_id, touch_key)
);

-- Búsqueda de envíos por formación para la pantalla de estado.
CREATE INDEX IF NOT EXISTS student_auto_touch_log_formation_idx
  ON public.student_auto_touch_log (tenant_id, formation_id);
-- Reintentos pendientes / barrido por estado.
CREATE INDEX IF NOT EXISTS student_auto_touch_log_status_idx
  ON public.student_auto_touch_log (status, claimed_at);

-- Clientes excluidos de los toques. Sin fila = activado (hereda el interruptor global).
CREATE TABLE IF NOT EXISTS public.student_auto_touch_optouts (
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  formation_id  UUID NOT NULL,
  created_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, formation_id),
  FOREIGN KEY (tenant_id, formation_id)
    REFERENCES public.student_formations (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS student_auto_touch_optouts_created_by_idx
  ON public.student_auto_touch_optouts (created_by)
  WHERE created_by IS NOT NULL;

DROP TRIGGER IF EXISTS student_auto_touch_settings_updated_at ON public.student_auto_touch_settings;
CREATE TRIGGER student_auto_touch_settings_updated_at
  BEFORE UPDATE ON public.student_auto_touch_settings
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

DROP TRIGGER IF EXISTS student_auto_touch_log_updated_at ON public.student_auto_touch_log;
CREATE TRIGGER student_auto_touch_log_updated_at
  BEFORE UPDATE ON public.student_auto_touch_log
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

-- Acceso solo por rutas de servidor con service-role y `tenant_id` explícito.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['student_auto_touch_settings', 'student_auto_touch_log', 'student_auto_touch_optouts'] LOOP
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
