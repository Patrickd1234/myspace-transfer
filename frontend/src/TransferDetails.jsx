import { formatKobo } from "./lib/money.js"

export function TransferDetails({ details }) {
  return (
    <dl>
      <dt>Recipient</dt><dd>{details.recipient_wallet_number}</dd>
      <dt>Amount</dt><dd>{formatKobo(details.amount)}</dd>
      {/* There are no fees, so the total is the same as the amount. */}
      <dt>Total debit</dt><dd>{formatKobo(details.amount)}</dd>
      {details.narration && <><dt>Narration</dt><dd>{details.narration}</dd></>}
    </dl>
  )
}
