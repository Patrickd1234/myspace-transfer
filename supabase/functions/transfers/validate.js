// Checks what the request says. It never touches the database.

const MIN_AMOUNT = 100 // ₦1.00 in kobo
const MAX_AMOUNT = 50_000_000 // ₦500,000.00 in kobo
const MAX_NARRATION = 100
const MAX_WALLET_NUMBER = 50
const ALLOWED_FIELDS = ["recipient_wallet_number", "amount", "currency", "narration"]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const isUuid = (value) => typeof value === "string" && UUID.test(value)

// Returns { problems, transfer }. "problems" is empty when the request is valid.
export function validateTransfer(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { problems: { body: "Send a JSON object." }, transfer: null }
  }

  const { recipient_wallet_number: recipient, amount, currency, narration = null } = body
  const isRecipientValid = typeof recipient === "string" && recipient.trim() !== "" && recipient.length <= MAX_WALLET_NUMBER
  const isAmountValid = Number.isInteger(amount) && amount >= MIN_AMOUNT && amount <= MAX_AMOUNT
  const isNarrationValid = narration === null || (typeof narration === "string" && [...narration].length <= MAX_NARRATION)

  const problems = {
    ...(!isRecipientValid && { recipient_wallet_number: "Enter the recipient's wallet number." }),
    ...(!isAmountValid && { amount: `Must be a whole number of kobo from ${MIN_AMOUNT} to ${MAX_AMOUNT}.` }),
    ...(currency !== "NGN" && { currency: "Must be NGN." }),
    ...(!isNarrationValid && { narration: `Must be text of at most ${MAX_NARRATION} characters.` }),
    // This is also what rejects a sender named in the request.
    ...Object.fromEntries(Object.keys(body)
      .filter((field) => !ALLOWED_FIELDS.includes(field))
      .map((field) => [field, "This field is not allowed."])),
  }
  if (Object.keys(problems).length > 0) return { problems, transfer: null }

  return { problems, transfer: { recipient: recipient.trim(), amount, currency, narration: narration?.trim() || null } }
}

// A short code worked out from the details. Same details, same fingerprint.
// The values always go in this order, so the order of the JSON fields does not matter.
export async function fingerprint({ recipient, amount, currency, narration }) {
  const text = JSON.stringify([recipient, amount, currency, narration])
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, "0")).join("")
}
