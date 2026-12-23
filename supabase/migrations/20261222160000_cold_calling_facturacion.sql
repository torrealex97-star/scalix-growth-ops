-- CC-5 — Facturación por caller sobre el flujo canónico.
--
-- No hay un segundo sistema de facturas: se extiende `commission_invoices` y se sigue usando
-- `expenses` (la factura de comisiones ya crea su gasto). Se añade:
--   · `caller_report`: informe congelado de llamadas, seguimientos y ventas del periodo que la
--     persona ve al enviar su factura (solo cold callers; el resto queda NULL).
--   · revisión y pago: estados `recibida → aprobada → pagada` o `rechazada`, con quién y cuándo.
-- La revisión se hace SOLO con la RPC `revisar_factura_comision` (service_role), que actualiza la
-- factura, su gasto vinculado y la auditoría en la misma transacción. Un trigger impide que un
-- usuario autenticado cambie a mano estado, importe, informe o metadatos de revisión/pago.
-- Si el gasto se marca `pagado` desde Gastos, un trigger sincroniza la factura a `pagada`.

ALTER TABLE public.commission_invoices
  ADD COLUMN IF NOT EXISTS caller_report JSONB,
  ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS review_note TEXT,
  ADD COLUMN IF NOT EXISTS paid_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_constraint
     WHERE conrelid = 'public.commission_invoices'::regclass
       AND conname = 'commission_invoices_status_check'
  ) THEN
    ALTER TABLE public.commission_invoices
      ADD CONSTRAINT commission_invoices_status_check
      CHECK (status IN ('recibida', 'aprobada', 'rechazada', 'pagada'));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS commission_invoices_reviewed_by_idx
  ON public.commission_invoices (reviewed_by)
  WHERE reviewed_by IS NOT NULL;

CREATE INDEX IF NOT EXISTS commission_invoices_paid_by_idx
  ON public.commission_invoices (paid_by)
  WHERE paid_by IS NOT NULL;

CREATE OR REPLACE FUNCTION public.proteger_campos_factura_comision()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Los procesos internos (RPC de revisión y sincronización de gasto) marcan la operación con
  -- esta variable local; un usuario autenticado no puede cambiar a mano los campos protegidos.
  IF auth.role() = 'authenticated'
     AND COALESCE(current_setting('app.factura_comision_interna', true), '') <> 'on'
  THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status IS DISTINCT FROM 'recibida'
         OR NEW.caller_report IS NOT NULL
         OR NEW.reviewed_by IS NOT NULL
         OR NEW.reviewed_at IS NOT NULL
         OR NEW.review_note IS NOT NULL
         OR NEW.paid_by IS NOT NULL
         OR NEW.paid_at IS NOT NULL
      THEN
        RAISE EXCEPTION 'La revisión y el pago de facturas solo se cambian desde el panel de comisiones'
          USING ERRCODE = '42501';
      END IF;
    ELSE
      IF NEW.status IS DISTINCT FROM OLD.status
         OR NEW.caller_report IS DISTINCT FROM OLD.caller_report
         OR NEW.amount IS DISTINCT FROM OLD.amount
         OR NEW.period_month IS DISTINCT FROM OLD.period_month
         OR NEW.user_id IS DISTINCT FROM OLD.user_id
         OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
         OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
         OR NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at
         OR NEW.review_note IS DISTINCT FROM OLD.review_note
         OR NEW.paid_by IS DISTINCT FROM OLD.paid_by
         OR NEW.paid_at IS DISTINCT FROM OLD.paid_at
      THEN
        RAISE EXCEPTION 'La revisión y el pago de facturas solo se cambian desde el panel de comisiones'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.proteger_campos_factura_comision() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS proteger_campos_factura_comision ON public.commission_invoices;
CREATE TRIGGER proteger_campos_factura_comision
  BEFORE INSERT OR UPDATE ON public.commission_invoices
  FOR EACH ROW EXECUTE FUNCTION public.proteger_campos_factura_comision();

