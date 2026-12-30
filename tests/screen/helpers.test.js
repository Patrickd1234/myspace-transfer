// The screen's two helpers: remembering a transfer, and converting money.
import { test } from "node:test"
import assert from "node:assert/strict"
import { formatKobo, nairaToKobo } from "../../frontend/src/lib/money.js"
import { finishPending, loadPending, startPending } from "../../frontend/src/lib/pendingTransfer.js"
import { createStorage } from "../support/storage.js"

const TO_BOB = { recipient_wallet_number: "1000000002", amount: 200000, currency: "NGN", narration: null }


test("the key and details can still be found after a refresh", () => {
  const storage = createStorage()
  const pending = startPending(storage, "alice", TO_BOB)
  assert.match(pending.key, /^[0-9a-f-]{36}$/)
  assert.deepEqual(loadPending(storage, "alice"), pending)
})

test("confirming again while a transfer is in progress keeps the same key", () => {
  const storage = createStorage()
  const first = startPending(storage, "alice", TO_BOB)
  assert.deepEqual(startPending(storage, "alice", TO_BOB), first)
})

test("a new transfer gets a new key, even with the same details", () => {
  const storage = createStorage()
  const first = startPending(storage, "alice", TO_BOB)
  finishPending(storage, "alice")
  assert.equal(loadPending(storage, "alice"), null)
  assert.notEqual(startPending(storage, "alice", TO_BOB).key, first.key)
})

test("one user never sees another user's transfer", () => {
  const storage = createStorage()
  startPending(storage, "alice", TO_BOB)
  assert.equal(loadPending(storage, "bob"), null)
})

test("if the key cannot be saved, starting stops with an error", () => {
  const full = { ...createStorage(), setItem: () => { throw new Error("storage is full") } }
  assert.throws(() => startPending(full, "alice", TO_BOB), /storage is full/)
})

test("naira text becomes whole kobo", () => {
  const examples = { "1500.5": 150050, "1,500.50": 150050, "0.1": 10, "19.99": 1999, "2000": 200000, " 1,000,000 ": 100000000 }
  for (const [text, kobo] of Object.entries(examples)) assert.equal(nairaToKobo(text), kobo, text)
})

test("anything that is not a clear amount is rejected", () => {
  for (const text of ["", "abc", "1.234", "-5", "1,50", "1.", ".5", "1e3", "₦500", "99999999999999999"]) {
    assert.equal(nairaToKobo(text), null, text)
  }
})

test("kobo is shown as naira", () => {
  const examples = [[150050, "₦1,500.50"], [0, "₦0.00"], [5, "₦0.05"], [200000, "₦2,000.00"], [123456789, "₦1,234,567.89"]]
  for (const [kobo, text] of examples) assert.equal(formatKobo(kobo), text)
})
