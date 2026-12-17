-- W2-04: `anon` conserva INSERT/UPDATE/DELETE/TRUNCATE/REFERENCES/TRIGGER en 114 tablas de
-- `public`, y `authenticated` conserva TRUNCATE en 122. RLS ya rechaza esas escrituras (0 políticas
-- con rol `anon` y 0 con predicado trivial), pero TRUNCATE no lo cubre RLS y el grant sobra igual.
--
-- Qué NO se toca: el `SELECT` de `anon`. 116 de 150 tablas tienen políticas `TO public` (branding,
-- VSL, formularios) y quitarle el SELECT dejaría esas lecturas públicas en 42501.
--
-- Idempotente: recorre el catálogo y revoca solo donde el privilegio existe. El bloque final aborta
-- (revirtiendo todo) si algún privilegio sobrevive.

do $$
declare
  t record;
begin
  for t in
    select c.oid, c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and (
        has_table_privilege('anon', c.oid, 'INSERT')
        or has_table_privilege('anon', c.oid, 'UPDATE')
        or has_table_privilege('anon', c.oid, 'DELETE')
        or has_table_privilege('anon', c.oid, 'TRUNCATE')
        or has_table_privilege('anon', c.oid, 'REFERENCES')
        or has_table_privilege('anon', c.oid, 'TRIGGER')
      )
  loop
    execute format(
      'revoke insert, update, delete, truncate, references, trigger on public.%I from anon',
      t.relname
    );
  end loop;
end $$;

do $$
declare
  t record;
begin
  for t in
    select c.oid, c.relname
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'p')
      and has_table_privilege('authenticated', c.oid, 'TRUNCATE')
  loop
    execute format('revoke truncate on public.%I from authenticated', t.relname);
  end loop;
end $$;

-- Tablas futuras: el mismo recorte en los privilegios por defecto del rol que crea las tablas.
alter default privileges in schema public
  revoke insert, update, delete, truncate, references, trigger on tables from anon;
alter default privileges in schema public revoke truncate on tables from authenticated;

do $$
declare
  n_anon integer;
  n_auth integer;
  n_select integer;
begin
  select count(*) into n_anon
  from pg_class c
  join pg_namespace nm on nm.oid = c.relnamespace
  where nm.nspname = 'public'
    and c.relkind in ('r', 'p')
    and (
      has_table_privilege('anon', c.oid, 'INSERT')
      or has_table_privilege('anon', c.oid, 'UPDATE')
      or has_table_privilege('anon', c.oid, 'DELETE')
      or has_table_privilege('anon', c.oid, 'TRUNCATE')
      or has_table_privilege('anon', c.oid, 'REFERENCES')
      or has_table_privilege('anon', c.oid, 'TRIGGER')
    );

  select count(*) into n_auth
  from pg_class c
  join pg_namespace nm on nm.oid = c.relnamespace
  where nm.nspname = 'public'
    and c.relkind in ('r', 'p')
    and has_table_privilege('authenticated', c.oid, 'TRUNCATE');

  select count(*) into n_select
  from pg_class c
  join pg_namespace nm on nm.oid = c.relnamespace
  where nm.nspname = 'public'
    and c.relkind in ('r', 'p')
    and has_table_privilege('anon', c.oid, 'SELECT');

  if n_anon > 0 then
    raise exception 'W2-04: anon conserva escritura en % tablas', n_anon;
  end if;
  if n_auth > 0 then
    raise exception 'W2-04: authenticated conserva TRUNCATE en % tablas', n_auth;
  end if;

  raise notice 'W2-04 OK: anon sin escritura, authenticated sin TRUNCATE, anon con SELECT en % tablas', n_select;
end $$;
