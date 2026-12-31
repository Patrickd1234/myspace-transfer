# Transfer lifecycle

## Sequence diagram

```mermaid
sequenceDiagram
    participant Screen
    participant Auth
    participant Endpoint
    participant Transaction
    participant Tables

       Screen->>Endpoint: sends the transfer with the key and token
    Endpoint->>Auth: checks the token
    Auth-->>Endpoint: sends back the user id
    Endpoint->>Transaction: carries out the transfer through perform_transfer
    Note over Transaction,Tables: The transaction begins
    Transaction->>Tables: checks if the key was used before, then saves it with a fingerprint of the details
    Transaction->>Tables: locks the wallets
    Transaction->>Tables: checks the recipient and the sender's balance
    Transaction->>Tables: adds the transaction with the status PROCESSING
    Transaction->>Tables: writes the debit and credit, and updates both wallet balances
    Transaction->>Tables: sets the status to SUCCESSFUL and saves the reply with the key
    Note over Transaction,Tables: The transaction commits
    Transaction-->>Endpoint: sends back the result
    Endpoint-->>Screen: sends the result and the screen displays Successful
    Note over Screen,Endpoint: If the reply is lost
    Endpoint--xScreen: the reply is lost and doesn't reach the screen
    Screen->>Endpoint: calls GET /transfers/status with the key and token
    Endpoint->>Auth: checks the token
    Auth-->>Endpoint: sends back the user id
    Endpoint->>Tables: finds the transfer using the key and user id
    Tables-->>Endpoint: sends back the status SUCCESSFUL
    Endpoint-->>Screen: relays the result back and the screen shows Successful

```

## A successful transfer, step by step

1. The user presses Confirm, and the key is created by `startPending` in `pendingTransfer.js`. The key and details are saved in sessionStorage, so that they are not lost during a refresh. The user sees Processing and the Confirm button is disabled.

2. The `send` function in `transferApi.js` sends the transfer to `POST /transfers` with the key and token. The user still sees Processing.

3. The backend, in `handler.js`, checks the token through `getUserId`, the key through `isUuid` and the details of the transfer through `validateTransfer`, and if everything is right, it calls `performTransfer` to perform the transaction. The token tells who the sender is, because an altered token would break the seal and be rejected by the backend. The user still sees Processing.

4. In the database, `perform_transfer` first saves the idempotency key so that it can stop a transaction if it repeats, then locks the wallets so that two transactions do not happen at the same time and overwrite the balance of one another, then checks the recipient's details and that the sender has enough money. Then it adds a record to `transactions` with the status PROCESSING, writes the debit and credit in `ledger_entries` and updates both balances. Then it changes the status to SUCCESSFUL and saves the reply with the key. Then it finally commits. If anything failed before that, the transaction would be rolled back. The user still sees Processing, because the backend has to relay the result first, then `readAnswer` picks the status.

5. The backend sends back the result of the transfer, then `readAnswer` only says Successful when the status says so. `finishPending` removes the key and details from sessionStorage so that the next transfer does not use the old key. Then the screen shows Successful with the reference number.

## What happens when something goes wrong

### Insufficient funds

The database stopped at the balance check and there were no entries in the ledger. In `transactions`, it saves a record with the status `FAILED` and the reason `INSUFFICIENT_FUNDS`, and the key is saved in `idempotency_keys` with the reply that was given. The user sees a Failed status with the reason for the failure.

### An error partway through the transaction

The debit had already been written, but then it broke partway, so the database rolls back the transaction and nothing is left in the transaction record. The user sees Pending confirmation and can press Try again. It sends the same key, and it is safe because nothing is left from the first try, not even the key, so the transfer would run once.

### The reply is lost after the commit

The database had already recorded the transaction but the reply is lost. The screen shows Pending confirmation, then `ask` calls `GET /transfers/status` using the key. It finds the record, so the user sees the status Successful and the money moved once.

### A page refresh while the transfer is processing

The refresh clears the page, but the details of the transfer and idempotency key are still in the sessionStorage, so when the page opens again, the app checks the previous key rather than creating a new one. `loadPending` finds the saved details and key in sessionStorage, and `resume` asks the backend for the status of that key. `GET /transfers/status` then finds the transfer and relays back the status. The user first sees Pending confirmation, then Successful once the status comes back.
