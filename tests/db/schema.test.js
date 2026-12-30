import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { createDatabase, verifyLedgerSql } from "../support/database.js"

const ALICE_USER = "a0000000-0000-4000-8000-000000000001"
const KEY = "11111111-1111-4111-8111-111111111111"
let db
let ids

before(async () => {
  db = await createDatabase()
  const { rows } = await db.query(`select
    (select id from wallets where wallet_number = '1000000001') as alice,
    (select id from wallets where wallet_number = '1000000002') as bob,
    (select id from transactions where reference = 'OS-SEED-ALICE') as funding`)
  ids = rows[0]
})
after(() => db.close())

const rejectedBy = (constraint) => (error) => {
  assert.equal(error.constraint, constraint)
  return true
}

const insertTransaction = ({ reference = "OS-TEST", amount = 100, status = "PENDING" }) =>
  db.query(
    `insert into transactions (reference, sender_wallet_id, recipient_wallet_id, amount, total_debit, status)
     values ($1, $2, $3, $4, $4, $5)`,
    [reference, ids.alice, ids.bob, amount, status],
  )

const insertEntry = (direction, amount) =>
  db.query("insert into ledger_entries (transaction_id, wallet_id, direction, amount) values ($1, $2, $3, $4)",
    [ids.funding, ids.alice, direction, amount])

test("SET-03: amounts of zero or less are rejected", async () => {
  await assert.rejects(insertTransaction({ amount: 0 }), rejectedBy("transactions_amount_positive"))
  await assert.rejects(insertTransaction({ amount: -500 }), rejectedBy("transactions_amount_positive"))
  await assert.rejects(insertEntry("DEBIT", 0), rejectedBy("ledger_amount_positive"))
  await assert.rejects(insertEntry("DEBIT", -500), rejectedBy("ledger_amount_positive"))
})

test("SET-03, STS-01: unknown statuses are rejected", async () => {
  await assert.rejects(insertTransaction({ status: "DONE" }), rejectedBy("transactions_status_allowed"))
  await db.transaction(async (tx) => {
    await tx.query(`insert into transactions (reference, sender_wallet_id, recipient_wallet_id, amount, total_debit)
      values ('OS-STS01', $1, $2, 100, 100)`, [ids.alice, ids.bob])
    await assert.rejects(tx.query("update transactions set status = 'COMPLETED' where reference = 'OS-STS01'"),
      rejectedBy("transactions_status_allowed"))
    await tx.rollback()
  })
})

test("SET-03: an unknown ledger direction is rejected", async () => {
  await assert.rejects(insertEntry("X", 100), rejectedBy("ledger_direction_allowed"))
})

test("SET-03: a duplicate reference is rejected", async () => {
  await assert.rejects(insertTransaction({ reference: "OS-SEED-ALICE" }), rejectedBy("transactions_reference_unique"))
})

test("SET-03: a second wallet and a repeated wallet number are rejected", async () => {
  await assert.rejects(db.query("insert into wallets (wallet_number, user_id) values ('1999999999', $1)", [ALICE_USER]),
    rejectedBy("wallets_one_per_user"))
  await assert.rejects(db.query("insert into wallets (wallet_number, kind) values ('1000000001', 'SYSTEM')"),
    rejectedBy("wallets_number_unique"))
})

test("SET-03: a negative user balance is rejected", async () => {
  await assert.rejects(db.query("update wallets set balance = -1 where id = $1", [ids.alice]),
    rejectedBy("wallets_balance_not_negative"))
})

test("LED-03: a duplicate ledger entry is rejected", async () => {
  await assert.rejects(insertEntry("CREDIT", 5000000), rejectedBy("ledger_no_duplicates"))
})

test("IDM-04: the same user cannot store the same key twice", async () => {
  const insertKey = () => db.query("insert into idempotency_keys (user_id, key, request_hash) values ($1, $2, 'hash')", [ALICE_USER, KEY])
  await insertKey()
  await assert.rejects(insertKey(), rejectedBy("idempotency_keys_unique_per_user"))
  await db.query("delete from idempotency_keys where key = $1", [KEY])
})

test("SET-04: each seeded balance is backed by a funding transaction with matching entries", async () => {
  const { rows } = await db.query(`
    select u.email, w.balance, t.type, t.status, c.amount as credit, d.amount as debit
    from wallets w
    join auth.users u on u.id = w.user_id
    join transactions t on t.recipient_wallet_id = w.id
    join ledger_entries c on c.transaction_id = t.id and c.wallet_id = w.id and c.direction = 'CREDIT'
    join ledger_entries d on d.transaction_id = t.id and d.wallet_id = t.sender_wallet_id and d.direction = 'DEBIT'
    order by u.email`)
  const funded = (email, amount) => ({ email, balance: amount, type: "FUNDING", status: "SUCCESSFUL", credit: amount, debit: amount })
  assert.deepEqual(rows, [
    funded("alice@example.test", 5000000),
    funded("bob@example.test", 1000000),
    funded("mallory@example.test", 100000),
  ])
})

test("LED-02: every balance equals its ledger, and debits equal credits", async () => {
  const { rows } = await db.query(verifyLedgerSql)
  assert.equal(rows.length, 5)
  assert.ok(rows.every((row) => row.ok), JSON.stringify(rows))
})

test("LED-04: ledger entries and finished transactions cannot be changed, even by the owner", async () => {
  await assert.rejects(db.query("update ledger_entries set amount = 1"), /cannot be changed/)
  await assert.rejects(db.query("delete from ledger_entries"), /cannot be changed/)
  await assert.rejects(db.query("update transactions set amount = 1, total_debit = 1"), /cannot be changed/)
})

test("SEC-02, SEC-03, SEC-05: browser roles cannot read or write any financial table", async () => {
  for (const role of ["anon", "authenticated"]) {
    for (const table of ["wallets", "transactions", "ledger_entries", "idempotency_keys"]) {
      for (const sql of [`select * from ${table}`, `insert into ${table} default values`, `update ${table} set created_at = now()`, `delete from ${table}`]) {
        await db.exec(`set role ${role}`)
        try {
          await assert.rejects(db.query(sql), /permission denied/, `${role}: ${sql}`)
        } finally {
          await db.exec("reset role")
        }
      }
    }
  }
})
