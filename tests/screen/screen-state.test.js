// The screen may only say Successful or Failed when the backend has said so.
import { test } from "node:test"
import assert from "node:assert/strict"
import { isFinal, readAnswer } from "../../frontend/src/lib/screenState.js"

const withStatus = (status, failure_reason = null) => ({ data: { status, failure_reason, reference: "OS-1" }, error: null })
const withError = (code) => ({ data: null, error: { code, message: "", details: {} } })

test("Successful appears only when the backend says SUCCESSFUL", () => {
  const { state, transfer } = readAnswer(withStatus("SUCCESSFUL"))
  assert.equal(state, "SUCCESSFUL")
  assert.equal(transfer.reference, "OS-1")
})

test("no clear answer means Pending confirmation, never Successful or Failed", () => {
  const unclear = [null, undefined, {}, { data: null, error: null }, { data: {}, error: null }, withStatus("SOMETHING_NEW"),
    withError("INTERNAL_ERROR"), withError("UNAUTHENTICATED"), withError("IDEMPOTENCY_KEY_MISMATCH"), withError("toString")]
  for (const body of unclear) {
    const answer = readAnswer(body)
    assert.deepEqual(answer, { state: "PENDING_CONFIRMATION", canRetrySameKey: false }, JSON.stringify(body))
    assert.equal(isFinal(answer), false)
  }
})

test("a rejection shows Failed with the same reason, whether sending or asking", () => {
  for (const code of ["INSUFFICIENT_FUNDS", "INVALID_RECIPIENT"]) {
    const sending = readAnswer(withError(code))
    assert.equal(sending.state, "FAILED")
    assert.ok(sending.reason)
    assert.deepEqual(readAnswer(withStatus("FAILED", code)), sending)
  }
  assert.equal(readAnswer(withError("VALIDATION_ERROR")).state, "FAILED")
})

test("an unknown key stays pending, and allows a retry with the same key", () => {
  assert.deepEqual(readAnswer(withError("NOT_FOUND")), { state: "PENDING_CONFIRMATION", canRetrySameKey: true })
})

test("the key is finished with only after Successful or Failed", () => {
  assert.equal(isFinal(readAnswer(withStatus("SUCCESSFUL"))), true)
  assert.equal(isFinal(readAnswer(withError("INSUFFICIENT_FUNDS"))), true)
  assert.equal(isFinal(readAnswer(withStatus("PROCESSING"))), false)
})
