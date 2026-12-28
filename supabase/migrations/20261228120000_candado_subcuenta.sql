-- P0 — Candado entre subcuentas: la BD rechaza una fila enlazada a un registro de otra subcuenta.
--
-- Una clave foránea normal comprueba que el padre EXISTE, no que sea de la misma subcuenta. Este
-- candado añade esa comprobación a todas las relaciones de una columna entre tablas con `tenant_id`.
--
-- Por qué un disparador y no una clave compuesta `(tenant_id, x_id)`: dos claves entre las mismas
-- tablas hacen que PostgREST rechace por ambiguas las consultas anidadas que ya usa la app.
--
--   · `candado_subcuenta_verificar`: al insertar o cambiar un enlace, el padre debe ser de la misma
--     subcuenta. SECURITY DEFINER para que la RLS de quien escribe no oculte al padre.
--   · `candado_subcuenta_fija`: un registro que es padre no cambia de subcuenta.
--   · `candado_subcuenta_instalar()`: lee el catálogo y pone el candado donde falte. Idempotente.
--     TODA migración posterior que cree una relación la llama al final
--     (lo impone `tests/candado-subcuenta.test.mjs`).
--   · `candado_subcuenta_pendientes()`: relaciones sin candado. Resultado esperado: 0 filas.
--
-- Si ya hubiera filas cruzadas, la migración se detiene sin cambiar nada.
--
-- Estado: APLICADA en producción el 28-dic-2026 (versión registrada: 20261228121918). Marcha atrás:
--   DO $$ DECLARE r record; BEGIN
--     FOR r IN SELECT tgname, tgrelid::regclass AS t FROM pg_trigger
--       WHERE tgname IN ('zz_candado_subcuenta', 'zz_candado_subcuenta_fija')
--     LOOP EXECUTE format('DROP TRIGGER %I ON %s', r.tgname, r.t); END LOOP; END $$;

SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.candado_subcuenta_verificar()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  nueva  jsonb := to_jsonb(NEW);
  previa jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) END;
  valor  text;
  duena  uuid;
  i      int := 0;
BEGIN
  -- Argumentos de cuatro en cuatro: columna, tabla padre, columna del padre, tipo.
  WHILE i < TG_NARGS LOOP
    valor := nueva ->> TG_ARGV[i];
    IF valor IS NOT NULL AND (
      TG_OP = 'INSERT'
      OR valor IS DISTINCT FROM previa ->> TG_ARGV[i]
      OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id
    ) THEN
      EXECUTE format('SELECT tenant_id FROM public.%I WHERE %I = $1::%s', TG_ARGV[i + 1], TG_ARGV[i + 2], TG_ARGV[i + 3])
        INTO duena USING valor;
      -- Sin padre no se opina: de eso ya se ocupa la clave foránea.
      IF duena IS NOT NULL AND duena IS DISTINCT FROM NEW.tenant_id THEN
        RAISE EXCEPTION 'Cruce entre subcuentas bloqueado: %.% apunta a un registro de otra subcuenta', TG_TABLE_NAME, TG_ARGV[i]
          USING ERRCODE = 'check_violation';
      END IF;
    END IF;
    i := i + 4;
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.candado_subcuenta_fija()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.tenant_id IS NOT NULL AND NEW.tenant_id IS DISTINCT FROM OLD.tenant_id THEN
    RAISE EXCEPTION 'Cruce entre subcuentas bloqueado: un registro de % no puede cambiar de subcuenta', TG_TABLE_NAME
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

