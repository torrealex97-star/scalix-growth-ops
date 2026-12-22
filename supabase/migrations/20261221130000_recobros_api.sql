-- Recobro con agencias — canal API (fase RC-4 del plan 2026-12).
--
-- Cambios mínimos sobre el esquema de RC-1:
--   1. `recovery_exports.tipo` admite los dos registros de auditoría del canal API.
--   2. Un identificador externo de agencia no puede repetirse dentro de la misma subcuenta y agencia
--      (idempotencia: reenviar el mismo caso actualiza su vínculo en vez de duplicarlo).
--   3. Índice parcial por agencia y estado abierto para la consulta de sincronización de estado.
-- No cambia datos existentes: las filas actuales ya cumplen el CHECK ampliado y la tabla está vacía.
-- NO aplicar en producción sin dry-run y sonda de comportamiento dentro de BEGIN … ROLLBACK.

alter table public.recovery_exports drop constraint if exists recovery_exports_tipo_check;
alter table public.recovery_exports
  add constraint recovery_exports_tipo_check
  check (tipo in ('csv_export', 'csv_import', 'email_reporte', 'api_export', 'api_sync'));

create unique index if not exists recovery_cases_agency_external_uidx
  on public.recovery_cases (tenant_id, agency_id, external_id)
  where external_id is not null;

create index if not exists recovery_cases_agency_abiertos_idx
  on public.recovery_cases (tenant_id, agency_id, estado)
  where estado in ('enviado', 'en_recobro');
