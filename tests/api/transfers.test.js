// Sends real HTTP-style requests through the backend code into a real PostgreSQL.
import { after, before, beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { AFTER_ONE, START, createDatabase, resetDatabase, snapshot } from "../support/database.js"
import { VALID, createTestBackend, send as sendTo } from "../support/backend.js"

let db
let handle

before(async () => {
  db = await createDatabase()
  handle = createTestBackend(db)
})
beforeEach(() => resetDatabase(db))
after(() => db.close())

const send = ({ using = handle, ...options } = {}) => sendTo(using, options)


async function assertRejected(options, status, code) {
  const result = await send(options)
  assert.equal(result.status, status, JSON.stringify(options))
  assert.equal(result.body.data, null)
  assert.equal(result.body.error.code, code)
  assert.deepEqual(await snapshot(db), START)
  return result.body.error
}

test("TXN-01, TXN-06: a valid request moves the money and returns the agreed fields", async () => {
  const { status, body, replayed } = await send()
  assert.equal(status, 200)
  assert.equal(replayed, null)
  assert.equal(body.error, null)
  assert.deepEqual(Object.keys(body.data).sort(), ["amount", "created_at", "reference", "status", "total_debit", "transaction_id"])
  assert.equal(body.data.status, "SUCCESSFUL")
  assert.deepEqual(await snapshot(db), AFTER_ONE)
})

test("SEC-01: a missing or bad token gets 401", async () => {
  await assertRejected({ token: null }, 401, "UNAUTHENTICATED")
  await assertRejected({ token: "tampered" }, 401, "UNAUTHENTICATED")
})

test("IDM-03: a missing or malformed key gets 400", async () => {
  await assertRejected({ key: null }, 400, "IDEMPOTENCY_KEY_REQUIRED")
  await assertRejected({ key: "not-a-uuid" }, 400, "IDEMPOTENCY_KEY_REQUIRED")
})

test("TXN-02: invalid amounts get 400 and name the field", async () => {
  for (const amount of [0, -500, 99, 150.5, "1000", 50000001, null, undefined]) {
    const error = await assertRejected({ body: { ...VALID, amount } }, 400, "VALIDATION_ERROR")
    assert.deepEqual(Object.keys(error.details), ["amount"])
  }
})

test("TXN-03: other invalid fields and broken JSON get 400", async () => {
  await assertRejected({ body: { ...VALID, currency: "USD" } }, 400, "VALIDATION_ERROR")
  await assertRejected({ body: { ...VALID, narration: "a".repeat(101) } }, 400, "VALIDATION_ERROR")
  await assertRejected({ body: { ...VALID, recipient_wallet_number: undefined } }, 400, "VALIDATION_ERROR")
  await assertRejected({ body: "not json" }, 400, "VALIDATION_ERROR")
})

test("TXN-04: naming another sender is rejected", async () => {
  await assertRejected({ body: { ...VALID, sender_wallet_id: "1000000002" } }, 400, "VALIDATION_ERROR")
})

test("IDM-01: the same request twice is a replay, even with its fields in another order", async () => {
  const first = await send()
  const second = await send({ body: Object.fromEntries(Object.entries(VALID).reverse()) })
  assert.deepEqual(second, { ...first, replayed: "true" })
  assert.deepEqual(await snapshot(db), AFTER_ONE)
})

test("IDM-02: the same key with a different amount gets 422", async () => {
  await send()
  const { status, body } = await send({ body: { ...VALID, amount: 800000 } })
  assert.equal(status, 422)
  assert.equal(body.error.code, "IDEMPOTENCY_KEY_MISMATCH")
  assert.deepEqual(await snapshot(db), AFTER_ONE)
})

test("STS-02, STS-03: too little money and an unknown wallet get 422 and move nothing", async () => {
  const poor = await send({ token: "bob-token", body: { ...VALID, recipient_wallet_number: "1000000001", amount: 1000001 } })
  assert.equal(poor.status, 422)
  assert.equal(poor.body.error.code, "INSUFFICIENT_FUNDS")
  const unknown = await send({ body: { ...VALID, recipient_wallet_number: "9999999999" } })
  assert.equal(unknown.status, 422)
  assert.equal(unknown.body.error.code, "INVALID_RECIPIENT")
  assert.deepEqual(await snapshot(db), { ...START, transfers: 2, keys: 2 })
})

test("TXN-06: an unexpected error gives a safe message", async (t) => {
  t.mock.method(console, "error", () => {})
  const broken = createTestBackend(db, { performTransfer: async () => { throw new Error("select * from wallets failed") } })
  const { status, body } = await send({ using: broken })
  assert.equal(status, 500)
  assert.equal(body.error.code, "INTERNAL_ERROR")
  assert.doesNotMatch(JSON.stringify(body), /select|wallets/)
})
