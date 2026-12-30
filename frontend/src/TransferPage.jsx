// Form -> confirmation -> result. transferFlow.js decides what happens; this only shows it.
import { useEffect, useRef, useState } from "react"
import { Confirmation } from "./Confirmation.jsx"
import { Result } from "./Result.jsx"
import { TransferForm } from "./TransferForm.jsx"
import { loadPending } from "./lib/pendingTransfer.js"
import { PENDING_CONFIRMATION, PROCESSING } from "./lib/screenState.js"
import { createTransferFlow } from "./lib/transferFlow.js"

const EMPTY_FORM = { recipient: "", amount: "", narration: "" }

export function TransferPage({ userId, api, storage = window.sessionStorage, wait }) {
  // After a refresh, this finds a transfer that was not finished.
  const [unfinished] = useState(() => loadPending(storage, userId))
  const [form, setForm] = useState(EMPTY_FORM)
  const [details, setDetails] = useState(unfinished?.details ?? null)
  const [answer, setAnswer] = useState(unfinished ? { state: PENDING_CONFIRMATION } : null)
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState("")
  const flow = useRef(null)

  useEffect(() => {
    flow.current = createTransferFlow({ storage, userId, send: api.send, ask: api.ask, show: setAnswer, showBusy: setIsBusy, wait })
    flow.current.resume()
    return () => flow.current.stop()
  }, [storage, userId, api, wait])

  function confirm() {
    setProblem("")
    flow.current.confirm(details).catch(() => setProblem("This browser could not save the transfer, so nothing was sent."))
  }

  function backToForm(nextForm) {
    setForm(nextForm)
    setDetails(null)
    setAnswer(null)
    setProblem("")
  }

  if (details && (!answer || answer.state === PROCESSING)) {
    return (
      <Confirmation details={details} isBusy={answer?.state === PROCESSING} problem={problem}
        onConfirm={confirm} onCancel={() => backToForm(form)} />
    )
  }
  if (answer) {
    return (
      <Result answer={answer} details={details} isBusy={isBusy}
        onCheck={() => flow.current.resume()} onRetry={() => flow.current.retry()}
        onEdit={() => backToForm(form)} onNew={() => backToForm(EMPTY_FORM)} />
    )
  }
  return <TransferForm form={form} onChange={setForm} onContinue={setDetails} />
}
