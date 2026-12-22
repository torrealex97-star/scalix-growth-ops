-- P5 (corrección) — Una sola solicitud de reseña por formación.
--
-- La solicitud manual (`manual`) y la automática (`primer_resultado`) podían coexistir si el equipo
-- pedía la reseña antes de que el alumno consiguiera el hito. Ahora el trigger automático no crea
-- otra solicitud si la formación ya tiene cualquier reseña (pedida a mano, recibida o moderada).
--
-- Aditiva e idempotente. Marcha atrás: restaurar la función de 20261222230000_student_reviews_p5.sql.
-- Estado: APLICADA Y REGISTRADA en producción (22-dic-2026; dry-run con rollback OK: manual no duplica,
-- automática sí crea, recibida no duplica; sonda: fila registrada, función con NOT EXISTS, sin EXECUTE
-- para anon/authenticated, 0 reseñas duplicadas por formación).
CREATE OR REPLACE FUNCTION public.student_reviews_solicitud_hito()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.milestone = 'primer_resultado' THEN
    INSERT INTO public.student_reviews (tenant_id, formation_id, milestone, status, requested_at)
    SELECT NEW.tenant_id, NEW.formation_id, NEW.milestone, 'solicitada', now()
    WHERE NOT EXISTS (
      SELECT 1
      FROM public.student_reviews
      WHERE tenant_id = NEW.tenant_id
        AND formation_id = NEW.formation_id
    )
    ON CONFLICT (tenant_id, formation_id, milestone) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.student_reviews_solicitud_hito() FROM PUBLIC, anon, authenticated;
