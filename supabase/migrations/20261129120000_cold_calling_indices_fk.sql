-- Cubre las 6 FKs de cold calling que el advisor `unindexed_foreign_keys` marcó tras
-- 20261110110000. Los índices existentes llevan `tenant_id` o `launch_id` delante
-- (`cold_calling_assignments_contact_idx`, `cold_calling_events_tenant_launch_idx`,
-- `cold_calling_events_contact_idx`), así que las comprobaciones de ON DELETE/UPDATE
-- sobre la columna hija no tienen índice que las cubra y acaban en seq scan.
--
-- Son tablas nuevas y pequeñas: los índices cuestan poco y evitan el aviso estructural.
-- Idempotente: se puede reaplicar sin efecto.

create index if not exists cold_calling_assignments_contact_fkey_idx
  on public.cold_calling_assignments (contact_id);

create index if not exists cold_calling_events_actor_fkey_idx
  on public.cold_calling_events (actor_id);

create index if not exists cold_calling_events_caller_fkey_idx
  on public.cold_calling_events (caller_id);

create index if not exists cold_calling_events_contact_fkey_idx
  on public.cold_calling_events (contact_id);

create index if not exists cold_calling_events_launch_fkey_idx
  on public.cold_calling_events (launch_id);

create index if not exists cold_calling_settings_updated_by_fkey_idx
  on public.cold_calling_settings (updated_by);
