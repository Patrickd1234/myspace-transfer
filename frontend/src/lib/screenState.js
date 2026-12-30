// Decides which of the four states the screen shows, using only the backend's answer.
//
// The rule: no clear answer means "Pending confirmation". The screen never guesses.

export const PROCESSING = "PROCESSING"
export const PENDING_CONFIRMATION = "PENDING_CONFIRMATION"
export const SUCCESSFUL = "SUCCESSFUL"
export const FAILED = "FAILED"

// With these answers, the backend is certain that no money moved.
const FAILURE_REASONS = {
  INSUFFICIENT_FUNDS: "You do not have enough money for this transfer.",
  INVALID_RECIPIENT: "This recipient wallet cannot receive the transfer.",
  VALIDATION_ERROR: "Some of the transfer details are not valid.",
}

const UNKNOWN = { state: PENDING_CONFIRMATION, canRetrySameKey: false }

const failed = (code) => ({ state: FAILED, reason: FAILURE_REASONS[code] ?? "The transfer did not go through." })

// body is the backend's { data, error }, from sending a transfer or from asking about it.
// Pass null when there was no reply, for example after a timeout.
export function readAnswer(body) {
  const { data, error } = body ?? {}

  if (data?.status === SUCCESSFUL) return { state: SUCCESSFUL, transfer: data }
  if (data?.status === FAILED) return failed(data.failure_reason)
  if (data?.status === PROCESSING) return { state: PROCESSING }

  if (Object.hasOwn(FAILURE_REASONS, error?.code ?? "")) return failed(error.code)
  // Nothing is saved under this key, so sending again with the SAME key is safe.
  if (error?.code === "NOT_FOUND") return { ...UNKNOWN, canRetrySameKey: true }

  return UNKNOWN
}

// Only these two are final. Until then, the key must be kept.
export const isFinal = ({ state }) => state === SUCCESSFUL || state === FAILED
