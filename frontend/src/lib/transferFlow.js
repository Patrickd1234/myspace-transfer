// What happens after the user presses Confirm, and after a refresh.
//
// send(key, details)  sends the transfer. Gives the backend's reply, or null if none came.
// ask(key)            asks what happened to it. Gives the reply, or null if none came.
// show(answer)        updates the screen.
// showBusy(isBusy)    tells the screen when to disable its buttons.
import { finishPending, loadPending, startPending } from "./pendingTransfer.js"
import { PENDING_CONFIRMATION, PROCESSING, isFinal, readAnswer } from "./screenState.js"

const MAX_CHECKS = 10
const CHECK_EVERY_MS = 3000
const pause = () => new Promise((resolve) => setTimeout(resolve, CHECK_EVERY_MS))

export function createTransferFlow({ storage, userId, send, ask, show, showBusy = () => {}, wait = pause }) {
  let isBusy = false
  let isStopped = false

  // Only one thing at a time. Extra clicks while busy do nothing at all.
  async function whenFree(work) {
    if (isBusy) return
    isBusy = true
    if (!isStopped) showBusy(true)
    try {
      await work()
    } finally {
      isBusy = false
      if (!isStopped) showBusy(false)
    }
  }

  function showAnswer(answer) {
    if (isStopped) return
    if (isFinal(answer)) finishPending(storage, userId)
    show(answer)
  }

  async function sendPending({ key, details }) {
    show({ state: PROCESSING })
    const answer = readAnswer(await send(key, details))
    showAnswer(answer)
    if (!isFinal(answer)) await checkUntilKnown(key)
  }

  // Asks again and again, but never sends the transfer.
  async function checkUntilKnown(key) {
    for (let check = 0; check < MAX_CHECKS && !isStopped; check += 1) {
      const answer = readAnswer(await ask(key))
      showAnswer(answer)
      if (isFinal(answer) || answer.canRetrySameKey) return
      await wait()
    }
  }

  // After a refresh, or when the user presses "Check again".
  const resume = () => whenFree(async () => {
    const pending = loadPending(storage, userId)
    if (!pending) return
    show({ state: PENDING_CONFIRMATION, canRetrySameKey: false })
    await checkUntilKnown(pending.key)
  })

  return {
    resume,
    // The user pressed Confirm. The key is saved before anything is sent.
    confirm: (details) => {
      if (loadPending(storage, userId)) return resume()
      return whenFree(() => sendPending(startPending(storage, userId, details)))
    },
    // The user pressed "Try again" after the backend said it has no record of the key.
    retry: () => whenFree(async () => {
      const pending = loadPending(storage, userId)
      if (pending) await sendPending(pending)
    }),
    // The page is closing or the user signed out. The saved key stays for next time.
    stop: () => { isStopped = true },
  }
}
