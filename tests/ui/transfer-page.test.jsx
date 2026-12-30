// What the user sees, from the form to the final result. The backend is replaced by prepared replies.
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { TransferPage } from "../../frontend/src/TransferPage.jsx"
import { loadPending } from "../../frontend/src/lib/pendingTransfer.js"
import { createTransferApi } from "../../frontend/src/lib/transferApi.js"

const SUCCESS = { data: { status: "SUCCESSFUL", reference: "OS-1" }, error: null }
const PENDING = { data: { status: "PENDING" }, error: null }
const NO_MONEY = { data: null, error: { code: "INSUFFICIENT_FUNDS" } }
const NOT_FOUND = { data: null, error: { code: "NOT_FOUND" } }

// A reply that we release by hand, so the test can look at the screen while it waits.
function createReply() {
  let release
  const promise = new Promise((resolve) => { release = resolve })
  return { promise, release }
}

const heading = (name) => screen.findByRole("heading", { name })
const button = (name) => screen.getByRole("button", { name })
const keysSent = (api) => api.send.mock.calls.map(([key]) => key)

function openPage(api, wait = async () => {}) {
  return render(<TransferPage userId="alice" api={api} wait={wait} />)
}

async function fillIn(user, amount = "5000") {
  await user.clear(screen.getByLabelText("Recipient wallet number"))
  await user.type(screen.getByLabelText("Recipient wallet number"), "1000000002")
  await user.clear(screen.getByLabelText("Amount (₦)"))
  await user.type(screen.getByLabelText("Amount (₦)"), amount)
  await user.click(button("Continue"))
}

beforeEach(() => window.sessionStorage.clear())
afterEach(cleanup)

test("FE-01: the confirmation shows the details, and only Confirm sends", async () => {
  const user = userEvent.setup()
  const api = { send: vi.fn(async () => SUCCESS), ask: vi.fn() }
  openPage(api)

  await fillIn(user)
  expect(screen.getByText("1000000002")).toBeTruthy()
  expect(screen.getAllByText("₦5,000.00")).toHaveLength(2) // the amount and the total debit
  await user.click(button("Cancel"))
  expect(api.send).not.toHaveBeenCalled()

  await fillIn(user)
  expect(api.send).not.toHaveBeenCalled()
  await user.click(button("Confirm"))
  await heading("Successful")
  expect(api.send).toHaveBeenCalledTimes(1)
  expect(api.send.mock.calls[0][1]).toEqual({ recipient_wallet_number: "1000000002", amount: 500000, currency: "NGN", narration: null })
})

test("the form explains mistakes and does not continue", async () => {
  const user = userEvent.setup()
  openPage({ send: vi.fn(), ask: vi.fn() })
  await fillIn(user, "1.234")
  expect(screen.getByText("Enter an amount such as 1,500.50.")).toBeTruthy()
  expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull()
})

test("FE-03: repeated clicks and Enter send once, and the button is busy", async () => {
  const user = userEvent.setup()
  const reply = createReply()
  const api = { send: vi.fn(() => reply.promise), ask: vi.fn() }
  openPage(api)
  await fillIn(user)

  const confirm = button("Confirm")
  fireEvent.click(confirm)
  fireEvent.click(confirm)
  fireEvent.click(confirm)
  const busy = button("Sending…")
  expect(busy.disabled).toBe(true)
  busy.focus()
  await user.keyboard("{Enter}{Enter}{Enter}")
  expect(api.send).toHaveBeenCalledTimes(1)

  reply.release(SUCCESS)
  await heading("Successful")
  expect(api.send).toHaveBeenCalledTimes(1)
})

test("FE-04: Processing, then Pending confirmation, and Successful only when the backend says so", async () => {
  const user = userEvent.setup()
  const [sending, asking] = [createReply(), createReply()]
  const api = { send: vi.fn(() => sending.promise), ask: vi.fn(() => asking.promise) }
  openPage(api)
  await fillIn(user)
  await user.click(button("Confirm"))
  await heading("Processing")
  expect(screen.queryByText("Successful")).toBeNull()

  sending.release(PENDING)
  await heading("Pending confirmation")
  expect(screen.queryByText("Successful")).toBeNull()

  asking.release(SUCCESS)
  await heading("Successful")
})

test("FE-05: a timeout shows Pending confirmation, then the real result, using the same key", async () => {
  const user = userEvent.setup()
  const asking = createReply()
  const fetch = vi.fn((url, { method, signal }) => method === "POST"
    ? new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))) // never replies
    : asking.promise)
  openPage(createTransferApi({ baseUrl: "http://backend", publicKey: "public", getToken: async () => "token", timeoutMs: 30, fetch }))
  await fillIn(user)
  await user.click(button("Confirm"))

  await heading("Pending confirmation")
  asking.release(Response.json(SUCCESS))
  await heading("Successful")

  const posts = fetch.mock.calls.filter(([, { method }]) => method === "POST")
  const lookUps = fetch.mock.calls.filter(([, { method }]) => method !== "POST")
  expect(posts).toHaveLength(1)
  expect(lookUps[0][0]).toBe(`http://backend/transfers/status?idempotency_key=${posts[0][1].headers["Idempotency-Key"]}`)
})

test("FE-07: after a refresh, the page finds the transfer and shows the result without sending again", async () => {
  const user = userEvent.setup()
  const before = { send: vi.fn(() => new Promise(() => {})), ask: vi.fn() }
  const page = openPage(before)
  await fillIn(user)
  await user.click(button("Confirm"))
  page.unmount() // the refresh: everything on the page is forgotten

  const asking = createReply()
  const after = { send: vi.fn(), ask: vi.fn(() => asking.promise) }
  openPage(after)
  await heading("Pending confirmation")
  asking.release(SUCCESS)
  await heading("Successful")
  expect(after.ask).toHaveBeenCalledWith(keysSent(before)[0])
  expect(after.send).not.toHaveBeenCalled()
  expect(loadPending(window.sessionStorage, "alice")).toBeNull()
})

test("FE-08: Failed gives the reason, and a corrected transfer uses a new key", async () => {
  const user = userEvent.setup()
  const api = { send: vi.fn().mockResolvedValueOnce(NO_MONEY).mockResolvedValueOnce(SUCCESS), ask: vi.fn() }
  openPage(api)
  await fillIn(user, "60000")
  await user.click(button("Confirm"))
  await heading("Failed")
  expect(screen.getByText(/do not have enough money/)).toBeTruthy()

  await user.click(button("Edit and try again"))
  expect(screen.getByLabelText("Amount (₦)").value).toBe("60000")
  await fillIn(user, "5000")
  await user.click(button("Confirm"))
  await heading("Successful")
  const [first, second] = keysSent(api)
  expect(second).not.toBe(first)
})

test("a transfer the backend never recorded can be tried again with the same key", async () => {
  const user = userEvent.setup()
  const api = { send: vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce(SUCCESS), ask: vi.fn(async () => NOT_FOUND) }
  openPage(api)
  await fillIn(user)
  await user.click(button("Confirm"))
  await user.click(await screen.findByRole("button", { name: "Try again" }))
  await heading("Successful")
  const [first, second] = keysSent(api)
  expect(second).toBe(first)
})
