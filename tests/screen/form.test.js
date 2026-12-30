// The form's checks, compared with the backend's own checks.
import { test } from "node:test"
import assert from "node:assert/strict"
import { checkForm } from "../../frontend/src/lib/transferForm.js"
import { validateTransfer } from "../../supabase/functions/transfers/validate.js"

const FORM = { recipient: "1000000002", amount: "1,500.50", narration: "" }

test("a good form becomes exactly what the backend accepts", () => {
  const { problems, details } = checkForm({ ...FORM, recipient: " 1000000002 ", narration: " Lunch " })
  assert.deepEqual(problems, {})
  assert.deepEqual(details, { recipient_wallet_number: "1000000002", amount: 150050, currency: "NGN", narration: "Lunch" })
  assert.deepEqual(validateTransfer(details).problems, {})
})

test("each mistake is shown next to its own field", () => {
  const { problems, details } = checkForm({ recipient: "123", amount: "abc", narration: "x".repeat(101) })
  assert.deepEqual(Object.keys(problems).sort(), ["amount", "narration", "recipient"])
  assert.equal(details, null)
})

test("the form and the backend agree on the smallest and largest amounts", () => {
  for (const [amount, kobo, isAllowed] of [["0.99", 99, false], ["1", 100, true], ["500000", 50000000, true], ["500000.01", 50000001, false]]) {
    const body = { recipient_wallet_number: FORM.recipient, amount: kobo, currency: "NGN" }
    assert.equal(checkForm({ ...FORM, amount }).details !== null, isAllowed, amount)
    assert.equal(validateTransfer(body).transfer !== null, isAllowed, amount)
  }
})
