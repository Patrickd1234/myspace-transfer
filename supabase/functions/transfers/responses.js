// Every reply has the same shape: { data, error }.

export const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, idempotency-key, x-client-info, x-simulate-failure",
  "Access-Control-Expose-Headers": "Idempotent-Replayed",
}

export const reply = (status, body, headers = {}) =>
  Response.json(body, { status, headers: { ...CORS_HEADERS, ...headers } })

export const replyError = (status, code, message, details = {}) =>
  reply(status, { data: null, error: { code, message, details } })
