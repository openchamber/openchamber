let nativeActive: boolean | null = null
const listeners = new Set<() => void>()

export const isNativeAppActive = (): boolean | null => nativeActive

export const setNativeAppActive = (active: boolean | null): void => {
  if (active === nativeActive) return
  nativeActive = active
  for (const listener of [...listeners]) listener()
}

export const isAppInBackground = (): boolean => (
  nativeActive === null ? globalThis.document?.visibilityState === "hidden" : !nativeActive
)

export const subscribeAppActivity = (listener: () => void): (() => void) => {
  listeners.add(listener)
  globalThis.document?.addEventListener("visibilitychange", listener)
  return () => {
    listeners.delete(listener)
    globalThis.document?.removeEventListener("visibilitychange", listener)
  }
}
