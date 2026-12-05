import { nodeIdOfLocation, spaceIdOfLocation } from "@/lib/locations/location"
import { useNodesStore } from "@/lib/locations/nodes-store"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { isSpaceStopped, refreshSpacesJourney, useSpacesStore } from "@/lib/spaces/spaces-store"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { useMessageQueueStore } from "@/stores/messageQueueStore"
import type { UpstreamStream } from "./upstream-stream"

const refreshDirectoriesOf = (belongs: (directory: string) => boolean, extra: string | null | undefined): void => {
  const directories = Array.from(useGlobalSessionsStore.getState().sessionsByDirectory.keys()).filter(belongs)
  if (extra) directories.push(extra)
  if (directories.length === 0) return
  void useGlobalSessionsStore.getState().refreshSessionsForDirectories(directories).catch(() => undefined)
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
  refreshDirectoriesOf((directory) => spaceIdOfLocation(directory) === spaceId, useSpacesStore.getState().spaces.get(spaceId)?.directory)
}

const followNodeStream = ({ nodeId, status }: Extract<UpstreamStream, { kind: "node" }>): void => {
  useNodesStore.getState().noteStream(nodeId, status)
  void useGlobalSessionsStore.getState().refreshSessionHead().catch(() => undefined)
  if (status !== "connected") return
  refreshDirectoriesOf((directory) => nodeIdOfLocation(directory) === nodeId, null)
  void useMessageQueueStore.getState().refreshUpstreamQueue(`node:${nodeId}`)
}

export const followUpstreamStream = (stream: UpstreamStream, runtimeKey: string): void => {
  if (runtimeKey !== getRuntimeKey()) return
  if (stream.kind === "space") followSpaceStream(stream)
  else followNodeStream(stream)
}
