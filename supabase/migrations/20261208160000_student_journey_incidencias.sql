-- ESTADO: APLICADA en producción el 2026-12-08 (dry-run `BEGIN … ROLLBACK`: el catálogo quedó con 10 pasos, con
-- «Devoluciones» en 8 e «Impagos» en 9; registrada en supabase_migrations.schema_migrations con esta misma versión).
--
-- Categoría «Incidencias» (8-dic-2026): dos pasos para las alumnas que se salen del camino feliz —devoluciones e
-- impagos—. Van al final del pipeline y no son cierre: `is_terminal` sigue siendo solo de «Formación Finalizada».
--
-- Se insertan en el catálogo de cada subcuenta que YA tiene pasos, no solo en la semilla: la semilla únicamente siembra
-- subcuentas vacías, y las que están en marcha no volverían a pasar por ella. `ON CONFLICT (tenant_id, journey, slug)`
-- hace la migración idempotente (la clave de sembrado es la misma que usa la ruta del catálogo).
--
-- Posiciones: `max(position) + 1` y `+ 2` por journey, calculadas en la misma sentencia sobre el estado previo al
-- INSERT, así que las dos entran seguidas y detrás de lo que ya hubiera (aunque alguien hubiera añadido pasos a mano).
--
-- Marcha atrás: DELETE FROM public.student_journey_steps WHERE slug IN ('devoluciones', 'impagos') AND category =
--   'Incidencias' AND NOT EXISTS (SELECT 1 FROM public.student_journey_progress g WHERE g.step_id = student_journey_steps.id);

INSERT INTO public.student_journey_steps (tenant_id, journey, category, slug, name, position)
SELECT c.tenant_id,
       c.journey,
       v.category,
       v.slug,
       v.name,
       (SELECT coalesce(max(p2.position), -1)
          FROM public.student_journey_steps p2
         WHERE p2.tenant_id = c.tenant_id
           AND p2.journey = c.journey) + v.desplazamiento
FROM (SELECT DISTINCT tenant_id, journey FROM public.student_journey_steps) c
-- `offset` es palabra reservada en Postgres: la columna del VALUES se llama `desplazamiento`.
CROSS JOIN (VALUES ('Incidencias', 'devoluciones', 'Devoluciones', 1),
                   ('Incidencias', 'impagos', 'Impagos', 2)) AS v(category, slug, name, desplazamiento)
ON CONFLICT (tenant_id, journey, slug) DO NOTHING;
