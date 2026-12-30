// Supabase is used for sign-in only. Transfers always go through our own backend.
import { createClient } from "@supabase/supabase-js"
import { createTransferApi } from "./transferApi.js"

const { VITE_SUPABASE_URL: url, VITE_SUPABASE_PUBLISHABLE_KEY: publicKey, DEV } = import.meta.env
if (!url || !publicKey) throw new Error("Copy .env.example to .env and fill in both VITE_ values.")

export const supabase = createClient(url, publicKey)

export const transferApi = createTransferApi({
  baseUrl: `${url}/functions/v1`,
  publicKey,
  getToken: async () => (await supabase.auth.getSession()).data.session?.access_token,
  // Development only: open the page with ?simulate=delay-after-commit or ?simulate=mid-transaction
  simulatedFailure: DEV ? new URLSearchParams(window.location.search).get("simulate") : null,
})
