# Myspace transfer

One simulated transfer from a screen, through a backend, into a database. No real money.

## Stack

| Part | Choice | Why |
|---|---|---|
| Frontend | React + Vite | Simple to run, and enough for one screen |
| Backend | Supabase Edge Functions | Runs on the server, so the browser never moves money |
| Database | PostgreSQL (Supabase) | Transactions, locks and constraints protect the money |
| Sign-in | Supabase Auth | The server can identify the user from a token |
| Tests | Node test runner + PGlite, Vitest + Testing Library | A real, disposable PostgreSQL with no installation, and a pretend browser for the screen |

## Setup

You need Node 24.15 or newer (or 22.22.2 or newer on version 22). Docker is not needed.

### Run the tests

No account or settings needed. Each test file makes its own temporary PostgreSQL.

```
npm install
npm test
```

### Run the app

1. Create a **new, empty** project on [supabase.com](https://supabase.com) and copy its project ref.
2. Connect to it. The database password is the one chosen when the project was created.

   ```
   npx supabase login
   npx supabase link --project-ref <your-ref>
   ```

3. Create the tables, rules, accounts and starting balances. **This wipes the linked database.** Run it again at any time to return to the starting balances.

   ```
   npm run db:reset
   ```

4. Put the backend online, and turn on failure simulation (development only).

   ```
   npx supabase functions deploy transfers --use-api
   npx supabase secrets set APP_ENV=development ALLOW_FAILURE_SIMULATION=true
   ```

5. Copy `.env.example` to `.env` and fill in the two `VITE_` values from the project's API settings. Use the **publishable** key, never the secret one.
6. Open the app, then sign in with a test account below.

   ```
   npm run dev
   ```

`npm run build` makes the production version in `dist/`.

### Call the endpoints without the screen

Get a token by signing in, then send it with each request:

```
curl -X POST "https://<your-ref>.supabase.co/auth/v1/token?grant_type=password" \
  -H "apikey: <publishable-key>" -H "Content-Type: application/json" \
  -d '{"email":"alice@example.test","password":"Password123!"}'

curl -X POST "https://<your-ref>.supabase.co/functions/v1/transfers" \
  -H "apikey: <publishable-key>" -H "Authorization: Bearer <access_token>" \
  -H "Idempotency-Key: <a new UUID>" -H "Content-Type: application/json" \
  -d '{"recipient_wallet_number":"1000000002","amount":500000,"currency":"NGN"}'
```

## Test accounts (development only)

Password for all: `Password123!`

| Account | Wallet number | Starting balance |
|---|---|---|
| alice@example.test | 1000000001 | ₦50,000.00 |
| bob@example.test | 1000000002 | ₦10,000.00 |
| mallory@example.test | 1000000003 | ₦1,000.00 |

Money enters through the system funding wallet (`0000000000`). Funding debits it and credits the user, so its balance is minus all the money issued, and all wallets together add up to zero.

`supabase/verify_ledger.sql` checks that every balance equals credits minus debits, and that total debits equal total credits.

## Rules in the database

### wallets
| Rule | Why it exists |
|---|---|
| `wallets_number_unique` | A number leads to exactly one wallet; also the index for finding a recipient |
| `wallets_one_per_user` | One wallet per user; also the index for finding the sender |
| `wallets_number_format` | Wallet numbers are always 10 digits |
| `wallets_kind_allowed` | Only user and system wallets exist |
| `wallets_currency_ngn` | Naira only |
| `wallets_owner_matches_kind` | A user wallet has an owner; the system wallet has none |
| `wallets_balance_not_negative` | A user can never go below ₦0.00 |
| `wallets_one_system_wallet` (index) | Only one source of simulated money |
| `user_id` foreign key | The owner must be a real user |

### transactions
| Rule | Why it exists |
|---|---|
| `transactions_reference_unique` | Each reference finds one transaction; also the lookup index |
| `transactions_type_allowed` | Only transfers and funding exist |
| `transactions_amount_positive` | Zero or negative amounts are not transfers |
| `transactions_total_equals_amount` | There are no fees |
| `transactions_currency_ngn` | Naira only |
| `transactions_narration_length` | At most 100 characters |
| `transactions_status_allowed` | Only the four allowed statuses |
| `transactions_failed_has_reason` | A failure always has a reason, and nothing else has one |
| `transactions_recipient_required` | Only a failed transfer may lack a valid recipient |
| `transactions_different_wallets` | Nobody can send to their own wallet |
| `transactions_by_sender`, `transactions_by_recipient` (indexes) | Find a wallet's transactions quickly |
| Wallet foreign keys | Both sides must be real wallets |
| `finished_transactions_are_final` (trigger) | SUCCESSFUL and FAILED never change |

### ledger_entries
| Rule | Why it exists |
|---|---|
| `ledger_direction_allowed` | Only DEBIT or CREDIT |
| `ledger_amount_positive` | The direction shows the side, so amounts stay positive |
| `ledger_no_duplicates` | The same posting cannot be written twice |
| `ledger_entries_by_wallet` (index) | Add up one wallet's entries quickly |
| Foreign keys | Each entry belongs to a real transaction and wallet |
| `ledger_entries_are_permanent` (trigger) | Entries are never edited or deleted |

### idempotency_keys
| Rule | Why it exists |
|---|---|
| `idempotency_keys_unique_per_user` | A user cannot use one key for two transfers; also the lookup index |
| Foreign keys | Each key belongs to a real user and transaction |

## Who can reach the tables

Signed-in and signed-out browsers have no access to these four tables. The backend can read three of them and cannot write to any directly.

## The transfer

`perform_transfer` in `supabase/migrations/20261228110000_perform_transfer.sql` does the whole transfer in one database transaction, in this order:

1. Save the idempotency key, and stop if it was already used
2. Lock both wallets, always in the same order, so two opposite transfers cannot block each other
3. Check the recipient and the balance
4. Write the debit and credit, and update both balances
5. Mark the transaction SUCCESSFUL and save the result with the key
6. Commit

Only the backend can call it. Signed-in and signed-out browsers are refused.

## Decisions

- **Rejected transfers are recorded.** Insufficient funds and invalid recipients create a `FAILED` transaction with a reason and no ledger entries, so there is a record of what happened.
- **Rejected results are replayed.** The same key always gives the same answer. To try again after fixing the problem, the user starts a new transfer with a new key.
- **Unexpected errors record nothing.** Everything rolls back, including the key, so a retry with the same key is safe.
- **Unknown request fields are rejected.** A body that names a sender (for example `sender_wallet_id`) gets `400 VALIDATION_ERROR`. The sender is always the signed-in user.

## The backend

`supabase/functions/transfers/` handles `POST {BASE_URL}/transfers`, where `BASE_URL` is `https://<your-ref>.supabase.co/functions/v1`. It checks the token, then the key, then the details, and only then calls `perform_transfer`.

| File | Job |
|---|---|
| `index.ts` | Connects the handler to Supabase sign-in and the database |
| `handler.js` | Runs the checks in order |
| `validate.js` | Checks the details and makes the fingerprint |
| `responses.js` | Gives every reply the same shape |

The tests run this code against a real PostgreSQL. Supabase's sign-in service is replaced with test tokens.

## Asking what happened

`GET {BASE_URL}/transfers/status` takes one of `transaction_id`, `reference` or `idempotency_key`, and calls `get_transfer_status`. Only the sender and recipient can see a transfer. Everyone else gets the same `404 NOT_FOUND` as for a transfer that does not exist.

After a lost reply the screen has no transaction id, but it still has the key it created, so it searches by key.

## The screen

`frontend/` holds one page. It uses Supabase only to sign in. Every transfer goes through our own backend.

| File | Job |
|---|---|
| `TransferPage.jsx` | Moves from the form to the confirmation, then to the result |
| `lib/transferForm.js`, `lib/money.js` | Check the form and turn naira text into whole kobo |
| `lib/pendingTransfer.js` | Keeps the key and details in `sessionStorage`, saved before anything is sent |
| `lib/transferFlow.js` | Sends once, asks for the status, and recovers after a refresh |
| `lib/screenState.js` | Chooses Processing, Pending confirmation, Successful or Failed from the backend's answer |
| `lib/transferApi.js` | Talks to the backend, and gives up waiting after 10 seconds |

To see a failure while developing, open the page with `?simulate=delay-after-commit` or `?simulate=mid-transaction`.

## Breaking a transfer on purpose

Development only. It needs both server settings, `APP_ENV=development` and `ALLOW_FAILURE_SIMULATION=true`, and this request header:

| `X-Simulate-Failure` | What happens |
|---|---|
| `mid-transaction` | An error after the debit is written, so everything rolls back |
| `delay-after-commit` | The money moves, but the reply is held back for 20 seconds |

Without both settings, the header is ignored.

## Testing

`npm test` runs everything. `npm run test:db` runs only the database tests, and `npm run test:ui` only the page tests.

- The database and backend tests use a real, temporary PostgreSQL (PGlite) with the same migrations and seed data. The backend tests run the real handler in the same process. Only Supabase's sign-in service is replaced, with test tokens.
- The page tests use a pretend browser and prepared replies.

| Scenario | Covered by |
|---|---|
| SET-01, SET-06, TXN-05 | Manual review. See Setup, Rules in the database, and The transfer |
| SET-02 | `npm run db:reset`. The tests also apply every migration from zero |
| SET-03, SET-04 | `tests/db/schema.test.js` |
| SET-05 | Manual search of the build and the files for secrets |
| TXN-01 | `tests/db/transfer.test.js`, `tests/api/transfers.test.js` |
| TXN-02, TXN-03, TXN-04, TXN-06 | `tests/api/transfers.test.js` |
| IDM-01, IDM-02 | `tests/db/transfer.test.js`, `tests/api/transfers.test.js` |
| IDM-03 | `tests/api/transfers.test.js` |
| IDM-04 | `tests/db/schema.test.js` |
| IDM-05 | `tests/db/transfer.test.js`, `tests/api/status.test.js` |
| IDM-06 | `tests/api/status.test.js` |
| IDM-07, IDM-08 | `tests/db/transfer.test.js` |
| LED-01 | `tests/db/transfer.test.js` |
| LED-02 | `tests/db/schema.test.js`, `tests/db/transfer.test.js`, `supabase/verify_ledger.sql` |
| LED-03, LED-04 | `tests/db/schema.test.js` |
| STS-01 | `tests/db/schema.test.js` |
| STS-02 | `tests/db/transfer.test.js`, `tests/api/transfers.test.js`, `tests/api/status.test.js` |
| STS-03 | `tests/db/transfer.test.js`, `tests/api/transfers.test.js` |
| STS-04 | `tests/db/transfer.test.js`, `tests/api/status.test.js` |
| STS-05, STS-06, STS-07 | `tests/api/status.test.js` |
| SEC-01 | `tests/api/transfers.test.js`, `tests/api/status.test.js` |
| SEC-02, SEC-03 | `tests/db/schema.test.js` |
| SEC-04 | `tests/db/transfer.test.js` |
| SEC-05 | `tests/db/schema.test.js`, `tests/api/status.test.js` |
| FE-01, FE-03, FE-04, FE-05, FE-07, FE-08 | `tests/ui/transfer-page.test.jsx` |
| FE-02 | `tests/screen/helpers.test.js` |
| FE-06 | By hand with `?simulate=delay-after-commit`, and `tests/screen/flow.test.js` |

An expired token has no automated test of its own. Supabase Auth decides whether a token is valid, and the backend answers 401 to any token it refuses.

By hand on a real Supabase project: a successful transfer, insufficient funds, a lost reply, and a mid-transaction failure followed by a retry. The balances and ledger were checked afterwards. `docs/screenshots/` shows the screens.
