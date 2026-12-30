-- "What happened to my transfer?" Reads only; it never changes anything.
-- Search by transaction id, by reference, or by the user's own idempotency key.
-- Returns nothing unless the user is the sender or the recipient.

create function public.get_transfer_status(
  p_user_id        uuid,
  p_transaction_id uuid default null,
  p_reference      text default null,
  p_key            uuid default null
) returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'transaction_id', t.id,
    'reference',      t.reference,
    'status',         t.status,
    'amount',         t.amount,
    'total_debit',    t.total_debit,
    'failure_reason', t.failure_reason,
    'created_at',     t.created_at,
    'updated_at',     t.updated_at)
  from public.transactions t
  join public.wallets sender on sender.id = t.sender_wallet_id
  left join public.wallets recipient on recipient.id = t.recipient_wallet_id
  where (sender.user_id = p_user_id or recipient.user_id = p_user_id)
    and (t.id = p_transaction_id
      or t.reference = p_reference
      or t.id = (select k.transaction_id from public.idempotency_keys k
                 where k.user_id = p_user_id and k.key = p_key));
$$;

revoke all on function public.get_transfer_status(uuid, uuid, text, uuid) from public, anon, authenticated;
grant execute on function public.get_transfer_status(uuid, uuid, text, uuid) to service_role;
