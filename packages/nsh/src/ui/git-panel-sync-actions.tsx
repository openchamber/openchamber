import type { ComponentProps } from "react";

import type { GitPanelSyncActions as ReactGitPanelSyncActions } from "@/components/views/git/GitPanelSyncActions";

import { SyncActions } from "./sync-actions";

export type GitPanelSyncActionsProps = ComponentProps<typeof ReactGitPanelSyncActions> & {
  inSpace?: boolean;
  testID?: string;
};

export function GitPanelSyncActions(props: GitPanelSyncActionsProps) {
  return () => (props.inSpace ? null : <SyncActions {...props} />);
}
