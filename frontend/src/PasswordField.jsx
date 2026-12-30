import { useState } from "react"

// The eye only changes how the password looks on the screen. What was typed stays the same.
export function PasswordField() {
  const [isShown, setIsShown] = useState(false)

  return (
    <div className="password">
      <label>Password<input name="password" type={isShown ? "text" : "password"} autoComplete="current-password" required /></label>
      <button type="button" aria-label={isShown ? "Hide password" : "Show password"} onClick={() => setIsShown(!isShown)}>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
          {isShown && <path d="M4 4l16 16" />}
        </svg>
      </button>
    </div>
  )
}
