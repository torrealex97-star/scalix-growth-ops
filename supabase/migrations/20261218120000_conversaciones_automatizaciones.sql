-- Automatizaciones de conversaciones (reglas y flujos sobre GoHighLevel, módulo Conversaciones).
--
-- Tres tablas:
--   · `conversation_automations`: reglas por subcuenta (disparador + acciones + prioridad). El disparador y las
--     acciones se guardan como JSON validado en servidor (`lib/conversaciones/automatizaciones.ts`).
--   · `conversation_automation_runs`: una ejecución por regla, conversación y mensaje disparador (idempotencia
--     frente a reintentos del webhook). Guarda el paso siguiente y el último entrante para cancelar seguimientos.
--   · `conversation_outbox`: cola de seguimientos programados (pasos con espera que aún no toca ejecutar).
--     Cada fila guarda el instante base (último mensaje del lead), el vencimiento y el paso; se reclama de forma
--     atómica antes de enviar. El envío real sale por GHL, igual que el resto de Conversaciones.
--
-- RLS: aislamiento RESTRICTIVE por subcuenta en las tres tablas (igual que el resto del módulo) y lectura para
-- roles de gestión. Toda escritura pasa por rutas de servidor (service role): authenticated no escribe.
-- Helpers de auth en `(select …)` para que Postgres los evalúe una vez (InitPlan).
--
-- NO aplicar en producción sin confirmación explícita. Procedimiento: dry-run en rama/BD de prueba, prueba de
-- aislamiento entre dos subcuentas y `get_advisors` (seguridad y rendimiento) después del DDL.

create table public.conversation_automations (
  id          uuid primary key default gen_random_uuid(),
  tenant_id   uuid not null references public.tenants(id) on delete cascade,
  nombre      text not null check (char_length(btrim(nombre)) between 1 and 120),
  activa      boolean not null default true,
  prioridad   integer not null default 100 check (prioridad between 0 and 1000),
  disparador  jsonb not null default '{}'::jsonb,
  acciones    jsonb not null default '[]'::jsonb check (jsonb_typeof(acciones) = 'array'),
  creado_por  uuid references public.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index conversation_automations_tenant_idx
  on public.conversation_automations (tenant_id, activa, prioridad desc);
create index conversation_automations_creado_por_idx
  on public.conversation_automations (creado_por) where creado_por is not null;

create table public.conversation_automation_runs (
  id                 uuid primary key default gen_random_uuid(),
  tenant_id          uuid not null references public.tenants(id) on delete cascade,
  automation_id      uuid not null references public.conversation_automations(id) on delete cascade,
  conversation_id    uuid not null references public.conversations(id) on delete cascade,
  trigger_message_id text not null check (char_length(trigger_message_id) between 1 and 200),
  estado             text not null default 'en_curso'
    check (estado in ('en_curso', 'esperando', 'completado', 'omitido', 'error')),
  paso               integer not null default 0 check (paso >= 0),
  ultimo_entrante_en timestamptz,
  datos              jsonb not null default '{}'::jsonb,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (tenant_id, automation_id, conversation_id, trigger_message_id)
);
create index conversation_automation_runs_automation_idx
  on public.conversation_automation_runs (automation_id);
create index conversation_automation_runs_conversation_idx
  on public.conversation_automation_runs (conversation_id, created_at desc);

create table public.conversation_outbox (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  conversation_id       uuid not null references public.conversations(id) on delete cascade,
  run_id                uuid not null references public.conversation_automation_runs(id) on delete cascade,
  paso                  integer not null check (paso >= 0),
  base_inbound_at       timestamptz not null,
  due_at                timestamptz not null,
  estado                text not null default 'pendiente'
    check (estado in ('pendiente', 'enviando', 'enviado', 'omitido', 'error')),
  solo_si_sin_respuesta boolean not null default true,
  motivo                text,
  claimed_at            timestamptz,
  sent_at               timestamptz,
  created_at            timestamptz not null default now(),
  -- Idempotencia: una fila por ejecución y paso; un reintento del webhook no duplica el seguimiento.
  unique (tenant_id, run_id, paso),
  -- Sin entrante no hay ventana: nunca se programa en frío ni se pasa del cierre de 24 h.
  check (due_at > base_inbound_at),
  check (due_at < base_inbound_at + interval '24 hours')
);
create index conversation_outbox_pendientes_idx
  on public.conversation_outbox (tenant_id, estado, due_at);
create index conversation_outbox_conversation_idx
  on public.conversation_outbox (conversation_id);
create index conversation_outbox_run_idx
  on public.conversation_outbox (run_id);
create index conversation_outbox_enviados_dia_idx
  on public.conversation_outbox (tenant_id, sent_at) where estado = 'enviado';
-- Como máximo un seguimiento activo por conversación (se cancela al escribir el lead o una persona).
create unique index conversation_outbox_una_activa_por_conversacion_idx
  on public.conversation_outbox (tenant_id, conversation_id)
  where estado in ('pendiente', 'enviando');

alter table public.conversation_automations enable row level security;
alter table public.conversation_automation_runs enable row level security;
alter table public.conversation_outbox enable row level security;

create policy "conversation_automations_tenant_isolation" on public.conversation_automations as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));
create policy "conversation_automation_runs_tenant_isolation" on public.conversation_automation_runs as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));
create policy "conversation_outbox_tenant_isolation" on public.conversation_outbox as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));

