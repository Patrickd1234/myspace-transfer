// Starts the backend on Supabase and connects the handler to real sign-in and the real database.
import { createClient } from "npm:@supabase/supabase-js@2.110.1"
import { createHandler } from "./handler.js"
import { isSimulationAllowed } from "./simulate.js"

const SIMULATED_DELAY_MS = 20_000

// Supabase provides both values on the server. The service key never leaves it.
const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

async function getUserId(token: string) {
  const { data, error } = await supabase.auth.getUser(token)
  if (!error) return data.user.id
  // 4xx means the token is bad. Anything else means sign-in itself is not working.
  if (error.status && error.status >= 400 && error.status < 500) return null
  throw error
}

// One call to one database function, so one database transaction.
async function callDatabase(name: string, parameters: Record<string, unknown>) {
  const { data, error } = await supabase.rpc(name, parameters)
  if (error) throw error
  return data
}

const performTransfer = (details: {
  userId: string; key: string; requestHash: string; recipient: string
  amount: number; narration: string | null; failAfterDebit: boolean
}) => callDatabase("perform_transfer", {
  p_user_id: details.userId,
  p_key: details.key,
  p_request_hash: details.requestHash,
  p_recipient_number: details.recipient,
  p_amount: details.amount,
  p_narration: details.narration,
  p_fail_after_debit: details.failAfterDebit,
})

const getStatus = (search: {
  userId: string; transactionId: string | null; reference: string | null; key: string | null
}) => callDatabase("get_transfer_status", {
  p_user_id: search.userId,
  p_transaction_id: search.transactionId,
  p_reference: search.reference,
  p_key: search.key,
})

Deno.serve(createHandler({
  getUserId,
  performTransfer,
  getStatus,
  delay: () => new Promise((resolve) => setTimeout(resolve, SIMULATED_DELAY_MS)),
  isSimulationAllowed: isSimulationAllowed((name: string) => Deno.env.get(name)),
}))
