import { TransferDetails } from "./TransferDetails.jsx"
import { FAILED, SUCCESSFUL } from "./lib/screenState.js"

export function Result({ answer, details, isBusy, onCheck, onRetry, onEdit, onNew }) {
  if (answer.state === SUCCESSFUL) {
    return (
      <section className="successful">
        <div role="status"><h1>Successful</h1></div>
        <TransferDetails details={details} />
        <p>Reference: {answer.transfer.reference}</p>
        <button type="button" onClick={onNew}>New transfer</button>
      </section>
    )
  }
  if (answer.state === FAILED) {
    return (
      <section className="failed">
        <div role="status"><h1>Failed</h1></div>
        <p>{answer.reason} No money left your wallet.</p>
        <TransferDetails details={details} />
        <button type="button" onClick={onEdit}>Edit and try again</button>
      </section>
    )
  }
  return (
    <section className="pending">
      <div role="status"><h1>Pending confirmation</h1></div>
      <p>
        {answer.canRetrySameKey
          ? "This transfer has not been recorded. You can safely try it again."
          : "We do not know the result yet. Please do not start this transfer again."}
      </p>
      <TransferDetails details={details} />
      <button type="button" disabled={isBusy} onClick={onCheck}>{isBusy ? "Checking…" : "Check again"}</button>
      {answer.canRetrySameKey && <button type="button" disabled={isBusy} onClick={onRetry}>Try again</button>}
    </section>
  )
}
