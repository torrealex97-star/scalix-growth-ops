-- Guion del agente de setting, editable por subcuenta y versionado (módulo Conversaciones → Agente de IA).
--
-- El texto lo escribe cada tenant desde la app y gobierna al agente (se inserta en el prompt ANTES de las reglas
-- duras, que no son editables). Se guardan las 10 últimas versiones por tenant; exactamente una está activa.
-- La lectura va por RLS (roles de gestión) y TODA escritura pasa por la ruta de servidor (service-role tras
-- `requireTenant()`), igual que el resto del módulo: authenticated no escribe. Helpers de auth en `(select …)`
-- para que Postgres los evalúe una vez (InitPlan).
--
-- NO aplicar en producción sin confirmación explícita. Procedimiento: dry-run en una rama/BD de prueba, test de
-- aislamiento entre dos subcuentas y `get_advisors` (seguridad y rendimiento) después del DDL.

create table public.conversaciones_guion_versiones (
  id               uuid primary key default gen_random_uuid(),
  tenant_id        uuid not null references public.tenants(id) on delete cascade,
  version          integer not null check (version >= 1),
  texto            text not null check (char_length(texto) between 1 and 20000),
  activa           boolean not null default true,
  autor_user_id    uuid references public.users(id) on delete set null,
  created_at       timestamptz not null default now(),
  unique (tenant_id, version)
);

-- Una sola versión activa por tenant: lo garantiza la BD aunque dos administradores guarden a la vez.
create unique index conversaciones_guion_versiones_activa_idx
  on public.conversaciones_guion_versiones (tenant_id) where activa;

alter table public.conversaciones_guion_versiones enable row level security;

-- Aislamiento por subcuenta, RESTRICTIVO (igual que el resto de tablas del módulo).
create policy "conversaciones_guion_versiones_tenant_isolation" on public.conversaciones_guion_versiones as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));

-- Lectura solo para quien trabaja las conversaciones.
create policy "conversaciones_guion_versiones_select_roles" on public.conversaciones_guion_versiones for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'marketing', 'setter'));

revoke insert, update, delete on public.conversaciones_guion_versiones from authenticated;
revoke all on public.conversaciones_guion_versiones from anon;

-- Guarda una versión nueva y la deja como activa. Atómica y serializada por tenant: dos guardados simultáneos no
-- repiten número de versión ni dejan dos activas. Conserva solo las 10 últimas. Devuelve el número de versión.
create or replace function public.conversaciones_guardar_guion(p_tenant_id uuid, p_texto text, p_autor uuid)
returns integer
language plpgsql
set search_path = public
as $$
declare
  v_version integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('conversaciones_guion:' || p_tenant_id::text, 0));

  update public.conversaciones_guion_versiones
     set activa = false
   where tenant_id = p_tenant_id and activa;

  select coalesce(max(version), 0) + 1 into v_version
    from public.conversaciones_guion_versiones
   where tenant_id = p_tenant_id;

  insert into public.conversaciones_guion_versiones (tenant_id, version, texto, activa, autor_user_id)
  values (p_tenant_id, v_version, p_texto, true, p_autor);

  delete from public.conversaciones_guion_versiones
   where tenant_id = p_tenant_id and version <= v_version - 10;

  return v_version;
end;
$$;

revoke execute on function public.conversaciones_guardar_guion(uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.conversaciones_guardar_guion(uuid, text, uuid) to service_role;