-- Relaciones de una sola columna entre dos tablas con `tenant_id`.
CREATE OR REPLACE FUNCTION public.candado_subcuenta_relaciones()
RETURNS TABLE (hija text, columna text, padre text, columna_padre text, tipo text)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT h.relname::text, a.attname::text, p.relname::text, ap.attname::text,
         pg_catalog.format_type(ap.atttypid, ap.atttypmod)
  FROM pg_catalog.pg_constraint k
  JOIN pg_catalog.pg_class h ON h.oid = k.conrelid
  JOIN pg_catalog.pg_class p ON p.oid = k.confrelid
  JOIN pg_catalog.pg_attribute a ON a.attrelid = h.oid AND a.attnum = k.conkey[1]
  JOIN pg_catalog.pg_attribute ap ON ap.attrelid = p.oid AND ap.attnum = k.confkey[1]
  WHERE k.contype = 'f'
    AND cardinality(k.conkey) = 1
    AND a.attname <> 'tenant_id'
    AND h.relnamespace = 'public'::regnamespace
    AND p.relnamespace = 'public'::regnamespace
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute t WHERE t.attrelid = h.oid AND t.attname = 'tenant_id' AND NOT t.attisdropped)
    AND EXISTS (SELECT 1 FROM pg_catalog.pg_attribute t WHERE t.attrelid = p.oid AND t.attname = 'tenant_id' AND NOT t.attisdropped)
$$;

CREATE OR REPLACE FUNCTION public.candado_subcuenta_instalar()
RETURNS integer
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  r        record;
  cruzadas bigint;
  total    int := 0;
BEGIN
  FOR r IN SELECT * FROM public.candado_subcuenta_relaciones() LOOP
    EXECUTE format(
      'SELECT count(*) FROM public.%I h JOIN public.%I p ON p.%I = h.%I WHERE p.tenant_id IS DISTINCT FROM h.tenant_id',
      r.hija, r.padre, r.columna_padre, r.columna) INTO cruzadas;
    IF cruzadas > 0 THEN
      RAISE EXCEPTION 'Candado no instalado: %.% tiene % filas enlazadas a otra subcuenta', r.hija, r.columna, cruzadas;
    END IF;
    total := total + 1;
  END LOOP;

  FOR r IN
    SELECT hija,
           string_agg(DISTINCT quote_ident(columna), ', ') AS columnas,
           string_agg(format('%L, %L, %L, %L', columna, padre, columna_padre, tipo), ', ' ORDER BY columna, padre) AS args
    FROM public.candado_subcuenta_relaciones() GROUP BY hija
  LOOP
    EXECUTE format(
      'CREATE OR REPLACE TRIGGER zz_candado_subcuenta AFTER INSERT OR UPDATE OF tenant_id, %s ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.candado_subcuenta_verificar(%s)', r.columnas, r.hija, r.args);
  END LOOP;

  FOR r IN SELECT DISTINCT padre FROM public.candado_subcuenta_relaciones() LOOP
    EXECUTE format(
      'CREATE OR REPLACE TRIGGER zz_candado_subcuenta_fija BEFORE UPDATE OF tenant_id ON public.%I '
      'FOR EACH ROW EXECUTE FUNCTION public.candado_subcuenta_fija()', r.padre);
  END LOOP;
  RETURN total;
END;
$$;

CREATE OR REPLACE FUNCTION public.candado_subcuenta_pendientes()
RETURNS TABLE (hija text, columna text, padre text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT r.hija, r.columna, r.padre
  FROM public.candado_subcuenta_relaciones() r
  WHERE NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger t
      WHERE t.tgrelid = format('public.%I', r.hija)::regclass
        AND t.tgname = 'zz_candado_subcuenta' AND t.tgenabled IN ('O', 'A')
        AND position(format('\000%s\000%s\000', r.columna, r.padre) IN '\000' || encode(t.tgargs, 'escape')) > 0)
     OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_trigger t
      WHERE t.tgrelid = format('public.%I', r.padre)::regclass
        AND t.tgname = 'zz_candado_subcuenta_fija' AND t.tgenabled IN ('O', 'A'))
$$;

REVOKE ALL ON FUNCTION public.candado_subcuenta_verificar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.candado_subcuenta_fija() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.candado_subcuenta_relaciones() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.candado_subcuenta_instalar() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.candado_subcuenta_pendientes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.candado_subcuenta_relaciones() TO service_role;
GRANT EXECUTE ON FUNCTION public.candado_subcuenta_pendientes() TO service_role;

SELECT public.candado_subcuenta_instalar();
