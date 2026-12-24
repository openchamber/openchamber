import { computed } from "nsh";

import { useFolderGone } from "@/lib/locations/folderPresence";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useNodeMark } from "@/lib/locations/nodes-store";

import { useHook } from "../state/hooks/use-hook";
import { FolderGonePane } from "./folder-gone-pane";
import { PullRequestView } from "./pull-request-view";

export type PullRequestPanelContentProps = {
  directory: string;
  folderGone?: boolean;
};

export function PullRequestPanelContent(props: PullRequestPanelContentProps) {
  const folder = useHook(() => {
    const gone = useFolderGone(props.directory || null);
    const nodeId = nodeIdOfLocation(props.directory);
    return { gone, nodeId, machineName: useNodeMark(nodeId)?.name ?? null };
  });
  const folderGone = computed(() => Boolean((props.folderGone ?? folder().gone) && props.directory));
  return () => (folderGone()
    ? <FolderGonePane directory={props.directory} nodeId={folder().nodeId} machineName={folder().machineName} />
    : <PullRequestView />);
}
