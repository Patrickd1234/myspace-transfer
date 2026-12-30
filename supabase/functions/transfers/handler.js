// The "teller": checks each request before the database moves any money.
//
// getUserId(token)          returns the signed-in user's id, or null
// performTransfer(details)  calls the database function perform_transfer
// getStatus(search)         calls the database function get_transfer_status
// delay()                   waits long enough for the screen to give up (simulation only)
import { CORS_HEADERS, reply, replyError } from "./responses.js"
import { DELAY_AFTER_COMMIT, FAIL_MID_TRANSACTION, requestedFailure } from "./simulate.js"
import { fingerprint, isUuid, validateTransfer } from "./validate.js"

export function createHandler(services) {
  return async function handle(request) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_HEADERS })

    try {
      // CHECK 1: the token. Who is this?
      const token = request.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1]
      const userId = token ? await services.getUserId(token) : null
      if (!userId) return replyError(401, "UNAUTHENTICATED", "Please sign in again.")

      const { pathname } = new URL(request.url)
      if (request.method === "POST" && pathname.endsWith("/transfers")) {
        return await createTransfer(request, userId, services)
      }
      if (request.method === "GET" && pathname.endsWith("/transfers/status")) {
        return await findStatus(request, userId, services)
      }
      return replyError(404, "NOT_FOUND", "There is nothing at this address.")
    } catch (error) {
      // The details go to the server log. The user only sees a safe message.
      console.error("Transfer request failed:", error)
      return replyError(500, "INTERNAL_ERROR", "Something went wrong. Please check the transfer's status before trying again.")
    }
  }
}

// POST /transfers
async function createTransfer(request, userId, { performTransfer, delay, isSimulationAllowed = false }) {
  // CHECK 2: the key.
  const key = request.headers.get("Idempotency-Key")
  if (!isUuid(key)) return replyError(400, "IDEMPOTENCY_KEY_REQUIRED", "Send an Idempotency-Key header containing a UUID.")

  // CHECK 3: the recipient, amount, currency and note.
  const body = await request.json().catch(() => null)
  const { problems, transfer } = validateTransfer(body)
  if (!transfer) return replyError(400, "VALIDATION_ERROR", "Please check the transfer details.", problems)

  // Everything looks right, so open the vault. The sender is always the signed-in user.
  const failure = requestedFailure(request, isSimulationAllowed)
  const result = await performTransfer({
    ...transfer, userId, key,
    requestHash: await fingerprint(transfer),
    failAfterDebit: failure === FAIL_MID_TRANSACTION,
  })

  // The money has already moved here. Waiting makes the screen miss this reply.
  if (failure === DELAY_AFTER_COMMIT) await delay()

  return reply(result.http_status, result.body, result.replayed ? { "Idempotent-Replayed": "true" } : {})
}

// GET /transfers/status?transaction_id=... | reference=... | idempotency_key=...
async function findStatus(request, userId, { getStatus }) {
  const { searchParams } = new URL(request.url)
  const transactionId = searchParams.get("transaction_id")
  const reference = searchParams.get("reference")
  const key = searchParams.get("idempotency_key")

  const isOneSearch = [transactionId, reference, key].filter(Boolean).length === 1
  const areIdsValid = [transactionId, key].filter(Boolean).every(isUuid)
  if (!isOneSearch || !areIdsValid) {
    return replyError(400, "VALIDATION_ERROR", "Search by one valid transaction_id, reference or idempotency_key.")
  }

  const transfer = await getStatus({ userId, transactionId, reference, key })
  // The same answer whether it does not exist or belongs to other people.
  if (!transfer) return replyError(404, "NOT_FOUND", "Transfer not found.")
  return reply(200, { data: transfer, error: null })
}
