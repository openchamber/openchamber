import { nodeIdOfLocation, spaceIdOfLocation } from "@/lib/locations/location"
import { useNodesStore } from "@/lib/locations/nodes-store"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { isSpaceStopped, refreshSpacesJourney, useSpacesStore } from "@/lib/spaces/spaces-store"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useMessageQueueStore } from "@/stores/messageQueueStore"
import { reseedGlobalSessionStatusFromHost } from "./host-session-status-seed"
import type { UpstreamStream } from "./upstream-stream"

const refreshDirectoriesOf = (belongs: (directory: string) => boolean, extra: string | null | undefined) => {
  const directories = Array.from(useGlobalSessionsStore.getState().sessionsByDirectory.keys()).filter(belongs)
  if (extra) directories.push(extra)
  if (directories.length === 0) return
  return useGlobalSessionsStore.getState().refreshSessionsForDirectories(directories)
}

const followSpaceStream = ({ spaceId, status }: Extract<UpstreamStream, { kind: "space" }>): void => {
  useSpacesStore.getState().noteStream(spaceId, status)
  if (status === "connected" && isSpaceStopped(spaceId)) {
    void refreshSpacesJourney().catch(() => undefined)
  }
  if (status !== "connected") {
    if (useSpacesStore.getState().journey?.get(spaceId)?.state === "running") {
      void refreshSpacesJourney().catch(() => undefined)
    }
    return
  }
  void refreshDirectoriesOf((directory) => spaceIdOfLocation(directory) === spaceId, useSpacesStore.getState().spaces.get(spaceId)?.directory)?.catch(() => undefined)
}

const followNodeStream = ({ nodeId, status }: Extract<UpstreamStream, { kind: "node" }>, runtimeKey: string): void => {
  useNodesStore.getState().noteStream(nodeId, status)
  const head = useGlobalSessionsStore.getState().refreshSessionHead().catch(() => undefined)
  if (status !== "connected") return
  const directories = refreshDirectoriesOf((directory) => nodeIdOfLocation(directory) === nodeId, null)
  void Promise.all([head, directories]).then(() => {
    if (runtimeKey === getRuntimeKey()) return reseedGlobalSessionStatusFromHost()
  }).catch(() => undefined)
  void useMessageQueueStore.getState().refreshUpstreamQueue(`node:${nodeId}`)
}

export const followUpstreamStream = (stream: UpstreamStream, runtimeKey: string): void => {
  if (runtimeKey !== getRuntimeKey()) return
  if (stream.kind === "space") followSpaceStream(stream)
  else followNodeStream(stream, runtimeKey)
}
