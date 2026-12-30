// The real backend code connected to the test database.
// Only Supabase's sign-in service is replaced: each test token stands for one user.
import { createHandler } from "../../supabase/functions/transfers/handler.js"

export const KEY = "11111111-1111-4111-8111-111111111111"
export const VALID = { recipient_wallet_number: "1000000002", amount: 500000, currency: "NGN", narration: "Lunch" }

const USERS = {
  "alice-token": "a0000000-0000-4000-8000-000000000001",
  "bob-token": "b0000000-0000-4000-8000-000000000002",
  "mallory-token": "c0000000-0000-4000-8000-000000000003",
}

export function createTestBackend(db, overrides = {}) {
  // Calls the database as service_role, exactly like the real backend.
  const callDatabase = async (sql, values) => {
    await db.exec("set role service_role")
    try {
      return (await db.query(sql, values)).rows[0].result
    } finally {
      await db.exec("reset role")
    }
  }
  return createHandler({
    getUserId: async (token) => USERS[token] ?? null,
    performTransfer: (d) => callDatabase("select perform_transfer($1, $2, $3, $4, $5, $6, $7) as result",
      [d.userId, d.key, d.requestHash, d.recipient, d.amount, d.narration, d.failAfterDebit]),
    getStatus: (s) => callDatabase("select get_transfer_status($1, $2, $3, $4) as result",
      [s.userId, s.transactionId, s.reference, s.key]),
    delay: async () => {},
    ...overrides,
  })
}

async function read(response) {
  return { status: response.status, replayed: response.headers.get("Idempotent-Replayed"), body: await response.json() }
}

export async function send(handle, { body = VALID, token = "alice-token", key = KEY, simulate = null } = {}) {
  return read(await handle(new Request("http://localhost/transfers", {
    method: "POST",
    headers: {
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(key && { "Idempotency-Key": key }),
      ...(simulate && { "X-Simulate-Failure": simulate }),
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  })))
}

export async function lookUp(handle, search, token = "alice-token") {
  return read(await handle(new Request(`http://localhost/transfers/status?${new URLSearchParams(search)}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })))
}
