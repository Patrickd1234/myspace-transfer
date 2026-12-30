-- LOCAL DEVELOPMENT ONLY. Creates three test users and funds their wallets.
-- Password for every test user: Password123!

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', id, 'authenticated', 'authenticated', email,
  extensions.crypt('Password123!', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''
from (values
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'alice@example.test'),
  ('b0000000-0000-4000-8000-000000000002'::uuid, 'bob@example.test'),
  ('c0000000-0000-4000-8000-000000000003'::uuid, 'mallory@example.test')
) as people (id, email);

insert into auth.identities (
  id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
)
select gen_random_uuid(), id, id::text,
  jsonb_build_object('sub', id::text, 'email', email, 'email_verified', true),
  'email', now(), now(), now()
from auth.users where email like '%@example.test';

-- Every wallet starts at zero.
insert into public.wallets (wallet_number, user_id, kind) values
  ('0000000000', null, 'SYSTEM'),
  ('1000000001', 'a0000000-0000-4000-8000-000000000001', 'USER'),
  ('1000000002', 'b0000000-0000-4000-8000-000000000002', 'USER'),
  ('1000000003', 'c0000000-0000-4000-8000-000000000003', 'USER');

-- Money arrives through funding transactions: debit the system wallet, credit the user.
do $$
declare
  funding    record;
  system_id  uuid := (select id from public.wallets where kind = 'SYSTEM');
  user_wallet uuid;
  funding_id uuid;
begin
  for funding in
    select * from (values
      ('1000000001', 5000000::bigint, 'OS-SEED-ALICE'),
      ('1000000002', 1000000::bigint, 'OS-SEED-BOB'),
      ('1000000003',  100000::bigint, 'OS-SEED-MALLORY')
    ) as f (wallet_number, amount, reference)
  loop
    select id into user_wallet from public.wallets where wallet_number = funding.wallet_number;

    insert into public.transactions
      (reference, type, sender_wallet_id, recipient_wallet_id, amount, total_debit, status)
    values
      (funding.reference, 'FUNDING', system_id, user_wallet, funding.amount, funding.amount, 'PROCESSING')
    returning id into funding_id;

    insert into public.ledger_entries (transaction_id, wallet_id, direction, amount) values
      (funding_id, system_id,   'DEBIT',  funding.amount),
      (funding_id, user_wallet, 'CREDIT', funding.amount);

    update public.wallets set balance = balance - funding.amount, updated_at = now() where id = system_id;
    update public.wallets set balance = balance + funding.amount, updated_at = now() where id = user_wallet;

    update public.transactions set status = 'SUCCESSFUL', updated_at = now() where id = funding_id;
  end loop;
end;
$$;
