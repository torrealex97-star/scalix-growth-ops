-- Capturas de llamada de cold calling (CC-2 del plan 2026-12, docs/PLAN_MEJORAS_IAWINERS.md).
-- Idempotente.
--
-- Qué añade:
--   · `cold_calling_evidences` — captura (imagen) que la cold caller sube como prueba de una
--     llamada. Estados: `pendiente` (subida aún sin confirmar; BLOQUEA el cambio de estado del
--     lead), `subida` (lista para revisión MANUAL, sin IA), `aprobada` y `rechazada`.
--     La revisión guarda reviewed_by y reviewed_at; se aprueba o rechaza a mano desde el panel.
--   · Bucket privado `capturas-llamadas`: la ruta es IDEMPOTENTE
--     `<tenant_id>/<assignment_id>/<evidence_id>.<ext>`. Solo puede haber UNA captura pendiente por
--     lead: reintentar la subida (caída de red) reutiliza la MISMA fila y la misma ruta, así no se
--     duplican capturas ni archivos.
--   · RLS: política RESTRICTIVE por subcuenta y sin GRANT para anon/authenticated (el acceso es
--     solo por las rutas de servidor), igual que el resto de tablas de cold calling.

CREATE TABLE IF NOT EXISTS public.cold_calling_evidences (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  launch_id     UUID NOT NULL REFERENCES public.launches(id) ON DELETE CASCADE,
  assignment_id UUID NOT NULL REFERENCES public.cold_calling_assignments(id) ON DELETE CASCADE,
  caller_id     UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT,
  -- Ruta dentro del bucket privado, siempre bajo '<tenant_id>/<assignment_id>/<evidence_id>.<ext>'.
  storage_path  TEXT NOT NULL,
  file_name     TEXT NOT NULL,
  mime_type     TEXT NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/heic')),
  size_bytes    BIGINT NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 8388608),
  status        TEXT NOT NULL DEFAULT 'pendiente'
                  CHECK (status IN ('pendiente', 'subida', 'aprobada', 'rechazada')),
  uploaded_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_by   UUID REFERENCES public.users(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cold_calling_evidences_ruta_subcuenta CHECK (storage_path LIKE tenant_id::text || '/%'),
  -- Una captura revisada dice quién y cuándo; una pendiente o recién subida no puede decirlo.
  CONSTRAINT cold_calling_evidences_revision_coherente CHECK (
    (status IN ('pendiente', 'subida') AND reviewed_at IS NULL AND reviewed_by IS NULL)
    OR (status IN ('aprobada', 'rechazada') AND reviewed_at IS NOT NULL)
  )
);

-- Ruta idempotente: dos intentos con la misma ruta no crean dos filas.
CREATE UNIQUE INDEX IF NOT EXISTS cold_calling_evidences_ruta_key
  ON public.cold_calling_evidences (tenant_id, storage_path);
-- Solo una captura pendiente por lead: el reintento reutiliza la fila existente.
CREATE UNIQUE INDEX IF NOT EXISTS cold_calling_evidences_pendiente_por_lead
  ON public.cold_calling_evidences (assignment_id)
  WHERE status = 'pendiente';
-- Lecturas de la pantalla de la cold caller y del panel del equipo.
CREATE INDEX IF NOT EXISTS cold_calling_evidences_lead_idx
  ON public.cold_calling_evidences (tenant_id, launch_id, assignment_id, created_at DESC);
CREATE INDEX IF NOT EXISTS cold_calling_evidences_caller_idx
  ON public.cold_calling_evidences (tenant_id, launch_id, caller_id, created_at DESC);
-- Índices líderes de todas las FK (evita el advisor unindexed_foreign_keys).
CREATE INDEX IF NOT EXISTS cold_calling_evidences_assignment_fk_idx
  ON public.cold_calling_evidences (assignment_id);
CREATE INDEX IF NOT EXISTS cold_calling_evidences_caller_fk_idx
  ON public.cold_calling_evidences (caller_id);
CREATE INDEX IF NOT EXISTS cold_calling_evidences_launch_fk_idx
  ON public.cold_calling_evidences (launch_id);
CREATE INDEX IF NOT EXISTS cold_calling_evidences_uploaded_by_fk_idx
  ON public.cold_calling_evidences (uploaded_by)
  WHERE uploaded_by IS NOT NULL;
CREATE INDEX IF NOT EXISTS cold_calling_evidences_reviewed_by_fk_idx
  ON public.cold_calling_evidences (reviewed_by)
  WHERE reviewed_by IS NOT NULL;

DROP TRIGGER IF EXISTS cold_calling_evidences_updated_at ON public.cold_calling_evidences;
CREATE TRIGGER cold_calling_evidences_updated_at
  BEFORE UPDATE ON public.cold_calling_evidences
  FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();

ALTER TABLE public.cold_calling_evidences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cold_calling_evidences FROM anon, authenticated;

DROP POLICY IF EXISTS cold_calling_evidences_tenant_isolation ON public.cold_calling_evidences;
CREATE POLICY cold_calling_evidences_tenant_isolation ON public.cold_calling_evidences
  AS RESTRICTIVE FOR ALL
  USING (tenant_id IN (SELECT public.auth_tenant_ids()) OR (SELECT public.is_super_admin()))
  WITH CHECK (tenant_id IN (SELECT public.auth_tenant_ids()) OR (SELECT public.is_super_admin()));

-- Bucket privado propio. La lectura se firma en el servidor con vida corta (60 s) y la subida usa
-- un enlace firmado de un solo uso; las políticas de storage mantienen la convención por subcuenta.
INSERT INTO storage.buckets (id, name, public)
VALUES ('capturas-llamadas', 'capturas-llamadas', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "capturas-llamadas_tenant_select" ON storage.objects;
DROP POLICY IF EXISTS "capturas-llamadas_tenant_insert" ON storage.objects;
DROP POLICY IF EXISTS "capturas-llamadas_tenant_delete" ON storage.objects;

CREATE POLICY "capturas-llamadas_tenant_select" ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'capturas-llamadas'
    AND ((storage.foldername(name))[1] IN (SELECT public.auth_tenant_ids()::text) OR public.is_super_admin())
  );
CREATE POLICY "capturas-llamadas_tenant_insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'capturas-llamadas'
    AND ((storage.foldername(name))[1] IN (SELECT public.auth_tenant_ids()::text) OR public.is_super_admin())
  );
CREATE POLICY "capturas-llamadas_tenant_delete" ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'capturas-llamadas'
    AND ((storage.foldername(name))[1] IN (SELECT public.auth_tenant_ids()::text) OR public.is_super_admin())
  );
