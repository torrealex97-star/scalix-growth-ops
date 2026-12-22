-- Endurecimiento de capturas de llamada (revisión de CC-2, 22-dic-2026). Idempotente.
--
-- Hallazgos de la revisión:
--   1. El bucket solo se usa desde el servidor: enlaces firmados de subida (token de un solo uso) y
--      de lectura (60 s). Las políticas de storage.objects para authenticated sobraban y dejaban a
--      cualquier miembro de la subcuenta firmar o borrar capturas si conocía la ruta. Se quitan.
--   2. El bucket no limitaba tamaño ni formato a nivel de Storage. Se fijan 8 MB y los MIME
--      admitidos, igual que la validación del servidor.
--   3. El bloqueo del cambio de estado con una captura pendiente vivía solo en la aplicación: dos
--      pestañas a la vez podían colarse. Un trigger lo garantiza también en la base de datos (sin
--      estorbar a la reasignación, que cambia de caller en el mismo UPDATE).
--
-- Sin DDL destructivo: solo límites del bucket, borrado de políticas propias y un trigger.

UPDATE storage.buckets
SET public = false,
    file_size_limit = 8388608,
    allowed_mime_types = ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/heic']
WHERE id = 'capturas-llamadas';

DROP POLICY IF EXISTS "capturas-llamadas_tenant_select" ON storage.objects;
DROP POLICY IF EXISTS "capturas-llamadas_tenant_insert" ON storage.objects;
DROP POLICY IF EXISTS "capturas-llamadas_tenant_delete" ON storage.objects;

CREATE OR REPLACE FUNCTION public.cold_calling_evidencia_pendiente_bloquea()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.cold_calling_evidences e
    WHERE e.tenant_id = NEW.tenant_id
      AND e.assignment_id = NEW.id
      AND e.status = 'pendiente'
  ) THEN
    RAISE EXCEPTION 'Hay una captura de llamada pendiente de subir. Complétala o quítala antes de cambiar el estado.';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.cold_calling_evidencia_pendiente_bloquea() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS cold_calling_assignments_evidencia_pendiente ON public.cold_calling_assignments;
CREATE TRIGGER cold_calling_assignments_evidencia_pendiente
  BEFORE UPDATE OF status ON public.cold_calling_assignments
  FOR EACH ROW
  WHEN (NEW.status IS DISTINCT FROM OLD.status AND NEW.caller_id = OLD.caller_id)
  EXECUTE FUNCTION public.cold_calling_evidencia_pendiente_bloquea();
