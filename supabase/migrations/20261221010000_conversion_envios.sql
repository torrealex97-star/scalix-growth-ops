-- Registro idempotente de las conversiones enviadas a las plataformas de anuncios (fase E2).
--
-- Una fila por (hecho del negocio × plataforma × píxel/cuenta): garantiza que el barrido nunca envía dos veces el
-- mismo hecho al mismo destino, reintenta los fallos con tope y deja constancia de por qué algo se omitió de forma
-- definitiva. `clave` es el id interno del hecho (cobro, cita o evento canónico); `destino_id` es el píxel o la
-- cuenta concreta, para poder tener varios por plataforma.
--
-- RLS: aislamiento RESTRICTIVE por subcuenta + lectura solo para roles de gestión. Toda escritura pasa por rutas de
-- servidor (service role): authenticated no escribe.
-- NO aplicar en producción sin dry-run, prueba de aislamiento entre dos subcuentas y get_advisors después del DDL.

create table public.conversion_envios (
  id              uuid primary key default gen_random_uuid(),
  tenant_id       uuid not null references public.tenants(id) on delete cascade,
  evento          text not null
                  check (evento in ('lead', 'lead_cualificado', 'agenda', 'asistencia', 'oferta', 'venta')),
  clave           text not null,
  plataforma      text not null check (plataforma in ('meta', 'tiktok', 'google_ads')),
  destino_id      text not null default '',
  estado          text not null check (estado in ('enviado', 'fallido', 'omitido')),
  motivo          text,
  intentos        integer not null default 1,
  ultimo_intento  timestamptz not null default now(),
  enviado_en      timestamptz,
  unique (tenant_id, evento, clave, plataforma, destino_id)
);

-- Sin índice adicional: las lecturas son por (tenant_id, evento) y las cubre la restricción única. La tabla es pequeña
-- (una fila por hecho y destino, 7 días de ventana); un índice más solo costaría escritura (FREE_TIER_OPERATIONS.md).

alter table public.conversion_envios enable row level security;

create policy "conversion_envios_tenant_isolation" on public.conversion_envios as restrictive for all to authenticated
  using ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()))
  with check ((tenant_id in (select public.auth_tenant_ids())) or (select public.is_super_admin()));

create policy "conversion_envios_select_roles" on public.conversion_envios for select to authenticated
  using ((select public.get_my_role()) in ('admin', 'director', 'manager', 'marketing'));

revoke insert, update, delete on public.conversion_envios from authenticated;
revoke all on public.conversion_envios from anon;
