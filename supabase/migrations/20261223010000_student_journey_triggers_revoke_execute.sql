-- ESTADO: APLICADA en producción el 2026-12-23 (dry-run OK; registrada en supabase_migrations.schema_migrations con
-- esta misma versión). Verificado: anon/authenticated sin EXECUTE, triggers vivos y advisors anon 3→1 y
-- authenticated 21→19.
--
-- SEG-09 (auditoría 23-dic-2026): las dos funciones de trigger del journey son SECURITY DEFINER y heredaban el
-- EXECUTE por defecto de PUBLIC/anon/authenticated, así que el advisor `anon_security_definer_function_executable`
-- las marcaba como ejecutables por `anon`. Probado en producción el 23-dic que no son invocables: PostgREST
-- responde 404 PGRST202 a `/rest/v1/rpc/<nombre>` con la clave anon (no las expone en el schema cache) y una
-- llamada SQL directa con rol `anon` falla con `0A000: trigger functions can only be called as triggers`.
-- Aun así el permiso sobra y el resto de funciones de trigger SECURITY DEFINER del repo ya lo tienen revocado
-- (p. ej. `guard_reservation_refund`, `proteger_campos_factura_comision`).
--
-- El permiso EXECUTE se comprueba al CREAR el trigger, no al dispararlo: revocar EXECUTE no cambia el
-- comportamiento de los triggers `student_journey_paso_inicial` (sales) ni `student_journey_impago`
-- (sale_expected_installments).
--
-- Marcha atrás: volver a conceder EXECUTE a PUBLIC, anon y authenticated (no hace falta para nada).

REVOKE ALL ON FUNCTION public.student_journey_asignar_paso_inicial() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.student_journey_mover_a_impagos() FROM PUBLIC, anon, authenticated;
