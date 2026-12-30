// Asking what happened to a transfer, and breaking transfers on purpose.
import { after, before, beforeEach, test } from "node:test"
import assert from "node:assert/strict"
import { AFTER_ONE, START, createDatabase, resetDatabase, snapshot } from "../support/database.js"
import { KEY, VALID, createTestBackend, lookUp, send } from "../support/backend.js"
import { isSimulationAllowed } from "../../supabase/functions/transfers/simulate.js"

const UNUSED_KEY = "99999999-9999-4999-8999-999999999999"
let db
let handle
let simulating

before(async () => {
  db = await createDatabase()
  handle = createTestBackend(db)
  simulating = createTestBackend(db, { isSimulationAllowed: true })
})
beforeEach(() => resetDatabase(db))
after(() => db.close())

test("STS-06: Alice can search by id, reference and key; Bob can search by id", async () => {
  const { body: { data: sent } } = await send(handle)
  const answers = [
    await lookUp(handle, { transaction_id: sent.transaction_id }),
    await lookUp(handle, { reference: sent.reference }),
    await lookUp(handle, { idempotency_key: KEY }),
    await lookUp(handle, { transaction_id: sent.transaction_id }, "bob-token"),
  ]
  for (const { status, body } of answers) {
    assert.equal(status, 200)
    const { updated_at, failure_reason, ...rest } = body.data
    assert.deepEqual(rest, sent)
    assert.equal(failure_reason, null)
    assert.ok(updated_at)
  }
})

test("STS-06, SEC-05: strangers and unused keys get the same 404", async () => {
  const { body: { data: sent } } = await send(handle)
  const answers = [
    await lookUp(handle, { transaction_id: sent.transaction_id }, "mallory-token"),
    await lookUp(handle, { reference: sent.reference }, "mallory-token"),
    await lookUp(handle, { idempotency_key: KEY }, "mallory-token"),
    await lookUp(handle, { idempotency_key: UNUSED_KEY }),
  ]
  for (const answer of answers) {
    assert.equal(answer.status, 404)
    assert.equal(answer.body.error.code, "NOT_FOUND")
    assert.deepEqual(answer.body, answers[3].body)
  }
})

test("STS-02: a rejected transfer shows FAILED with its reason", async () => {
  await send(handle, { token: "bob-token", body: { ...VALID, recipient_wallet_number: "1000000001", amount: 1000001 } })
  const { body } = await lookUp(handle, { idempotency_key: KEY }, "bob-token")
  assert.equal(body.data.status, "FAILED")
  assert.equal(body.data.failure_reason, "INSUFFICIENT_FUNDS")
  assert.deepEqual(await snapshot(db), { ...START, transfers: 1, keys: 1 })
})

test("SEC-01: looking up a status without signing in gets 401", async () => {
  await send(handle)
  assert.equal((await lookUp(handle, { idempotency_key: KEY }, null)).status, 401)
  assert.equal((await lookUp(handle, { idempotency_key: KEY }, "tampered")).status, 401)
})

test("a search needs exactly one valid value", async () => {
  for (const search of [{}, { idempotency_key: "nope" }, { transaction_id: "nope" }, { idempotency_key: KEY, reference: "OS-1" }]) {
    assert.equal((await lookUp(handle, search)).status, 400)
  }
})

test("STS-04, IDM-05: breaking a transfer halfway changes nothing, and the retry runs once", async (t) => {
  t.mock.method(console, "error", () => {})
  const broken = await send(simulating, { simulate: "mid-transaction" })
  assert.equal(broken.status, 500)
  assert.equal(broken.body.error.code, "INTERNAL_ERROR")
  assert.doesNotMatch(JSON.stringify(broken.body), /Simulated|debit/i)
  assert.deepEqual(await snapshot(db), START)
  assert.equal((await lookUp(simulating, { idempotency_key: KEY })).status, 404)

  const retry = await send(simulating)
  assert.equal(retry.status, 200)
  assert.equal(retry.replayed, null)
  assert.deepEqual(await snapshot(db), AFTER_ONE)
})

test("STS-05, IDM-06: after a lost reply, the key finds the transfer and a retry is a replay", async () => {
  let whileWaiting
  const slow = createTestBackend(db, {
    isSimulationAllowed: true,
    // Runs while the reply is being held back: the screen gives up and asks.
    delay: async () => { whileWaiting = await lookUp(handle, { idempotency_key: KEY }) },
  })
  const lost = await send(slow, { simulate: "delay-after-commit" })
  assert.equal(whileWaiting.body.data.status, "SUCCESSFUL")
  assert.deepEqual(await snapshot(db), AFTER_ONE)

  const retry = await send(handle)
  assert.equal(retry.replayed, "true")
  assert.deepEqual(retry.body, lost.body)
  assert.deepEqual(await snapshot(db), AFTER_ONE)
})

test("STS-07: the switches are ignored unless a development server allows them", async () => {
  let delays = 0
  const normal = createTestBackend(db, { delay: async () => { delays += 1 } })
  assert.equal((await send(normal, { simulate: "mid-transaction" })).status, 200)
  assert.equal((await send(normal, { simulate: "delay-after-commit" })).replayed, "true")
  assert.equal(delays, 0)
  assert.deepEqual(await snapshot(db), AFTER_ONE)

  const allowedWith = (settings) => isSimulationAllowed((name) => settings[name])
  assert.equal(allowedWith({}), false)
  assert.equal(allowedWith({ ALLOW_FAILURE_SIMULATION: "true" }), false)
  assert.equal(allowedWith({ APP_ENV: "production", ALLOW_FAILURE_SIMULATION: "true" }), false)
  assert.equal(allowedWith({ APP_ENV: "development", ALLOW_FAILURE_SIMULATION: "true" }), true)
})
