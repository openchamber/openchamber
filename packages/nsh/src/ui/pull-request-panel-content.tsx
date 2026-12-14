import { computed } from "nsh";

import { FolderGonePane } from "./folder-gone-pane";
import { PullRequestView } from "./pull-request-view";

export type PullRequestPanelContentProps = {
  directory: string;
  folderGone?: boolean;
};

export function PullRequestPanelContent(props: PullRequestPanelContentProps) {
  const folderGone = computed(() => Boolean(props.folderGone && props.directory));
  return () => (folderGone()
    ? <FolderGonePane directory={props.directory} />
    : <PullRequestView />);
}
