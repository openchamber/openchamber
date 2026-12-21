type ServerConnectListener = () => void
type ServerRestartListener = (runtimeKey: string) => void

const listeners = new Set<ServerConnectListener>()
const restartListeners = new Set<ServerRestartListener>()

export function notifyServerConnect(): void {
  for (const listener of listeners) listener()
}

export function subscribeServerConnect(listener: ServerConnectListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function notifyServerRestart(runtimeKey: string): void {
  for (const listener of restartListeners) listener(runtimeKey)
}

export function subscribeServerRestart(listener: ServerRestartListener): () => void {
  restartListeners.add(listener)
  return () => {
    restartListeners.delete(listener)
  }
}
