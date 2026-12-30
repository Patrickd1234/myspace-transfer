// Talks to the backend. Gives back its { data, error }, or null if no clear reply came.
// null does NOT mean the transfer failed. It means we do not know.

const TIMEOUT_MS = 10_000

export function createTransferApi({
  baseUrl, publicKey, getToken, simulatedFailure = null, timeoutMs = TIMEOUT_MS, fetch = globalThis.fetch.bind(globalThis),
}) {
  async function request(path, options = {}) {
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers: { ...options.headers, apikey: publicKey, Authorization: `Bearer ${await getToken()}` },
        signal: AbortSignal.timeout(timeoutMs),
      })
      return await response.json()
    } catch {
      return null // timed out, offline, or an unreadable reply
    }
  }

  return {
    send: (key, details) => request("/transfers", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": key,
        ...(simulatedFailure && { "X-Simulate-Failure": simulatedFailure }),
      },
      body: JSON.stringify(details),
    }),
    ask: (key) => request(`/transfers/status?idempotency_key=${key}`),
  }
}
