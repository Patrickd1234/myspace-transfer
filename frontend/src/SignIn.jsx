import { useState } from "react"
import { PasswordField } from "./PasswordField.jsx"

export function SignIn({ signIn }) {
  const [problem, setProblem] = useState("")
  const [isBusy, setIsBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setIsBusy(true)
    setProblem("")
    const { error } = await signIn({ email: form.get("email"), password: form.get("password") })
    if (error) setProblem("We could not sign you in. Check your email, password and connection.")
    setIsBusy(false)
  }

  return (
    <form onSubmit={submit}>
      <h1>Sign in</h1>
      <label>Email<input name="email" type="email" autoComplete="username" required /></label>
      <PasswordField />
      {problem && <p className="problem" role="alert">{problem}</p>}
      <button disabled={isBusy}>{isBusy ? "Signing in…" : "Sign in"}</button>
    </form>
  )
}
