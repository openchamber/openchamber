import type { Accessor } from "nsh";

import { formatDirectoryName } from "@/lib/directoryDisplay";
import { useWatchedFolderGone } from "@/lib/locations/folderPresence";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useNodeMark } from "@/lib/locations/nodes-store";
import { useDraftRemoteTarget } from "@/lib/locations/useDraftRemoteTarget";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";

import { useHook } from "../../state/hooks/use-hook";

function usePanelSpace(directory: string) {
  const draftSpace = useDraftRemoteTarget();
  const folderGone = useWatchedFolderGone(draftSpace ? null : directory || null);
  const nodeId = nodeIdOfLocation(directory);
  const machineName = useNodeMark(nodeId)?.name ?? null;
  return {
    draftSpace,
    preparing: draftSpace?.kind === "preparing",
    folderGone,
    contentDirectory: panelContentDirectory(draftSpace, directory) ?? "",
    gone: { directory, directoryName: formatDirectoryName(directory) || directory, nodeId, machineName },
  };
}

export function createPanelSpace(directory: Accessor<string>) {
  return useHook(() => usePanelSpace(directory()));
}
