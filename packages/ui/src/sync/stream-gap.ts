
type StreamGapListener = (runtimeKey: string) => void

const listeners = new Set<StreamGapListener>()
let revision = 0

export const streamGapRevision = (): number => revision

export function notifyStreamGap(runtimeKey: string): void {
  revision += 1
  for (const listener of listeners) listener(runtimeKey)
}

export function subscribeStreamGap(listener: StreamGapListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
