-- Atribución de agendas a setter: guardar QUIÉN escribió cada mensaje saliente en GHL.
-- Solo añade una columna nullable: no reescribe filas ni cambia RLS (hereda las políticas de la tabla).
-- NO aplicar en producción sin confirmación (ver CLAUDE.md). Tras aplicar: dry-run, tests de aislamiento y advisors.
alter table public.conversation_messages
  add column if not exists sent_by_external_id text;

comment on column public.conversation_messages.sent_by_external_id is
  'Id del usuario de GHL que escribió el mensaje saliente (null si no lo informó o no es de una persona).';
