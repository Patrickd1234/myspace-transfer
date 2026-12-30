-- Money is always a whole number of kobo (bigint). 100 kobo = 1 naira.

create table public.wallets (
  id            uuid primary key default gen_random_uuid(),
  wallet_number text not null,
  user_id       uuid references auth.users (id) on delete restrict,
  kind          text not null default 'USER',
  currency      text not null default 'NGN',
  balance       bigint not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),

  constraint wallets_number_unique       unique (wallet_number),
  constraint wallets_one_per_user        unique (user_id),
  constraint wallets_number_format       check (wallet_number ~ '^[0-9]{10}$'),
  constraint wallets_kind_allowed        check (kind in ('USER', 'SYSTEM')),
  constraint wallets_currency_ngn        check (currency = 'NGN'),
  -- A user wallet has an owner; the system funding wallet has none.
  constraint wallets_owner_matches_kind  check ((kind = 'USER') = (user_id is not null)),
  -- Only the system funding wallet may go below zero.
  constraint wallets_balance_not_negative check (kind = 'SYSTEM' or balance >= 0)
);

create table public.transactions (
  id                  uuid primary key default gen_random_uuid(),
  reference           text not null,
  type                text not null default 'TRANSFER',
  sender_wallet_id    uuid not null references public.wallets (id),
  -- Empty only when a transfer failed because the recipient was invalid.
  recipient_wallet_id uuid references public.wallets (id),
  amount              bigint not null,
  total_debit         bigint not null,
  currency            text not null default 'NGN',
  narration           text,
  status              text not null default 'PENDING',
  failure_reason      text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),

  constraint transactions_reference_unique     unique (reference),
  constraint transactions_type_allowed         check (type in ('TRANSFER', 'FUNDING')),
  constraint transactions_amount_positive      check (amount > 0),
  -- No fees in this assessment.
  constraint transactions_total_equals_amount  check (total_debit = amount),
  constraint transactions_currency_ngn         check (currency = 'NGN'),
  constraint transactions_narration_length     check (char_length(narration) <= 100),
  constraint transactions_status_allowed       check (status in ('PENDING', 'PROCESSING', 'SUCCESSFUL', 'FAILED')),
  constraint transactions_failed_has_reason    check ((status = 'FAILED') = (failure_reason is not null)),
  constraint transactions_recipient_required   check (recipient_wallet_id is not null or status = 'FAILED'),
  constraint transactions_different_wallets    check (sender_wallet_id <> recipient_wallet_id)
);

create table public.ledger_entries (
  id             uuid primary key default gen_random_uuid(),
  transaction_id uuid not null references public.transactions (id),
  wallet_id      uuid not null references public.wallets (id),
  direction      text not null,
  amount         bigint not null,
  created_at     timestamptz not null default now(),

  constraint ledger_direction_allowed check (direction in ('DEBIT', 'CREDIT')),
  constraint ledger_amount_positive   check (amount > 0),
  constraint ledger_no_duplicates     unique (transaction_id, wallet_id, direction)
);

create table public.idempotency_keys (
  user_id         uuid not null references auth.users (id) on delete restrict,
  key             uuid not null,
  request_hash    text not null,
  -- Filled in before the same database transaction commits.
  transaction_id  uuid references public.transactions (id),
  response_status integer,
  response_body   jsonb,
  created_at      timestamptz not null default now(),

  -- The same user can never store the same key twice.
  constraint idempotency_keys_unique_per_user primary key (user_id, key)
);

-- There is only one system funding wallet.
create unique index wallets_one_system_wallet on public.wallets (kind) where kind = 'SYSTEM';
-- Adding up one wallet's ledger entries.
create index ledger_entries_by_wallet on public.ledger_entries (wallet_id, created_at);
-- Finding transactions a wallet sent or received.
create index transactions_by_sender on public.transactions (sender_wallet_id);
create index transactions_by_recipient on public.transactions (recipient_wallet_id);