create policy "conversation_automations_select_roles" on public.conversation_automations for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'marketing', 'setter'));
create policy "conversation_automation_runs_select_roles" on public.conversation_automation_runs for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'marketing', 'setter'));
create policy "conversation_outbox_select_roles" on public.conversation_outbox for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'marketing', 'setter'));

-- authenticated solo conserva SELECT: también se retiran TRUNCATE, REFERENCES y TRIGGER, que no cubre RLS.
revoke insert, update, delete, truncate, references, trigger on public.conversation_automations, public.conversation_automation_runs, public.conversation_outbox from authenticated;
revoke all on public.conversation_automations, public.conversation_automation_runs, public.conversation_outbox from anon;

-- ── LÍMITES DE LA COLA, ATÓMICOS BAJO CONCURRENCIA ────────────────────────────────────────────────────────
-- El conteo previo del cupo diario en el servidor sirve de atajo, pero no basta: dos peticiones simultáneas pueden
-- leer el mismo conteo y pasar las dos. Estas funciones toman un candado de transacción por subcuenta ANTES de contar
-- y escribir, así que la segunda petición espera a que la primera confirme y ya ve su fila. La app las llama con
-- service role.
-- Los topes 200 se sincronizan con `lib/conversaciones/seguimientos.ts`
-- (`MAX_SEGUIMIENTOS_PENDIENTES_TENANT` y `MAX_SEGUIMIENTOS_ENVIADOS_DIA_TENANT`).

create or replace function public.conversation_outbox_encolar(
  p_tenant_id uuid,
  p_conversation_id uuid,
  p_run_id uuid,
  p_paso integer,
  p_base_inbound_at timestamptz,
  p_due_at timestamptz,
  p_solo_si_sin_respuesta boolean
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_activos integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('conversation_outbox:' || p_tenant_id::text, 0));

  -- Idempotencia: un reintento de la misma ejecución y paso no crea otra fila ni choca con el límite.
  perform 1
    from public.conversation_outbox
   where tenant_id = p_tenant_id and run_id = p_run_id and paso = p_paso;
  if found then
    return 'duplicado';
  end if;

  -- La ejecución debe ser de la misma subcuenta y conversación: no se encola a nombre de otra.
  perform 1
    from public.conversation_automation_runs
   where id = p_run_id and tenant_id = p_tenant_id and conversation_id = p_conversation_id;
  if not found then
    return 'no_encontrado';
  end if;

  select count(*) into v_activos
    from public.conversation_outbox
   where tenant_id = p_tenant_id and conversation_id = p_conversation_id and estado in ('pendiente', 'enviando');
  if v_activos >= 1 then
    return 'limite_conversacion';
  end if;

  select count(*) into v_activos
    from public.conversation_outbox
   where tenant_id = p_tenant_id and estado in ('pendiente', 'enviando');
  if v_activos >= 200 then
    return 'limite_pendientes_tenant';
  end if;

  insert into public.conversation_outbox (
    tenant_id, conversation_id, run_id, paso, base_inbound_at, due_at, estado, solo_si_sin_respuesta
  ) values (
    p_tenant_id, p_conversation_id, p_run_id, p_paso, p_base_inbound_at, p_due_at, 'pendiente', p_solo_si_sin_respuesta
  );
  return 'ok';
end;
$$;

create or replace function public.conversation_outbox_reclamar(
  p_tenant_id uuid,
  p_id uuid
)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_desde timestamptz;
  v_hasta timestamptz;
  v_enviados integer;
  v_reclamada uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('conversation_outbox:' || p_tenant_id::text, 0));

  v_desde := date_trunc('day', now() at time zone 'UTC') at time zone 'UTC';
  v_hasta := v_desde + interval '1 day';

  -- El cupo diario se reserva al reclamar: cuenta lo ya enviado hoy y todo lo que sigue en `enviando` (aunque se
  -- reclamara ayer y termine hoy), para no superar el cupo al cruzar la medianoche UTC.
  select count(*) into v_enviados
    from public.conversation_outbox
   where tenant_id = p_tenant_id
     and (
       estado = 'enviando'
       or (estado = 'enviado' and sent_at >= v_desde and sent_at < v_hasta)
     );
  if v_enviados >= 200 then
    return 'limite_diario';
  end if;

  update public.conversation_outbox
     set estado = 'enviando', claimed_at = now()
   where tenant_id = p_tenant_id and id = p_id and estado = 'pendiente'
  returning id into v_reclamada;

  if v_reclamada is null then
    return 'no_reclamada';
  end if;
  return 'ok';
end;
$$;

revoke execute on function public.conversation_outbox_encolar(uuid, uuid, uuid, integer, timestamptz, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.conversation_outbox_encolar(uuid, uuid, uuid, integer, timestamptz, timestamptz, boolean) to service_role;
revoke execute on function public.conversation_outbox_reclamar(uuid, uuid) from public, anon, authenticated;
grant execute on function public.conversation_outbox_reclamar(uuid, uuid) to service_role;
