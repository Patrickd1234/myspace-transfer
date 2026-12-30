// Pressing Confirm, losing the reply and refreshing the page.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createTransferFlow } from "../../frontend/src/lib/transferFlow.js"
import { loadPending } from "../../frontend/src/lib/pendingTransfer.js"
import { createStorage } from "../support/storage.js"

const TO_BOB = { recipient_wallet_number: "1000000002", amount: 200000, currency: "NGN", narration: null }
const SUCCESS = { data: { status: "SUCCESSFUL", reference: "OS-1" }, error: null }
const NO_MONEY = { data: null, error: { code: "INSUFFICIENT_FUNDS" } }
const NOT_FOUND = { data: null, error: { code: "NOT_FOUND" } }
const NO_REPLY = null

// Gives each prepared reply in turn, then repeats the last one.
function createPage({ storage = createStorage(), replies = [SUCCESS], answers = [SUCCESS] } = {}) {
  const sent = []
  const asked = []
  const shown = []
  const next = (list, count) => list[Math.min(count, list.length) - 1]
  const flow = createTransferFlow({
    storage, userId: "alice", wait: async () => {},
    send: async (key) => { sent.push({ key, savedKey: loadPending(storage, "alice")?.key }); return next(replies, sent.length) },
    ask: async (key) => { asked.push(key); return next(answers, asked.length) },
    show: ({ state }) => shown.push(state),
  })
  return { flow, storage, sent, asked, shown }
}

test("pressing Confirm three times quickly sends one transfer", async () => {
  const { flow, sent, shown } = createPage()
  await Promise.all([flow.confirm(TO_BOB), flow.confirm(TO_BOB), flow.confirm(TO_BOB)])
  assert.equal(sent.length, 1)
  assert.deepEqual(shown, ["PROCESSING", "SUCCESSFUL"])
})

test("the key is saved before sending, and cleared after the final answer", async () => {
  const { flow, storage, sent } = createPage()
  await flow.confirm(TO_BOB)
  assert.ok(sent[0].savedKey)
  assert.equal(sent[0].savedKey, sent[0].key)
  assert.equal(loadPending(storage, "alice"), null)
})

test("a rejected transfer shows Failed, and the next one gets a new key", async () => {
  const { flow, sent, shown } = createPage({ replies: [NO_MONEY, SUCCESS] })
  await flow.confirm(TO_BOB)
  assert.deepEqual(shown, ["PROCESSING", "FAILED"])
  await flow.confirm(TO_BOB)
  assert.notEqual(sent[1].key, sent[0].key)
})

test("a lost reply shows Pending confirmation, then asks with the same key and never sends again", async () => {
  const { flow, sent, asked, shown } = createPage({ replies: [NO_REPLY], answers: [NO_REPLY, SUCCESS] })
  await flow.confirm(TO_BOB)
  assert.deepEqual(shown, ["PROCESSING", "PENDING_CONFIRMATION", "PENDING_CONFIRMATION", "SUCCESSFUL"])
  assert.equal(sent.length, 1)
  assert.deepEqual(asked, [sent[0].key, sent[0].key])
})

test("after a refresh, the page asks with the saved key and sends nothing", async () => {
  const before = createPage()
  before.flow.stop()
  await before.flow.confirm(TO_BOB)

  const after = createPage({ storage: before.storage })
  await after.flow.resume()
  assert.equal(after.sent.length, 0)
  assert.deepEqual(after.asked, [before.sent[0].key])
  assert.deepEqual(after.shown, ["PENDING_CONFIRMATION", "SUCCESSFUL"])
})

test("if the backend has no record, it waits for the user, then retries with the same key", async () => {
  const { flow, sent, shown } = createPage({ replies: [NO_REPLY, SUCCESS], answers: [NOT_FOUND] })
  await flow.confirm(TO_BOB)
  assert.equal(sent.length, 1)
  assert.equal(shown.at(-1), "PENDING_CONFIRMATION")
  await flow.retry()
  assert.equal(sent[1].key, sent[0].key)
  assert.equal(shown.at(-1), "SUCCESSFUL")
})

test("if no answer ever comes, it stops asking, stays pending and keeps the key", async () => {
  const { flow, storage, sent, asked, shown } = createPage({ replies: [NO_REPLY], answers: [NO_REPLY] })
  await flow.confirm(TO_BOB)
  assert.equal(asked.length, 10)
  assert.equal(shown.at(-1), "PENDING_CONFIRMATION")
  assert.equal(loadPending(storage, "alice").key, sent[0].key)
})

test("with nothing saved, opening the page does nothing", async () => {
  const { flow, asked, shown } = createPage()
  await flow.resume()
  assert.deepEqual([asked, shown], [[], []])
})
