-- 1. Ledger entries are permanent. Corrections are new entries, never edits.
create function public.reject_ledger_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Ledger entries cannot be changed or deleted';
end;
$$;

create trigger ledger_entries_are_permanent
  before update or delete on public.ledger_entries
  for each row execute function public.reject_ledger_change();

-- 2. SUCCESSFUL and FAILED are final.
create function public.reject_final_transaction_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'A finished transaction cannot be changed or deleted';
end;
$$;

create trigger finished_transactions_are_final
  before update or delete on public.transactions
  for each row when (old.status in ('SUCCESSFUL', 'FAILED'))
  execute function public.reject_final_transaction_change();

-- 3. Browsers cannot touch these tables, signed in or not. Row level security
--    with no policies allows no rows, and the revokes remove access as well.
alter table public.wallets          enable row level security;
alter table public.transactions     enable row level security;
alter table public.ledger_entries   enable row level security;
alter table public.idempotency_keys enable row level security;

revoke all on public.wallets, public.transactions, public.ledger_entries, public.idempotency_keys
  from public, anon, authenticated, service_role;

revoke all on function public.reject_ledger_change(), public.reject_final_transaction_change()
  from public, anon, authenticated, service_role;

-- 4. The backend may read what the status endpoint needs. It cannot write directly.
grant select on public.wallets, public.transactions, public.idempotency_keys to service_role;
