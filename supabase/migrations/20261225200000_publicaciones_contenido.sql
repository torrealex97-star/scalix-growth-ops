-- ESTADO: APLICADA en producción el 2026-12-25, registrada en schema_migrations con esta versión.
--
-- Publicar una pieza de contenido en redes: qué vídeo se aprobó, quién, para cuándo, en qué red y cómo acabó.
--
-- Una fila por pieza y red. El índice único impide que la misma pieza salga dos veces en la misma red: solo una
-- publicación fallida o cancelada deja volver a intentarlo.
-- RLS activada y sin permisos para anon/authenticated: se llega solo por rutas de servidor, que filtran por `tenant_id`
-- y exigen un rol que pueda aprobar. Así el editor no puede aprobar lo suyo escribiendo en la tabla.
--
-- Aditiva. Marcha atrás: DROP TABLE IF EXISTS public.publicaciones_contenido;

CREATE TABLE public.publicaciones_contenido (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  -- Si se borra la pieza queda el registro de lo que salió.
  content_item_id  UUID REFERENCES public.content_items(id) ON DELETE SET NULL,
  red              TEXT NOT NULL CHECK (red IN ('instagram', 'youtube')),
  estado           TEXT NOT NULL DEFAULT 'programada'
                   CHECK (estado IN ('programada', 'enviando', 'publicada', 'fallida', 'dudosa', 'cancelada')),
  -- El vídeo exacto que se aprobó: si la pieza cambia de vídeo, esta aprobación no vale.
  video_url        TEXT NOT NULL,
  titulo           TEXT CHECK (char_length(titulo) <= 100),
  texto            TEXT NOT NULL DEFAULT '' CHECK (char_length(texto) <= 4900),
  programada_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  aprobada_por     UUID REFERENCES public.users(id) ON DELETE SET NULL,
  aprobada_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Contenedor de Instagram o sesión de subida de YouTube: permite preguntar si salió antes de repetir nada.
  envio_ref        TEXT,
  intento_at       TIMESTAMPTZ,
  reservada_hasta  TIMESTAMPTZ,
  fallos           SMALLINT NOT NULL DEFAULT 0,
  externo_id       TEXT,
  enlace           TEXT,
  aviso            TEXT CHECK (char_length(aviso) <= 500),
  publicada_at     TIMESTAMPTZ
);

CREATE UNIQUE INDEX publicaciones_contenido_una_por_red
  ON public.publicaciones_contenido (content_item_id, red) WHERE estado NOT IN ('fallida', 'cancelada');
CREATE INDEX publicaciones_contenido_pendientes_idx
  ON public.publicaciones_contenido (programada_at) WHERE estado IN ('programada', 'enviando');
CREATE INDEX publicaciones_contenido_tenant_idx ON public.publicaciones_contenido (tenant_id, aprobada_at DESC);
CREATE INDEX publicaciones_contenido_pieza_idx ON public.publicaciones_contenido (content_item_id);
CREATE INDEX publicaciones_contenido_aprobada_por_idx
  ON public.publicaciones_contenido (aprobada_por) WHERE aprobada_por IS NOT NULL;

ALTER TABLE public.publicaciones_contenido ENABLE ROW LEVEL SECURITY;
CREATE POLICY publicaciones_contenido_aislamiento ON public.publicaciones_contenido AS RESTRICTIVE FOR ALL TO authenticated
  USING (tenant_id IN (SELECT public.auth_tenant_ids()))
  WITH CHECK (tenant_id IN (SELECT public.auth_tenant_ids()));
REVOKE ALL ON public.publicaciones_contenido FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.publicaciones_contenido TO service_role;
