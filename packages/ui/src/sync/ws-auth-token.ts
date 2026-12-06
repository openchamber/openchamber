import { refreshRuntimeUrlAuthToken } from "@/lib/runtime-auth"

type WsAuthFailureError = Error & {
  status?: number
  code?: string
  reason?: string
}

export async function acquireEventStreamWsAuthToken(options: {
  signal: AbortSignal
  shouldFallbackToSse: () => boolean
  onFallbackToSse: () => void
  extractStatus: (error: Error) => number | undefined
}): Promise<void> {
  try {
    await refreshRuntimeUrlAuthToken(undefined, { signal: options.signal })
  } catch (error) {
    if (options.signal.aborted) {
      throw new DOMException("Aborted", "AbortError")
    }
    const cause = error instanceof Error ? error : undefined
    const message = cause?.message || "Message stream WebSocket auth token unavailable"
    const wrapped: WsAuthFailureError = new Error(message, cause ? { cause } : undefined)
    const status = cause ? options.extractStatus(cause) : undefined
    if (status !== undefined) {
      wrapped.status = status
    }
    if (options.shouldFallbackToSse()) {
      options.onFallbackToSse()
      wrapped.code = "WS_FALLBACK"
    }
    wrapped.reason = "ws_auth_token_unavailable"
    throw wrapped
  }
  if (options.signal.aborted) {
    throw new DOMException("Aborted", "AbortError")
  }
}
