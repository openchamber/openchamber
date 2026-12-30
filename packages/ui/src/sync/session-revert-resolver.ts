type RevertSession = { id: string; revert?: { messageID?: string } | null; time?: { archived?: number } }

let archivedRevertMessageID: ((sessionId: string) => string | undefined) | null = null
const revertListeners = new Map<string, Set<() => void>>()

export function setArchivedRevertMessageIDResolver(resolver: (sessionId: string) => string | undefined): void {
  archivedRevertMessageID = resolver
}

export function notifyArchivedRevertMessageIDChanged(sessionId: string): void {
  for (const notify of revertListeners.get(sessionId) ?? []) notify()
}

export function subscribeArchivedRevertMessageID(sessionId: string, notify: () => void): () => void {
  if (!sessionId) return () => undefined
  let listeners = revertListeners.get(sessionId)
  if (!listeners) {
    listeners = new Set()
    revertListeners.set(sessionId, listeners)
  }
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
    if (listeners.size === 0) revertListeners.delete(sessionId)
  }
}

export function resolveSessionRevertMessageID(
  sessions: readonly RevertSession[],
  sessionId: string,
): string | undefined {
  const live = sessions.find((session) => session.id === sessionId)
  if (live?.revert?.messageID) return live.revert.messageID
  if (live && !live.time?.archived) return undefined
  return archivedRevertMessageID?.(sessionId) ?? live?.revert?.messageID
}
