-- Análisis diario de conversaciones reales + setter humano de GHL (módulo Conversaciones → Análisis).
--
-- `conversation_analyses`: una fila por conversación y día (hora de Madrid), generada por el cron diario o a mano.
-- Guarda si la persona es el perfil, si agenda y por qué, la fase, un resumen y una recomendación. Es INDEPENDIENTE
-- de que el agente de IA esté encendido: analiza también las conversaciones que atienden setters humanos.
--
-- `conversations.assignee_external_id` / `assignee_name`: el usuario asignado en GHL (lectura de la API de
-- conversaciones + usuarios de GHL). No se mezcla con `assignee_id`, que es el responsable interno de la app.
--
-- RLS: aislamiento RESTRICTIVE por subcuenta (igual que el resto del módulo) y lectura solo para roles que
-- trabajan leads. Toda escritura pasa por rutas de servidor (service role): authenticated no escribe.
-- NO aplicar en producción sin confirmación explícita. Procedimiento: dry-run en rama/BD de prueba, prueba de
-- aislamiento entre dos subcuentas y `get_advisors` (seguridad y rendimiento) después del DDL.

alter table public.conversations
  add column if not exists assignee_external_id text,
  add column if not exists assignee_name text;

create table public.conversation_analyses (
  id             uuid primary key default gen_random_uuid(),
  tenant_id      uuid not null references public.tenants(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  dia            date not null,
  es_perfil      boolean,
  motivo_perfil  text,
  agendo         boolean,
  motivo_agenda  text,
  fase           text,
  resumen        text,
  recomendacion  text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (conversation_id, dia)
);

create index conversation_analyses_tenant_dia_idx
  on public.conversation_analyses (tenant_id, dia desc);

alter table public.conversation_analyses enable row level security;

create policy "conversation_analyses_tenant_isolation" on public.conversation_analyses as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));

create policy "conversation_analyses_select_roles" on public.conversation_analyses for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'marketing', 'setter', 'closer', 'cold_caller'));

revoke insert, update, delete on public.conversation_analyses from authenticated;
revoke all on public.conversation_analyses from anon;
