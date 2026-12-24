-- ESTADO: APLICADA en producción el 2026-12-24 (fichas K-04 y K-05), registrada en schema_migrations con esta versión.
-- Ensayo revertido antes de aplicar: tres columnas nuevas, sin valores, RLS y las ocho políticas intactas.
--
-- El vídeo grabado, su portada y los cortes propuestos de cada pieza. Heredan el RLS de content_items; no hacen falta
-- índices porque nunca se filtra por ellas. `video_cuts` puede pesar: no se pide en los listados, solo al abrir la pieza.
--
-- Marcha atrás (pierde los enlaces guardados): ALTER TABLE public.content_items DROP COLUMN video_url,
-- DROP COLUMN video_thumbnail_url, DROP COLUMN video_cuts;

ALTER TABLE public.content_items
  ADD COLUMN video_url text,
  ADD COLUMN video_thumbnail_url text,
  ADD COLUMN video_cuts jsonb;
