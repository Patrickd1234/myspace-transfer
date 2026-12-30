import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, test, vi } from "vitest"
import { SignIn } from "../../frontend/src/SignIn.jsx"

afterEach(cleanup)

test("the eye shows and hides the password, and the typed password is still sent", async () => {
  const user = userEvent.setup()
  const signIn = vi.fn(async () => ({ error: null }))
  render(<SignIn signIn={signIn} />)
  const password = screen.getByLabelText("Password")
  await user.type(screen.getByLabelText("Email"), "someone@example.test")
  await user.type(password, "typed-text")
  expect(password.type).toBe("password")

  await user.click(screen.getByRole("button", { name: "Show password" }))
  expect(password.type).toBe("text")
  expect(password.value).toBe("typed-text")
  expect(signIn).not.toHaveBeenCalled()

  await user.click(screen.getByRole("button", { name: "Hide password" }))
  expect(password.type).toBe("password")

  await user.click(screen.getByRole("button", { name: "Sign in" }))
  expect(signIn).toHaveBeenCalledWith({ email: "someone@example.test", password: "typed-text" })
})
