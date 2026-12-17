-- ESTADO: APLICADA en producción el 2026-12-07 (dry-run BEGIN … ROLLBACK previo; registrada en
-- supabase_migrations.schema_migrations con esta misma versión).
--
-- Journey del alumno (7-dic-2026): el pipeline por el que avanza cada alumn@ — onboarding, los roleplays, captación de
-- proyectos, caso de éxito grabado, formación finalizada. La pantalla Alumnos lo pinta como listado y como kanban, y
-- este es el único sitio donde se guarda «en qué paso va cada venta»: no se duplica en `sales` ni en `contacts`.
--
-- Por qué dos tablas y no una columna de texto en `sales`:
--   · `student_journey_steps` guarda el CATÁLOGO por subcuenta (journey + categoría + paso + orden). Cambiar un nombre
--     o reordenar no reescribe una fila por alumno, y el kanban no depende de que el nombre del paso esté escrito igual
--     en 40 ventas.
--   · `student_journey_progress` guarda SOLO el paso actual de cada venta (una fila como máximo), con quién lo movió y
--     cuándo. El histórico de movimientos no se duplica aquí: va a `audit_logs` (entity_type 'sale').
--
-- Aditivo e idempotente: dos tablas nuevas, ningún ALTER sobre tablas existentes. `sales` y `contacts` no se tocan.
-- Marcha atrás: DROP TABLE public.student_journey_progress; DROP TABLE public.student_journey_steps;
-- (no hay datos previos que reconstruir: el modelo nace con esta migración).

CREATE TABLE IF NOT EXISTS public.student_journey_steps (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  -- El pipeline al que pertenece el paso. Hoy solo hay uno por subcuenta («Formación»), pero el modelo admite varios
  -- journeys y la pantalla ya filtra por él.
  journey     TEXT NOT NULL CHECK (char_length(journey) BETWEEN 1 AND 80),
  -- Agrupación visible en el filtro y en el kanban: «Onboarding», «Roleplay», «Captación»…
  category    TEXT NOT NULL CHECK (char_length(category) BETWEEN 1 AND 80),
  -- Clave estable del paso: permite renombrar el nombre visible sin tocar el progreso de nadie.
  slug        TEXT NOT NULL CHECK (slug ~ '^[a-z0-9_]{1,60}$'),
  name        TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  position    INTEGER NOT NULL DEFAULT 0,
  -- Paso de cierre (p. ej. «Formación Finalizada»): el kanban lo marca como final, no lo esconde.
  is_terminal BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- FK compuesta: el progreso de una subcuenta no puede apuntar al paso de otra.
  UNIQUE (tenant_id, id),
  -- Clave de sembrado idempotente: la primera visita siembra los pasos y una segunda no duplica nada.
  UNIQUE (tenant_id, journey, slug)
);

CREATE TABLE IF NOT EXISTS public.student_journey_progress (
  tenant_id UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  -- La venta es la matrícula (el alumno es `sales.contact_id`). `sales.id` es PK global, así que la FK sola no cruza
  -- subcuentas; el tenant_id se filtra además en cada consulta y la política RLS es RESTRICTIVE.
  sale_id   UUID NOT NULL REFERENCES public.sales(id) ON DELETE CASCADE,
  step_id   UUID NOT NULL,
  moved_by  UUID REFERENCES public.users(id) ON DELETE SET NULL,
  moved_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Un paso actual por venta: mover a un alumno actualiza su fila, no acumula filas.
  PRIMARY KEY (tenant_id, sale_id),
  FOREIGN KEY (tenant_id, step_id) REFERENCES public.student_journey_steps (tenant_id, id) ON DELETE RESTRICT
);

-- Columnas del kanban: pasos de un journey en orden.
CREATE INDEX IF NOT EXISTS student_journey_steps_journey_pos_idx
  ON public.student_journey_steps (tenant_id, journey, position);
-- FK (tenant_id, step_id): sin este índice, borrar un paso recorrería la tabla de progreso entera.
CREATE INDEX IF NOT EXISTS student_journey_progress_step_idx
  ON public.student_journey_progress (tenant_id, step_id);
-- FK moved_by (ON DELETE SET NULL).
CREATE INDEX IF NOT EXISTS student_journey_progress_moved_by_idx
  ON public.student_journey_progress (moved_by) WHERE moved_by IS NOT NULL;

-- Acceso SOLO por las rutas de servidor con service-role y `tenant_id` explícito (mismo patrón que las tablas de
-- formación): RLS RESTRICTIVE como red de seguridad, y sin grants a anon/authenticated. El navegador no lee ni escribe
-- estas tablas directamente, así que no hay ninguna superficie nueva de PostgREST.
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['student_journey_steps', 'student_journey_progress'] LOOP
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
