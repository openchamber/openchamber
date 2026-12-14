import type { GitPanelSyncActionsProps } from "./git-panel-sync-actions";

type SyncProps = Omit<GitPanelSyncActionsProps, `on${string}` | "testID" | "inSpace">;

export type GitPanelSyncActionsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: SyncProps;
  inSpace?: boolean;
  canRemoveRemote?: boolean;
};

export const gitPanelSyncActionsLocale = "fr";

export const origin = {
  name: "origin",
  fetchUrl: "git@example.test:team/project.git",
  pushUrl: "git@example.test:team/project.git",
};

export const upstream = {
  name: "upstream",
  fetchUrl: "https://git.example.test/organization/engineering/infrastructure/source-control/openchamber-example-project-with-a-long-repository-name.git",
  pushUrl: "https://git.example.test/organization/project.git",
};

const tracked: SyncProps = {
  disabled: false,
  syncAction: null,
  currentBranch: "main",
  hasTracking: true,
  remotes: [upstream, origin],
  trackingRemoteName: "origin",
  trackingBranch: "origin/main",
  aheadCount: 1,
  behindCount: 2,
};

const untracked: SyncProps = {
  disabled: false,
  syncAction: null,
  currentBranch: "feature",
  remotes: [origin],
};

export const gitPanelSyncActionsStates: readonly GitPanelSyncActionsState[] = [
  { id: "git-panel-sync-actions-base", width: 320, direction: "ltr", props: tracked, canRemoveRemote: true },
  { id: "git-panel-sync-actions-narrow", width: 148, direction: "ltr", props: tracked },
  { id: "git-panel-sync-actions-rtl", width: 320, direction: "rtl", props: tracked, canRemoveRemote: true },
  { id: "git-panel-sync-actions-space", width: 320, direction: "ltr", props: tracked, inSpace: true },
  { id: "git-panel-sync-actions-publish", width: 320, direction: "ltr", props: untracked, inSpace: false },
  { id: "git-panel-sync-actions-push-to", width: 320, direction: "ltr", props: { ...untracked, choosesPushDestination: true } },
  { id: "git-panel-sync-actions-detached", width: 320, direction: "ltr", props: { ...untracked, currentBranch: "HEAD", aheadCount: 1, behindCount: 2 } },
  { id: "git-panel-sync-actions-no-branch", width: 320, direction: "ltr", props: { ...untracked, currentBranch: undefined } },
  { id: "git-panel-sync-actions-clean", width: 320, direction: "ltr", props: { ...tracked, aheadCount: 0, behindCount: 0 } },
  { id: "git-panel-sync-actions-ahead", width: 320, direction: "ltr", props: { ...tracked, behindCount: 0, hasUncommittedChanges: true } },
  { id: "git-panel-sync-actions-behind", width: 320, direction: "ltr", props: { ...tracked, aheadCount: 0 } },
  { id: "git-panel-sync-actions-dirty", width: 320, direction: "ltr", props: { ...tracked, hasUncommittedChanges: true } },
  { id: "git-panel-sync-actions-missing-tracking-remote", width: 320, direction: "ltr", props: { ...tracked, remotes: [upstream] } },
  { id: "git-panel-sync-actions-no-remotes", width: 320, direction: "ltr", props: { ...untracked, remotes: [] } },
  { id: "git-panel-sync-actions-disabled", width: 320, direction: "ltr", props: { ...tracked, disabled: true } },
  { id: "git-panel-sync-actions-syncing", width: 320, direction: "ltr", props: { ...tracked, syncAction: "sync" } },
  { id: "git-panel-sync-actions-publishing", width: 320, direction: "ltr", props: { ...untracked, syncAction: "publish" } },
  { id: "git-panel-sync-actions-fetching", width: 320, direction: "ltr", props: { ...tracked, syncAction: "fetch" } },
  { id: "git-panel-sync-actions-pulling", width: 320, direction: "ltr", props: { ...tracked, syncAction: "pull" } },
  { id: "git-panel-sync-actions-removing", width: 320, direction: "ltr", props: { ...tracked, removingRemoteName: "upstream" }, canRemoveRemote: true },
];
