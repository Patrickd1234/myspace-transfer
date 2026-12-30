import { TransferDetails } from "./TransferDetails.jsx"

// Nothing has been sent when this appears. Only Confirm sends.
export function Confirmation({ details, isBusy, problem, onConfirm, onCancel }) {
  return (
    <section>
      <h1>{isBusy ? "Processing" : "Check the details"}</h1>
      <TransferDetails details={details} />
      <p role="status">{isBusy && "Sending your transfer. Please wait."}</p>
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button type="button" disabled={isBusy} aria-busy={isBusy} onClick={onConfirm}>{isBusy ? "Sending…" : "Confirm"}</button>
      <button type="button" className="quiet" disabled={isBusy} onClick={onCancel}>Cancel</button>
    </section>
  )
}
