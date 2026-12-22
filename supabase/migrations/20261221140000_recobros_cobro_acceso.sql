-- Recobro con agencias — cobro recuperado, comisión de agencia y pausa de acceso (RC-5).
--
-- `recovery_cases` guarda ahora el resultado económico y el estado de acceso para que los efectos
-- secundarios sean idempotentes y rastreables:
--   · importe_recuperado / fecha_recuperado: lo que confirmó la agencia (no se inventa);
--   · collection_id: el cobro canónico creado en `collections` (referencia `recobro:<caso>`);
--   · agency_expense_id: el gasto de comisión de la agencia creado en `expenses`;
--   · access_paused_at / access_restored_at: cuándo se pausó y restauró el acceso al curso.
-- Las columnas son nullable: no cambian filas existentes (la tabla está vacía en producción).
-- NO aplicar sin dry-run y sonda de comportamiento dentro de BEGIN … ROLLBACK.

alter table public.recovery_cases
  add column if not exists importe_recuperado numeric(12,2),
  add column if not exists fecha_recuperado date,
  add column if not exists collection_id uuid references public.collections(id) on delete set null,
  add column if not exists agency_expense_id uuid references public.expenses(id) on delete set null,
  add column if not exists access_paused_at timestamptz,
  add column if not exists access_restored_at timestamptz;

create index if not exists recovery_cases_collection_idx on public.recovery_cases (collection_id);
create index if not exists recovery_cases_agency_expense_idx on public.recovery_cases (agency_expense_id);
