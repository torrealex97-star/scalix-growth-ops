-- CC-4 — Atribución tardía de ventas a un lanzamiento.
--
-- `sales.attributed_launch_id` mueve una venta de cold calling al informe del lanzamiento elegido
-- sin tocar su fecha, su importe ni su comisión. La atribución se cambia SOLO con la RPC
-- `atribuir_venta_lanzamiento` (service_role), que valida la venta, el lanzamiento activo y el
-- motivo, actualiza la venta e inserta la auditoría en la misma transacción.
--
-- La columna es un origen explícito: NULL = la venta cuenta en el lanzamiento de su asignación de
-- cold calling. Un trigger impide que un usuario autenticado (PostgREST) cambie la atribución sin
-- pasar por la RPC y dejar auditoría.

ALTER TABLE public.sales
  ADD COLUMN IF NOT EXISTS attributed_launch_id UUID REFERENCES public.launches(id) ON DELETE RESTRICT;

CREATE INDEX IF NOT EXISTS idx_sales_attributed_launch
  ON public.sales (attributed_launch_id)
  WHERE attributed_launch_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.proteger_atribucion_venta()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF (
      (TG_OP = 'INSERT' AND NEW.attributed_launch_id IS NOT NULL)
      OR (TG_OP = 'UPDATE' AND NEW.attributed_launch_id IS DISTINCT FROM OLD.attributed_launch_id)
    )
    AND auth.role() = 'authenticated'
  THEN
    RAISE EXCEPTION 'La atribución de ventas solo se cambia desde el panel de cold calling'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.proteger_atribucion_venta() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS proteger_atribucion_venta ON public.sales;
CREATE TRIGGER proteger_atribucion_venta
  BEFORE INSERT OR UPDATE OF attributed_launch_id ON public.sales
  FOR EACH ROW EXECUTE FUNCTION public.proteger_atribucion_venta();

CREATE OR REPLACE FUNCTION public.atribuir_venta_lanzamiento(
  p_tenant_id UUID,
  p_sale_id UUID,
  p_launch_id UUID,
  p_actor_id UUID,
  p_motivo TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_venta public.sales%ROWTYPE;
  v_activo UUID;
  v_motivo TEXT := btrim(COALESCE(p_motivo, ''));
BEGIN
  IF v_motivo = '' OR length(v_motivo) > 2000 THEN
    RETURN NULL;
  END IF;

  SELECT * INTO v_venta
    FROM public.sales
   WHERE id = p_sale_id
     AND tenant_id = p_tenant_id
   FOR UPDATE;

  IF NOT FOUND OR v_venta.status <> 'active' THEN
    RETURN NULL;
  END IF;

  SELECT id INTO v_activo
    FROM public.launches
   WHERE tenant_id = p_tenant_id
     AND opened_at IS NOT NULL
     AND closed_at IS NULL
   ORDER BY fecha DESC, created_at DESC
   LIMIT 1;

  IF v_activo IS NULL OR v_activo <> p_launch_id THEN
    RETURN NULL;
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.cold_calling_assignments a
     WHERE a.tenant_id = p_tenant_id
       AND a.contact_id = v_venta.contact_id
  ) THEN
    RETURN NULL;
  END IF;

  -- Idempotente: si ya está en el lanzamiento activo, no reescribe ni duplica auditoría.
  IF v_venta.attributed_launch_id IS NOT DISTINCT FROM p_launch_id THEN
    RETURN p_sale_id;
  END IF;

  UPDATE public.sales
     SET attributed_launch_id = p_launch_id
   WHERE id = p_sale_id
     AND tenant_id = p_tenant_id;

  INSERT INTO public.audit_logs (
    tenant_id,
    actor_user_id,
    entity_type,
    entity_id,
    action,
    old_values,
    new_values
  ) VALUES (
    p_tenant_id,
    p_actor_id,
    'sale',
    p_sale_id::text,
    'attribute_launch',
    jsonb_build_object('attributed_launch_id', v_venta.attributed_launch_id),
    jsonb_build_object('attributed_launch_id', p_launch_id, 'reason', v_motivo)
  );

  RETURN p_sale_id;
END;
$$;

REVOKE ALL ON FUNCTION public.atribuir_venta_lanzamiento(UUID, UUID, UUID, UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.atribuir_venta_lanzamiento(UUID, UUID, UUID, UUID, TEXT)
  TO service_role;

NOTIFY pgrst, 'reload schema';
