// Checks the form before the confirmation page. This only helps the user fix mistakes
// early. The backend checks everything again, because a browser can be bypassed.
import { formatKobo, nairaToKobo } from "./money.js"

const MIN_AMOUNT = 100 // ₦1.00 in kobo
const MAX_AMOUNT = 50_000_000 // ₦500,000.00 in kobo
const MAX_NARRATION = 100
const WALLET_NUMBER = /^\d{10}$/

// Returns { problems, details }. "details" is what the backend expects, or null.
export function checkForm({ recipient, amount, narration }) {
  const walletNumber = recipient.trim()
  const kobo = nairaToKobo(amount)
  const note = narration.trim()

  const problems = {
    ...(!WALLET_NUMBER.test(walletNumber) && { recipient: "Enter a 10-digit wallet number." }),
    ...(kobo === null && { amount: "Enter an amount such as 1,500.50." }),
    ...(kobo !== null && (kobo < MIN_AMOUNT || kobo > MAX_AMOUNT) && {
      amount: `Enter an amount from ${formatKobo(MIN_AMOUNT)} to ${formatKobo(MAX_AMOUNT)}.`,
    }),
    ...([...note].length > MAX_NARRATION && { narration: `Use at most ${MAX_NARRATION} characters.` }),
  }
  if (Object.keys(problems).length > 0) return { problems, details: null }

  return {
    problems,
    details: { recipient_wallet_number: walletNumber, amount: kobo, currency: "NGN", narration: note || null },
  }
}
