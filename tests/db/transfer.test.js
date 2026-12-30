import { after, before, beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { START, createDatabase, resetDatabase, snapshot, verifyLedgerSql } from "../support/database.js"

const ALICE = { user: "a0000000-0000-4000-8000-000000000001", wallet: "1000000001" }
const BOB = { user: "b0000000-0000-4000-8000-000000000002", wallet: "1000000002" }
const KEY = "11111111-1111-4111-8111-111111111111"
let db

before(async () => { db = await createDatabase() })
beforeEach(() => resetDatabase(db))
after(() => db.close())

// Calls the function exactly as the backend will: as service_role.
async function transfer({ from = ALICE, to = BOB.wallet, amount = 500000, key = KEY, hash = `${to}:${amount}`, failAfterDebit = false } = {}) {
  await db.exec("set role service_role")
  try {
    const { rows } = await db.query("select perform_transfer($1, $2, $3, $4, $5, null, $6) as result",
      [from.user, key, hash, to, amount, failAfterDebit])
    return rows[0].result
  } finally {
    await db.exec("reset role")
  }
}


async function assertLedgerBalances() {
  const { rows } = await db.query(verifyLedgerSql)
  assert.ok(rows.every((row) => row.ok), JSON.stringify(rows))
}

test("TXN-01, LED-01, LED-02: a transfer moves money once, with one debit and one credit", async () => {
  const result = await transfer()

  assert.equal(result.http_status, 200)
  assert.equal(result.replayed, false)
  assert.equal(result.body.error, null)
  assert.equal(result.body.data.status, "SUCCESSFUL")
  assert.match(result.body.data.reference, /^OS-\d{8}-[0-9A-F]{8}$/)
  assert.deepEqual(await snapshot(db), { alice: 4500000, bob: 1500000, transfers: 1, entries: 2, keys: 1 })

  const { rows } = await db.query(`select w.wallet_number, e.direction, e.amount from ledger_entries e
    join wallets w on w.id = e.wallet_id where e.transaction_id = $1 order by e.direction desc`, [result.body.data.transaction_id])
  assert.deepEqual(rows, [
    { wallet_number: ALICE.wallet, direction: "DEBIT", amount: 500000 },
    { wallet_number: BOB.wallet, direction: "CREDIT", amount: 500000 },
  ])
  await assertLedgerBalances()
})

test("IDM-01: the same request twice returns the first result and moves nothing more", async () => {
  const first = await transfer()
  const second = await transfer()

  assert.deepEqual(second, { ...first, replayed: true })
  assert.deepEqual(await snapshot(db), { alice: 4500000, bob: 1500000, transfers: 1, entries: 2, keys: 1 })
})

test("IDM-02: the same key with a different amount is rejected", async () => {
  await transfer()
  const result = await transfer({ amount: 800000 })

  assert.equal(result.http_status, 422)
  assert.equal(result.body.error.code, "IDEMPOTENCY_KEY_MISMATCH")
  assert.equal(result.body.data, null)
  assert.deepEqual(await snapshot(db), { alice: 4500000, bob: 1500000, transfers: 1, entries: 2, keys: 1 })
})

test("STS-04, IDM-05: a failure after the debit undoes everything, and the retry runs once", async () => {
  await assert.rejects(transfer({ failAfterDebit: true }), /Simulated failure/)
  assert.deepEqual(await snapshot(db), START)

  const retry = await transfer()
  assert.equal(retry.http_status, 200)
  assert.equal(retry.replayed, false)
  assert.deepEqual(await snapshot(db), { alice: 4500000, bob: 1500000, transfers: 1, entries: 2, keys: 1 })
  await assertLedgerBalances()
})

test("IDM-07: Bob can use a key value that Alice already used", async () => {
  const alices = await transfer()
  const bobs = await transfer({ from: BOB, to: ALICE.wallet, amount: 100000 })

  assert.equal(bobs.http_status, 200)
  assert.equal(bobs.replayed, false)
  assert.notEqual(bobs.body.data.transaction_id, alices.body.data.transaction_id)
  assert.deepEqual(await snapshot(db), { alice: 4600000, bob: 1400000, transfers: 2, entries: 4, keys: 2 })
})

test("STS-02, IDM-08: too little money is recorded as FAILED, moves nothing, and is replayed", async () => {
  const request = { from: BOB, to: ALICE.wallet, amount: 1000001 }
  const first = await transfer(request)
  const second = await transfer(request)

  assert.equal(first.http_status, 422)
  assert.equal(first.body.error.code, "INSUFFICIENT_FUNDS")
  assert.deepEqual(second, { ...first, replayed: true })
  assert.deepEqual(await snapshot(db), { ...START, transfers: 1, keys: 1 })
  const { rows } = await db.query("select status, failure_reason from transactions where type = 'TRANSFER'")
  assert.deepEqual(rows, [{ status: "FAILED", failure_reason: "INSUFFICIENT_FUNDS" }])
})

test("a user can send exactly their whole balance", async () => {
  const result = await transfer({ from: BOB, to: ALICE.wallet, amount: 1000000 })
  assert.equal(result.http_status, 200)
  assert.deepEqual(await snapshot(db), { alice: 6000000, bob: 0, transfers: 1, entries: 2, keys: 1 })
})

test("STS-03: an unknown wallet, your own wallet and the system wallet are invalid recipients", async () => {
  const recipients = ["9999999999", ALICE.wallet, "0000000000"]
  for (const [index, to] of recipients.entries()) {
    const result = await transfer({ to, key: `22222222-2222-4222-8222-22222222222${index}` })
    assert.equal(result.http_status, 422)
    assert.equal(result.body.error.code, "INVALID_RECIPIENT")
  }
  assert.deepEqual(await snapshot(db), { ...START, transfers: 3, keys: 3 })
})

test("SEC-04: browsers cannot call the transfer function", async () => {
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`)
    try {
      await assert.rejects(
        db.query("select perform_transfer($1, $2, 'hash', $3, 500000)", [BOB.user, KEY, ALICE.wallet]),
        /permission denied/)
    } finally {
      await db.exec("reset role")
    }
  }
  assert.deepEqual(await snapshot(db), START)
})
