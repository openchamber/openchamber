export type RequestInput = string | URL | Request

export const requestUrlOf = (input: RequestInput): URL => (
  input instanceof URL ? input : new URL(input instanceof Request ? input.url : input)
)

export const requestMethodOf = (input: RequestInput, init?: RequestInit): string => (
  String(init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()
)
