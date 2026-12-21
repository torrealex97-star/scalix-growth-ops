-- Recobro de deuda con agencias (fase RC-1 / RC-2 del plan 2026-12, docs/PLAN_MEJORAS_IAWINNERS.md).
--
-- Núcleo común para CUALQUIER empresa de recobro: el canal (CSV, correo o API) se elige por agencia
-- y no ata el modelo a ningún proveedor. Una fila por caso (venta), con los importes congelados en el
-- momento de crearlo; un caso abierto por venta (índice único parcial). Los cobros recuperados se
-- registrarán más adelante (RC-5) en el flujo canónico de cobros; aquí solo se guarda el resultado.
--
-- RLS: aislamiento RESTRICTIVE por subcuenta + lectura solo para roles de gestión. Toda escritura
-- pasa por rutas de servidor (service role): authenticated no escribe.
-- NO aplicar en producción sin dry-run y prueba de aislamiento entre dos subcuentas.

create table if not exists public.recovery_agencies (
  id            uuid primary key default gen_random_uuid(),
  tenant_id     uuid not null references public.tenants(id) on delete cascade,
  nombre        text not null,
  activa        boolean not null default true,
  canal         text not null default 'csv' check (canal in ('csv', 'email', 'api')),
  email_reporte text,
  config        jsonb not null default '{}'::jsonb,
  created_by    uuid references public.users(id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (tenant_id, nombre)
);

create table if not exists public.recovery_cases (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  agency_id      uuid references public.recovery_agencies(id) on delete set null,
  sale_id        uuid not null references public.sales(id) on delete cascade,
  contact_id     uuid not null references public.contacts(id) on delete cascade,
  estado         text not null default 'borrador'
                 check (estado in ('borrador', 'revisado', 'enviado', 'en_recobro', 'recuperado', 'cerrado', 'devuelto')),
  deuda_vencida  numeric(12,2) not null default 0,
  deuda_futura   numeric(12,2) not null default 0,
  moneda         text not null default 'EUR',
  external_id    text,
  external_estado text,
  notas          text,
  version        integer not null default 1,
  enviado_at     timestamptz,
  cerrado_at     timestamptz,
  created_by     uuid references public.users(id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create unique index if not exists recovery_cases_abierta_por_venta
  on public.recovery_cases (tenant_id, sale_id)
  where estado in ('borrador', 'revisado', 'enviado', 'en_recobro');

create index if not exists recovery_cases_tenant_estado_idx
  on public.recovery_cases (tenant_id, estado, created_at desc);
create index if not exists recovery_cases_agency_idx on public.recovery_cases (agency_id);
create index if not exists recovery_cases_sale_idx on public.recovery_cases (sale_id);
create index if not exists recovery_cases_contact_idx on public.recovery_cases (contact_id);
create index if not exists recovery_cases_created_by_idx on public.recovery_cases (created_by);

create table if not exists public.recovery_case_items (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  case_id        uuid not null references public.recovery_cases(id) on delete cascade,
  installment_id uuid references public.sale_expected_installments(id) on delete set null,
  due_date       date,
  importe        numeric(12,2) not null default 0,
  created_at     timestamptz not null default now()
);

create index if not exists recovery_case_items_tenant_case_idx on public.recovery_case_items (tenant_id, case_id);
create index if not exists recovery_case_items_case_idx on public.recovery_case_items (case_id);
create index if not exists recovery_case_items_installment_idx on public.recovery_case_items (installment_id);

create table if not exists public.recovery_events (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  case_id    uuid not null references public.recovery_cases(id) on delete cascade,
  tipo       text not null,
  estado     text,
  detalle    text,
  actor      uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists recovery_events_tenant_created_idx on public.recovery_events (tenant_id, created_at desc);
create index if not exists recovery_events_case_idx on public.recovery_events (case_id);
create index if not exists recovery_events_actor_idx on public.recovery_events (actor);

create table if not exists public.recovery_exports (
  id         uuid primary key default gen_random_uuid(),
  tenant_id  uuid not null references public.tenants(id) on delete cascade,
  agency_id  uuid references public.recovery_agencies(id) on delete set null,
  tipo       text not null check (tipo in ('csv_export', 'csv_import', 'email_reporte')),
  filas      integer not null default 0,
  huella     text,
  detalle    jsonb not null default '{}'::jsonb,
  actor      uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists recovery_exports_tenant_created_idx on public.recovery_exports (tenant_id, created_at desc);
create index if not exists recovery_exports_agency_idx on public.recovery_exports (agency_id);
create index if not exists recovery_exports_actor_idx on public.recovery_exports (actor);

-- RLS: misma forma para las cinco tablas.
alter table public.recovery_agencies enable row level security;
alter table public.recovery_cases enable row level security;
alter table public.recovery_case_items enable row level security;
alter table public.recovery_events enable row level security;
alter table public.recovery_exports enable row level security;

create policy "recovery_agencies_tenant_isolation" on public.recovery_agencies as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));
create policy "recovery_agencies_select_roles" on public.recovery_agencies for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'cobros', 'gestoria'));

create policy "recovery_cases_tenant_isolation" on public.recovery_cases as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));
create policy "recovery_cases_select_roles" on public.recovery_cases for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'cobros', 'gestoria'));

create policy "recovery_case_items_tenant_isolation" on public.recovery_case_items as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));
create policy "recovery_case_items_select_roles" on public.recovery_case_items for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'cobros', 'gestoria'));

create policy "recovery_events_tenant_isolation" on public.recovery_events as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));
create policy "recovery_events_select_roles" on public.recovery_events for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'cobros', 'gestoria'));

create policy "recovery_exports_tenant_isolation" on public.recovery_exports as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));
create policy "recovery_exports_select_roles" on public.recovery_exports for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'cobros', 'gestoria'));

revoke insert, update, delete on public.recovery_agencies, public.recovery_cases, public.recovery_case_items,
  public.recovery_events, public.recovery_exports from authenticated;
revoke all on public.recovery_agencies, public.recovery_cases, public.recovery_case_items,
  public.recovery_events, public.recovery_exports from anon;

drop trigger if exists recovery_agencies_updated_at on public.recovery_agencies;
create trigger recovery_agencies_updated_at before update on public.recovery_agencies
  for each row execute function public.handle_updated_at();
drop trigger if exists recovery_cases_updated_at on public.recovery_cases;
create trigger recovery_cases_updated_at before update on public.recovery_cases
  for each row execute function public.handle_updated_at();
