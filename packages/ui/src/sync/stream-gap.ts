
import { serverCapabilities } from "@/lib/opencode/server-capabilities"
import { getRuntimeKey } from "@/lib/runtime-switch"

type StreamGapListener = (runtimeKey: string) => void

const listeners = new Set<StreamGapListener>()
let revision = 0

export const streamGapRevision = (): number => revision

export function notifyStreamDisconnect(runtimeKey: string): void {
  if (runtimeKey === getRuntimeKey()) serverCapabilities.invalidate()
}

export function notifyStreamGap(runtimeKey: string): void {
  revision += 1
  if (runtimeKey === getRuntimeKey()) serverCapabilities.invalidate()
  for (const listener of listeners) listener(runtimeKey)
}

export function subscribeStreamGap(listener: StreamGapListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

type UpstreamGapListener = (owner: string) => void

const upstreamListeners = new Set<UpstreamGapListener>()

export function notifyUpstreamGap(owner: string): void {
  for (const listener of upstreamListeners) listener(owner)
}

export function subscribeUpstreamGap(listener: UpstreamGapListener): () => void {
  upstreamListeners.add(listener)
  return () => {
    upstreamListeners.delete(listener)
  }
}
