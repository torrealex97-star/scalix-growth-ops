-- P7 — La plataforma de formación puede ser cualquiera (GoHighLevel, Hotmart, HubSpot, Skool, Whop,
-- propia u otra). Amplía el CHECK de `source_platform` en la ficha del cliente y el de `platform`
-- en la prioridad de conectores (y su rango 1..7). Aditiva e idempotente.
--
-- Estado: PENDIENTE de aplicar en producción. Mientras no se aplique, las fichas con Hotmart o
-- HubSpot no se pueden guardar en la base; el resto de valores siguen funcionando igual.
-- Marcha atrás: restaurar los CHECK anteriores (solo si no hay filas con los valores nuevos).

ALTER TABLE public.student_formations
  DROP CONSTRAINT IF EXISTS student_formations_source_platform_check;
ALTER TABLE public.student_formations
  ADD CONSTRAINT student_formations_source_platform_check
  CHECK (source_platform IN ('ghl', 'hotmart', 'hubspot', 'skool', 'whop', 'propia', 'otra'));

ALTER TABLE public.student_source_connectors
  DROP CONSTRAINT IF EXISTS student_source_connectors_platform_check;
ALTER TABLE public.student_source_connectors
  ADD CONSTRAINT student_source_connectors_platform_check
  CHECK (platform IN ('ghl', 'hotmart', 'hubspot', 'skool', 'whop', 'propia', 'otra'));

ALTER TABLE public.student_source_connectors
  DROP CONSTRAINT IF EXISTS student_source_connectors_priority_check;
ALTER TABLE public.student_source_connectors
  ADD CONSTRAINT student_source_connectors_priority_check CHECK (priority BETWEEN 1 AND 7);

NOTIFY pgrst, 'reload schema';
