// Remembers the transfer in progress, so a refresh cannot lose it.
//
// storage is the browser's sessionStorage. It survives a refresh.
// Each user has their own slot, so one user's transfer is never picked up by another.

const slot = (userId) => `pending-transfer:${userId}`

export function loadPending(storage, userId) {
  const saved = storage.getItem(slot(userId))
  return saved ? JSON.parse(saved) : null
}

// Call this when the user presses Confirm, BEFORE sending anything.
// A new transfer gets a new key. A transfer still in progress keeps the key it has.
export function startPending(storage, userId, details, createKey = () => crypto.randomUUID()) {
  const inProgress = loadPending(storage, userId)
  if (inProgress) return inProgress

  const pending = { key: createKey(), details }
  storage.setItem(slot(userId), JSON.stringify(pending))
  return pending
}

// Call this only when the backend has said SUCCESSFUL or FAILED.
export function finishPending(storage, userId) {
  storage.removeItem(slot(userId))
}