-- Revisión y pago transaccionales de una factura de comisiones.
-- Acciones: 'aprobar' (recibida → aprobada), 'rechazar' (recibida/aprobada → rechazada, con
-- motivo obligatorio) y 'pagar' (aprobada → pagada). Es idempotente: repetir la acción ya
-- aplicada devuelve la factura sin duplicar auditoría.
CREATE OR REPLACE FUNCTION public.revisar_factura_comision(
  p_tenant_id UUID,
  p_invoice_id UUID,
  p_action TEXT,
  p_actor_id UUID,
  p_note TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_factura public.commission_invoices%ROWTYPE;
  v_accion TEXT := lower(btrim(COALESCE(p_action, '')));
  v_nota TEXT := NULLIF(btrim(COALESCE(p_note, '')), '');
  v_estado TEXT;
  v_accion_audit TEXT;
  v_gastos INT;
BEGIN
  IF v_accion NOT IN ('aprobar', 'rechazar', 'pagar') THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'Acción de revisión no válida');
  END IF;
  IF length(COALESCE(v_nota, '')) > 2000 THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'El motivo no puede superar 2000 caracteres');
  END IF;
  IF v_accion = 'rechazar' AND v_nota IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'Indica el motivo del rechazo');
  END IF;

  SELECT * INTO v_factura
    FROM public.commission_invoices
   WHERE id = p_invoice_id
     AND tenant_id = p_tenant_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'status', 404, 'error', 'Factura no encontrada');
  END IF;

  -- Idempotencia: si ya está en el estado destino, no reescribe ni duplica auditoría.
  IF (v_accion = 'aprobar' AND v_factura.status = 'aprobada')
     OR (v_accion = 'rechazar' AND v_factura.status = 'rechazada')
     OR (v_accion = 'pagar' AND v_factura.status = 'pagada')
  THEN
    RETURN jsonb_build_object(
      'ok', true,
      'changed', false,
      'invoice', jsonb_build_object(
        'id', v_factura.id,
        'status', v_factura.status,
        'reviewed_at', v_factura.reviewed_at,
        'review_note', v_factura.review_note,
        'paid_at', v_factura.paid_at
      )
    );
  END IF;

  IF v_accion = 'aprobar' THEN
    IF v_factura.status <> 'recibida' THEN
      RETURN jsonb_build_object(
        'ok', false,
        'status', 409,
        'error', CASE WHEN v_factura.status = 'pagada'
          THEN 'La factura ya está pagada' ELSE 'Solo se puede aprobar una factura recién recibida' END
      );
    END IF;
    v_estado := 'aprobada';
    v_accion_audit := 'approve_commission_invoice';
  ELSIF v_accion = 'rechazar' THEN
    IF v_factura.status = 'pagada' THEN
      RETURN jsonb_build_object('ok', false, 'status', 409, 'error', 'No se puede rechazar una factura pagada');
    END IF;
    v_estado := 'rechazada';
    v_accion_audit := 'reject_commission_invoice';
  ELSE
    IF v_factura.status <> 'aprobada' THEN
      RETURN jsonb_build_object('ok', false, 'status', 409, 'error', 'Primero hay que aprobar la factura');
    END IF;
    v_estado := 'pagada';
    v_accion_audit := 'pay_commission_invoice';
  END IF;

  IF v_accion = 'aprobar' THEN
    UPDATE public.commission_invoices
       SET status = 'aprobada',
           reviewed_by = p_actor_id,
           reviewed_at = now(),
           review_note = v_nota,
           paid_by = NULL,
           paid_at = NULL
     WHERE id = v_factura.id
       AND tenant_id = p_tenant_id;
  ELSIF v_accion = 'rechazar' THEN
    UPDATE public.commission_invoices
       SET status = 'rechazada',
           reviewed_by = p_actor_id,
           reviewed_at = now(),
           review_note = v_nota,
           paid_by = NULL,
           paid_at = NULL
     WHERE id = v_factura.id
       AND tenant_id = p_tenant_id;
  ELSE
    UPDATE public.commission_invoices
       SET status = 'pagada',
           paid_by = p_actor_id,
           paid_at = COALESCE(paid_at, now())
     WHERE id = v_factura.id
       AND tenant_id = p_tenant_id;
  END IF;

  -- El gasto vinculado sigue siendo el de Finanzas: se actualiza en la misma transacción.
  -- En gastos de nómina compartidos puede colgar de `salary:<persona>` en vez de la factura.
  UPDATE public.expenses
     SET needs_review = CASE WHEN v_accion = 'rechazar' THEN true ELSE false END,
         status = CASE WHEN v_accion = 'pagar' THEN 'pagado' ELSE status END,
         paid_at = CASE WHEN v_accion = 'pagar' THEN COALESCE(paid_at, current_date) ELSE paid_at END
   WHERE tenant_id = p_tenant_id
     AND period = to_char(v_factura.period_month, 'YYYY-MM')
     AND auto_source IN (
       'commission_invoice:' || p_tenant_id::text || ':' || v_factura.user_id::text,
       'salary:' || v_factura.user_id::text
     );
  GET DIAGNOSTICS v_gastos = ROW_COUNT;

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
    'commission_invoice',
    v_factura.id::text,
    v_accion_audit,
    jsonb_build_object('status', v_factura.status),
    jsonb_build_object(
      'status', v_estado,
      'note', v_nota,
      'linked_expense_updated', (v_gastos > 0)
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'changed', true,
    'invoice', jsonb_build_object(
      'id', v_factura.id,
      'status', v_estado,
      'reviewed_at', CASE WHEN v_accion = 'pagar' THEN v_factura.reviewed_at ELSE now() END,
      'review_note', CASE WHEN v_accion = 'pagar' THEN v_factura.review_note ELSE v_nota END,
      'paid_at', CASE WHEN v_accion = 'pagar' THEN COALESCE(v_factura.paid_at, now()) ELSE NULL END
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.revisar_factura_comision(UUID, UUID, TEXT, UUID, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revisar_factura_comision(UUID, UUID, TEXT, UUID, TEXT)
  TO service_role;

-- Si Finanzas marca el gasto de la factura como pagado (o lo devuelve a pendiente), la factura
-- canónica refleja el mismo estado sin duplicar sistemas.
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
  IF NEW.auto_source IS NULL
     OR NEW.auto_source NOT LIKE 'commission_invoice:%'
     OR NEW.period IS NULL
  THEN
    RETURN NEW;
  END IF;
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;
  BEGIN
    v_user := split_part(NEW.auto_source, ':', 3)::uuid;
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

DROP TRIGGER IF EXISTS sincronizar_gasto_factura_comision ON public.expenses;
CREATE TRIGGER sincronizar_gasto_factura_comision
  AFTER UPDATE OF status ON public.expenses
  FOR EACH ROW EXECUTE FUNCTION public.sincronizar_gasto_factura_comision();

NOTIFY pgrst, 'reload schema';
