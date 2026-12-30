-- The whole transfer. One call to this function is one database transaction:
-- either everything below is saved, or nothing is.
--
-- The backend calls it after checking who the user is and that the request is valid.
-- It returns the HTTP status, the response body, and whether this is a replay.

create function public.perform_transfer(
  p_user_id          uuid,
  p_key              uuid,
  p_request_hash     text,
  p_recipient_number text,
  p_amount           bigint,
  p_narration        text default null,
  p_fail_after_debit boolean default false   -- development only: tests the rollback
) returns jsonb
language plpgsql
security definer          -- runs with the owner's rights, because the backend cannot write to the tables
set search_path = ''      -- so every table must be named in full
as $$
declare
  v_saved          public.idempotency_keys;
  v_sender         public.wallets;
  v_recipient      public.wallets;
  v_transaction    public.transactions;
  v_failure        text;
  v_http_status    integer;
  v_body           jsonb;
begin
  -- STEP D: save the key, and stop if it was already used.
  -- The primary key on (user_id, key) decides who was first, even for simultaneous requests.
  insert into public.idempotency_keys (user_id, key, request_hash)
  values (p_user_id, p_key, p_request_hash)
  on conflict (user_id, key) do nothing;

  if not found then
    select * into strict v_saved
    from public.idempotency_keys
    where user_id = p_user_id and key = p_key;

    if v_saved.request_hash <> p_request_hash then
      return jsonb_build_object('http_status', 422, 'replayed', false, 'body', jsonb_build_object(
        'data', null,
        'error', jsonb_build_object(
          'code', 'IDEMPOTENCY_KEY_MISMATCH',
          'message', 'This key was already used for a different transfer.',
          'details', '{}'::jsonb)));
    end if;

    return jsonb_build_object(
      'http_status', v_saved.response_status, 'replayed', true, 'body', v_saved.response_body);
  end if;

  -- STEP E: lock both wallets, always in the same order, so that two transfers
  -- in opposite directions cannot each wait for the other forever.
  perform 1
  from public.wallets
  where user_id = p_user_id or wallet_number = p_recipient_number
  order by id
  for update;

  select * into strict v_sender from public.wallets where user_id = p_user_id;

  select * into v_recipient
  from public.wallets
  where wallet_number = p_recipient_number and kind = 'USER' and id <> v_sender.id;

  -- STEP C: check the recipient, and that the sender has enough money.
  if v_recipient.id is null then
    v_failure := 'INVALID_RECIPIENT';
  elsif v_sender.balance < p_amount then
    v_failure := 'INSUFFICIENT_FUNDS';
  end if;

  insert into public.transactions
    (reference, sender_wallet_id, recipient_wallet_id, amount, total_debit, narration, status, failure_reason)
  values (
    'OS-' || to_char(now() at time zone 'utc', 'YYYYMMDD') || '-'
          || upper(left(replace(gen_random_uuid()::text, '-', ''), 8)),
    v_sender.id, v_recipient.id, p_amount, p_amount, p_narration,
    case when v_failure is null then 'PROCESSING' else 'FAILED' end,
    v_failure)
  returning * into v_transaction;

  if v_failure is null then
    -- STEP A: write the debit and the credit, and update both balances.
    insert into public.ledger_entries (transaction_id, wallet_id, direction, amount)
    values (v_transaction.id, v_sender.id, 'DEBIT', p_amount);

    if p_fail_after_debit then
      raise exception 'Simulated failure after the debit';
    end if;

    insert into public.ledger_entries (transaction_id, wallet_id, direction, amount)
    values (v_transaction.id, v_recipient.id, 'CREDIT', p_amount);

    update public.wallets set balance = balance - p_amount, updated_at = now() where id = v_sender.id;
    update public.wallets set balance = balance + p_amount, updated_at = now() where id = v_recipient.id;

    -- STEP F: mark it SUCCESSFUL...
    update public.transactions
    set status = 'SUCCESSFUL', updated_at = now()
    where id = v_transaction.id
    returning * into v_transaction;

    v_http_status := 200;
    v_body := jsonb_build_object('error', null, 'data', jsonb_build_object(
      'transaction_id', v_transaction.id,
      'reference',      v_transaction.reference,
      'status',         v_transaction.status,
      'amount',         v_transaction.amount,
      'total_debit',    v_transaction.total_debit,
      'created_at',     v_transaction.created_at));
  else
    v_http_status := 422;
    v_body := jsonb_build_object('data', null, 'error', jsonb_build_object(
      'code', v_failure,
      'message', case v_failure
        when 'INSUFFICIENT_FUNDS' then 'You do not have enough money for this transfer.'
        else 'This recipient wallet cannot receive the transfer.' end,
      'details', jsonb_build_object('reference', v_transaction.reference)));
  end if;

  -- ...and save the result with the key.
  update public.idempotency_keys
  set transaction_id = v_transaction.id, response_status = v_http_status, response_body = v_body
  where user_id = p_user_id and key = p_key;

  return jsonb_build_object('http_status', v_http_status, 'replayed', false, 'body', v_body);

  -- STEP B: the database commits when this call finishes without an error.
end;
$$;

-- Only the backend may call this. Without these lines, a browser could call it
-- directly and name somebody else as the sender.
revoke all on function public.perform_transfer(uuid, uuid, text, text, bigint, text, boolean)
  from public, anon, authenticated;
grant execute on function public.perform_transfer(uuid, uuid, text, text, bigint, text, boolean)
  to service_role;
