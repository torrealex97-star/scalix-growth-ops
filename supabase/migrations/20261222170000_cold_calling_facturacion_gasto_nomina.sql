-- CC-5 fix — Sincronización de la factura de comisiones adjunta a un gasto de nómina.
--
-- La ruta canónica de facturas (`POST /commissions/invoices`) prefiere el gasto automático de
-- nómina (`auto_source = salary:<persona>`) cuando existe, y le adjunta la factura. Por eso el
-- gasto que Finanzas marca como pagado en Gastos puede ser el de nómina, no el de la factura.
-- El trigger anterior solo escuchaba `commission_invoice:%`: si se pagaba el gasto de nómina, la
-- factura se quedaba en `recibida`/`aprobada`.
--
-- Esta migración reemplaza la función del trigger para reconocer AMBOS orígenes:
--   · commission_invoice:<tenant>:<persona>
--   · salary:<persona>
-- Mantiene el resto del comportamiento: al pasar a `pagado` marca la factura como `pagada` (con
-- revisor y pagador si no constaban); al dejar de estar pagado y estar la factura pagada, la
-- devuelve a `aprobada` o `recibida`. Las facturas rechazadas no se tocan. La protección de campos
-- sigue activa mediante la variable local `app.factura_comision_interna`.

CREATE OR REPLACE FUNCTION public.sincronizar_gasto_factura_comision()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_user UUID;
  v_period DATE;
BEGIN
  IF NEW.auto_source IS NULL OR NEW.period IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  BEGIN
    IF NEW.auto_source LIKE 'commission_invoice:%' THEN
      v_user := split_part(NEW.auto_source, ':', 3)::uuid;
    ELSIF NEW.auto_source LIKE 'salary:%' THEN
      v_user := split_part(NEW.auto_source, ':', 2)::uuid;
    ELSE
      RETURN NEW;
    END IF;
    v_period := (NEW.period || '-01')::date;
  EXCEPTION WHEN others THEN
    RETURN NEW;
  END;

  PERFORM set_config('app.factura_comision_interna', 'on', true);

  IF NEW.status = 'pagado' THEN
    UPDATE public.commission_invoices
       SET status = 'pagada',
           reviewed_by = COALESCE(reviewed_by, auth.uid()),
           reviewed_at = COALESCE(reviewed_at, now()),
           paid_by = COALESCE(paid_by, auth.uid()),
           paid_at = COALESCE(paid_at, now())
     WHERE tenant_id = NEW.tenant_id
       AND user_id = v_user
       AND period_month = v_period
       AND status IN ('recibida', 'aprobada');
  ELSIF NEW.status <> 'pagado' AND OLD.status = 'pagado' THEN
    UPDATE public.commission_invoices
       SET status = CASE WHEN reviewed_by IS NOT NULL THEN 'aprobada' ELSE 'recibida' END,
           paid_by = NULL,
           paid_at = NULL
     WHERE tenant_id = NEW.tenant_id
       AND user_id = v_user
       AND period_month = v_period
       AND status = 'pagada';
  END IF;

  PERFORM set_config('app.factura_comision_interna', 'off', true);
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sincronizar_gasto_factura_comision() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
