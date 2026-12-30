# Written answers

## Question 1: Atomicity

`perform_transfer` does the whole transfer, and it is all or nothing: either everything is written or nothing happened. The wallets are updated with the new balances, `transactions` is updated with its right status, the debit and credit are written in `ledger_entries`, and the key is saved in `idempotency_keys`. The transaction starts after the backend has validated all the details the user gave, and it is only committed when the process is completed without an error. If there is an error before the commit, the wallets keep their original balances, the key is not saved and the ledger entries get rolled back. If one side is saved separately from the other, one side could be debited while the other side is not credited. The debit would stay, because it was already committed.

## Question 2: Double-entry ledger

The system records a debit and a credit entry for every transfer rather than just updating the balance, because if the balances are updated alone, the new balance overwrites the old one, and if there is a complaint, reconciliation would not be able to solve where and what happened. Every balance is proved correct by the `ledger_entries`, ensuring that the balance always equals the wallet's credits minus its debits. I check this with `supabase/verify_ledger.sql`. Across the whole system, all the debits must equal all the credits.

## Question 3: Idempotency

The idempotency key makes sure that a transaction carrying the same key only runs once. The constraint that enforces this, `idempotency_keys_unique_per_user`, makes sure that a user cannot have a key saved twice. `perform_transfer` saves and checks the key. If the same key comes again with the same details, the user gets the original transaction back and no additional money is moved. A reused key with different details must be rejected because it could give the user the wrong reply: they would get the first transaction's result while thinking it is the new transfer that went. Every key carries its own fingerprint of the details, so `perform_transfer` can tell when they are different. Disabling the button is not enough because a user might refresh and try again, which may result in duplicate transactions.

## Question 4: Failed transfers

The system records the reason for the transfer failure in `transactions`, along with the key for that transfer in `idempotency_keys`. For insufficient funds, it saves the status `FAILED` with the reason `INSUFFICIENT_FUNDS`. When it fails partway, the function stops and it is not recorded, so the database rolls back the transaction, following the rule of both halves or none. There are no entries because the transaction was never completed.

## Question 5: Reversals (design only)

I would reverse the transaction by writing a new transaction with the opposite entries on the ledger, so that the history tallies. The recipient's wallet is debited and the sender's wallet is credited. The original transaction and its entries remain, to show how we got there. The reversal carries the id of the original transfer and rejects any other reversal that carries the same id. I would add a column to `transactions` that holds the id of the reversed transaction, and make it unique, so that the original transaction can only be reversed once. A reversal is different from a failed transfer because it was completed, while a failed one never got completed.

## Question 6: Reconciliation (design only)

I would check what `transactions` says about which wallet was debited and credited, and check `ledger_entries` to confirm that debit = credit. The mismatch would be a missing entry, a different amount, or an entry when the transfer did not go through. I would also compare each wallet's balance with its total credits minus its debits. After the mismatch is found, it should be reported, then investigated to know why and how it happened, and corrected if need be with a new entry, without editing the old ones. If it changes the records, the ledger might match but it does not explain where the money went.

## Question 7: Lost response

The user keeps seeing Pending confirmation while the app asks for the status. The app asks the backend, using the key, what happened to this particular transaction. The backend checks by calling the function `get_transfer_status` with this particular key, then the status in `transactions` is relayed back to the screen. The status is `SUCCESSFUL`, so the user finally sees Successful. Asking does not send a second transfer, because the function only reads the transaction status and does not alter it.

## Question 8: Refresh during processing

The backend does not notice the refresh. The key is stored in a notepad called sessionStorage by `pendingTransfer.js` before sending the transfer, so it is saved and not affected by the refresh, while the app shows Pending confirmation. When the page opens again, the app asks for the status instead of sending again, because the refresh did not affect the backend.

## Question 9: Why server-side

The inputs from the screen can be altered or skipped, and the screen can also be out of date. The balance check and ledger writes happen in the database so that it is atomic, meaning that they must be saved together: either both happen or none happen. They also cannot be accessed and altered by any browser. When two transfers arrive at the same moment, `perform_transfer` locks the wallet first, so both cannot spend the same money. The screen still helps to relay typing mistakes to users quickly, before the transfer reaches the database.

## Question 10: Testing approach

For atomicity, the test "a failure after the debit undoes everything, and the retry runs once" in `tests/db/transfer.test.js` checks whether, after the transfer breaks, the transaction got stored in the database and in `ledger_entries`, which would prove it is not atomic. For idempotency, the test sends the same request twice with the same key and checks if the transaction happens twice. The first test would fail if, after the transfer breaks, the ledger still records the transaction. A debit entry would be left and the credit entry would be missing.
