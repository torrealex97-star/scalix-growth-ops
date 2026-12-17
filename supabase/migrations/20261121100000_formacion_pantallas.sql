-- ESTADO: NO APLICADA en producción. Pendiente de dry-run + confirmación expresa (CLAUDE.md).
--
-- Pantallas de la formación (21-nov-2026): cada lección puede señalar los paneles de la propia app (su dashboard, CRM,
-- comisiones, cobros…) que la persona debe abrir mientras la sigue. Así la formación no es solo un vídeo: lleva a la
-- pantalla donde se hace lo que explica. Los paneles NO se duplican aquí: se guarda la ruta interna (`/dashboard`,
-- `/comisiones`) y el catálogo vive en `lib/formacion/pantallas.ts`, que se alimenta de `NAV_PAGES`. Si una pantalla
-- cambia de ruta, se cambia en un solo sitio.
--
-- Aditivo e idempotente: una columna nueva y una restricción que solo valida su forma. No toca datos existentes (las
-- lecciones de hoy quedan con `panel_hrefs` NULL = sin pantallas, que es como se comportaban).
--
-- Marcha atrás: ALTER TABLE public.training_lessons DROP COLUMN panel_hrefs; (se pierde solo la selección de pantallas).

ALTER TABLE public.training_lessons ADD COLUMN IF NOT EXISTS panel_hrefs TEXT[];

-- Defensa en profundidad: aunque algo escriba sin pasar por `lib/formacion/pantallas.ts`, la columna solo puede contener
-- rutas internas (una barra inicial, sin esquema ni host, sin `..`), como máximo 12 y sin elementos vacíos. Se valida el
-- array entero con `array_to_string` porque un CHECK no admite subconsultas. La clase de caracteres admite `.`, así que
-- `..` se bloquea aparte: en una ruta interna legítima no aparece y en una travesía sí (lo detectó el dry-run del 27-nov).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.training_lessons'::regclass
      AND conname = 'training_lessons_panel_hrefs_check'
  ) THEN
    ALTER TABLE public.training_lessons
      ADD CONSTRAINT training_lessons_panel_hrefs_check
      CHECK (
        panel_hrefs IS NULL
        OR (
          cardinality(panel_hrefs) BETWEEN 1 AND 12
          AND array_to_string(panel_hrefs, ',') ~ '^/[a-z0-9/?=_.-]+(,/[a-z0-9/?=_.-]+)*$'
          AND array_to_string(panel_hrefs, ',') !~ '\.\.'
        )
      );
  END IF;
END $$;
