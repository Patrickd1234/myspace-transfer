// Development only: break a transfer on purpose, to prove that nothing goes wrong.
//
// Both settings below must be set on the server, AND the request must ask for it with
// the header X-Simulate-Failure: mid-transaction | delay-after-commit

export const FAIL_MID_TRANSACTION = "mid-transaction"
export const DELAY_AFTER_COMMIT = "delay-after-commit"

// Off unless this is a development server with the switch turned on.
export const isSimulationAllowed = (getSetting) =>
  getSetting("APP_ENV") === "development" && getSetting("ALLOW_FAILURE_SIMULATION") === "true"

export const requestedFailure = (request, isAllowed) =>
  isAllowed ? request.headers.get("X-Simulate-Failure") : null
