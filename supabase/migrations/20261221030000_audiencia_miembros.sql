-- Estado de la sincronización de audiencias personalizadas (fase F).
--
-- Una fila por (segmento × plataforma × audiencia de destino × contacto) que YA está en la lista de la plataforma.
-- Sirve para calcular las diferencias en cada pasada: altas = los del segmento hoy que no están aquí; bajas = los
-- que están aquí y ya no están en el segmento. Solo se guarda el id interno del contacto (nunca su correo ni teléfono).
-- Se escribe únicamente tras confirmar el envío a la plataforma.
--
-- RLS: aislamiento RESTRICTIVE por subcuenta + lectura solo para roles de gestión. Toda escritura pasa por rutas de
-- servidor (service role): authenticated no escribe.
-- NO aplicar en producción sin dry-run, prueba de aislamiento entre dos subcuentas y get_advisors después del DDL.

create table public.audiencia_miembros (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  segmento       text not null,
  plataforma     text not null check (plataforma in ('meta', 'tiktok', 'google_ads')),
  audiencia_id   text not null,
  contact_id     uuid not null references public.contacts(id) on delete cascade,
  sincronizado_en timestamptz not null default now(),
  unique (tenant_id, segmento, plataforma, audiencia_id, contact_id)
);

alter table public.audiencia_miembros enable row level security;

create policy "audiencia_miembros_tenant_isolation" on public.audiencia_miembros as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));

create policy "audiencia_miembros_select_roles" on public.audiencia_miembros for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'marketing'));

revoke insert, update, delete on public.audiencia_miembros from authenticated;
revoke all on public.audiencia_miembros from anon;
