-- Diccionario de entidades publicitarias (Fase C): cada ID de Meta tiene SIEMPRE un nombre.
--
-- EL PROBLEMA: la app unía anuncios por NOMBRE (utm_content) y el nombre se repite (el mismo «AD 17»
-- existe en varios conjuntos), `campaign_ads` pisaba el nombre en cada sync, no guardaba el ID del
-- conjunto ni del creativo, y solo conservaba anuncios con actividad reciente. Un ID visto en una
-- sesión podía quedarse sin nombre para siempre.
--
-- LA SOLUCIÓN:
--   `meta_entidades`          estado actual por (subcuenta, nivel, ID de Meta): nombre, jerarquía
--                             (campaña → conjunto → anuncio → creativo), estado, parámetros de URL,
--                             destino, clase consciencia/conversión y alias manual.
--   `meta_entidades_nombres`  historial append-only de cada nombre que tuvo un ID. Lo escribe un
--                             TRIGGER, no el código: da igual qué ruta o sync cambie el nombre, nunca
--                             se pierde. Si una entidad desaparece de Meta, su nombre sigue aquí.
--
-- `nivel` admite también `pagina` y `contenido` (landing / reel / publicación) para que otros syncs
-- reutilicen el mismo diccionario sin otra migración.
--
-- RLS: aislamiento RESTRICTIVE por subcuenta + lectura solo para roles de marketing/ventas. Toda
-- escritura pasa por rutas de servidor (service role): authenticated no escribe.
-- NO aplicar en producción sin confirmación explícita. Procedimiento: dry-run en rama/BD de prueba,
-- prueba de aislamiento entre dos subcuentas y `get_advisors` (seguridad y rendimiento) después del DDL.

create table public.meta_entidades (
  id                    uuid primary key default gen_random_uuid(),
  tenant_id             uuid not null references public.tenants(id) on delete cascade,
  nivel                 text not null
                        check (nivel in ('campana', 'conjunto', 'anuncio', 'creativo', 'pagina', 'contenido')),
  external_id           text not null,
  nombre                text not null,
  -- Nombre elegido a mano en la app. Gana siempre sobre `nombre` y sobrevive a los syncs.
  alias_manual          text,
  cuenta_id             text,
  campana_external_id   text,
  conjunto_external_id  text,
  creativo_external_id  text,
  estado                text,
  estado_efectivo       text,
  -- Objetivo de Meta de la campaña (OUTCOME_LEADS, OUTCOME_AWARENESS…); solo en nivel campana.
  objetivo              text,
  -- consciencia = anuncios de visualización/alcance que NO llevan tráfico a la VSL: su gasto no entra
  -- en CPL, coste por agenda ni CAC. `clase_origen` dice si la decidió una regla o una persona.
  clase                 text check (clase in ('consciencia', 'conversion')),
  clase_origen          text check (clase_origen in ('inferida', 'manual')),
  url_tags              text,
  destino_url           text,
  -- true si url_tags lleva ad_id, adset_id y campaign_id; null = no aplica o sin dato (no es un cero).
  tracking_ok           boolean,
  primera_vez           timestamptz not null default now(),
  ultima_vez            timestamptz not null default now(),
  unique (tenant_id, nivel, external_id)
);

alter table public.meta_entidades enable row level security;

create policy "meta_entidades_tenant_isolation" on public.meta_entidades as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));

create policy "meta_entidades_select_roles" on public.meta_entidades for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'marketing', 'setter', 'closer'));

revoke insert, update, delete on public.meta_entidades from authenticated;
revoke all on public.meta_entidades from anon;

create table public.meta_entidades_nombres (
  id           uuid primary key default gen_random_uuid(),
  tenant_id    uuid not null references public.tenants(id) on delete cascade,
  nivel        text not null,
  external_id  text not null,
  nombre       text not null,
  visto_desde  timestamptz not null default now(),
  -- null = es el nombre vigente.
  visto_hasta  timestamptz,
  unique (tenant_id, nivel, external_id, nombre)
);

alter table public.meta_entidades_nombres enable row level security;

create policy "meta_entidades_nombres_tenant_isolation" on public.meta_entidades_nombres as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));

create policy "meta_entidades_nombres_select_roles" on public.meta_entidades_nombres for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'marketing', 'setter', 'closer'));

revoke insert, update, delete on public.meta_entidades_nombres from authenticated;
revoke all on public.meta_entidades_nombres from anon;

-- Historial garantizado por la propia base: cualquier INSERT o cambio de `nombre` queda registrado.
create or replace function public.meta_entidades_registrar_nombre()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' or new.nombre is distinct from old.nombre then
    update public.meta_entidades_nombres
       set visto_hasta = now()
     where tenant_id = new.tenant_id
       and nivel = new.nivel
       and external_id = new.external_id
       and visto_hasta is null
       and nombre <> new.nombre;

    insert into public.meta_entidades_nombres (tenant_id, nivel, external_id, nombre)
    values (new.tenant_id, new.nivel, new.external_id, new.nombre)
    on conflict (tenant_id, nivel, external_id, nombre)
    do update set visto_hasta = null;
  end if;
  return new;
end;
$$;

revoke execute on function public.meta_entidades_registrar_nombre() from public, anon, authenticated;

create trigger meta_entidades_registrar_nombre
  after insert or update of nombre on public.meta_entidades
  for each row execute function public.meta_entidades_registrar_nombre();
