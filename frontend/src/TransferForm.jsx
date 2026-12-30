import { useState } from "react"
import { checkForm } from "./lib/transferForm.js"

const FIELDS = [
  { name: "recipient", label: "Recipient wallet number", inputMode: "numeric" },
  { name: "amount", label: "Amount (₦)", inputMode: "decimal" },
  { name: "narration", label: "Narration (optional)" },
]

export function TransferForm({ form, onChange, onContinue }) {
  const [problems, setProblems] = useState({})

  function submit(event) {
    event.preventDefault()
    const checked = checkForm(form)
    setProblems(checked.problems)
    if (checked.details) onContinue(checked.details)
  }

  return (
    <form onSubmit={submit} noValidate>
      <h1>Send money</h1>
      {FIELDS.map(({ name, label, inputMode }) => (
        <div key={name}>
          <label>
            {label}
            <input name={name} inputMode={inputMode} autoComplete="off" value={form[name]}
              aria-invalid={Boolean(problems[name])} aria-describedby={`${name}-problem`}
              onChange={(event) => onChange({ ...form, [name]: event.target.value })} />
          </label>
          <p className="problem" id={`${name}-problem`}>{problems[name]}</p>
        </div>
      ))}
      <button>Continue</button>
    </form>
  )
}
