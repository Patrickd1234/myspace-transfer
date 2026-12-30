// Naira is what people type and read. Kobo (whole numbers) is what we send and store.
// The amount is handled as text, never as a decimal number, because decimals can
// go wrong: in JavaScript, 19.99 * 100 is 1998.9999999999998.

// Digits, with or without correct commas, then at most two decimal places.
const NAIRA = /^(\d+|\d{1,3}(?:,\d{3})+)(?:\.(\d{1,2}))?$/

// "1,500.50" becomes 150050. Returns null when the text is not a valid amount.
export function nairaToKobo(text) {
  const match = NAIRA.exec(text.trim())
  if (!match) return null

  const [, naira, decimals = ""] = match
  const kobo = Number(naira.replaceAll(",", "") + decimals.padEnd(2, "0"))
  return Number.isSafeInteger(kobo) ? kobo : null
}

// 150050 becomes "₦1,500.50".
export function formatKobo(kobo) {
  const digits = String(kobo).padStart(3, "0")
  const naira = digits.slice(0, -2).replace(/\B(?=(\d{3})+$)/g, ",")
  return `₦${naira}.${digits.slice(-2)}`
}
