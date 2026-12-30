-- One row per wallet, plus a TOTAL row. Every "ok" must be true.
-- Wallet rows: stored balance = credits - debits. TOTAL row: all credits = all debits.
with sums as (
  select wallet_id,
         coalesce(sum(amount) filter (where direction = 'CREDIT'), 0) as credits,
         coalesce(sum(amount) filter (where direction = 'DEBIT'), 0)  as debits
  from public.ledger_entries
  group by wallet_id
)
select w.wallet_number,
       w.balance,
       coalesce(s.credits, 0) as credits,
       coalesce(s.debits, 0)  as debits,
       w.balance = coalesce(s.credits, 0) - coalesce(s.debits, 0) as ok
from public.wallets w
left join sums s on s.wallet_id = w.id
union all
select 'TOTAL', (select sum(balance) from public.wallets),
       coalesce(sum(credits), 0), coalesce(sum(debits), 0),
       coalesce(sum(credits), 0) = coalesce(sum(debits), 0)
from sums
order by 1;
