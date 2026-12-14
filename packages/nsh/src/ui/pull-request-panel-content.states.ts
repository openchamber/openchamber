import type { PullRequestPanelContentProps } from "./pull-request-panel-content";

export type PullRequestPanelContentState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: PullRequestPanelContentProps;
  folderName?: string;
};

export const pullRequestPanelContentLocale = "ar";
export const pullRequestPanelContentFrameHeight = 216;

const removed = "removed-checkout";
const longName = "project checkout for the release candidate and its integration tests";
const rtlName = "مشروع الترجمة";

export const pullRequestPanelContentStates: readonly PullRequestPanelContentState[] = [
  { id: "pull-request-panel-content-empty-directory", width: 320, direction: "ltr", props: { directory: "" } },
  { id: "pull-request-panel-content-unchecked", width: 320, direction: "ltr", props: { directory: "/workspace/unchecked" } },
  { id: "pull-request-panel-content-available", width: 320, direction: "ltr", props: { directory: "/workspace/available", folderGone: false } },
  {
    id: "pull-request-panel-content-missing", width: 320, direction: "ltr", folderName: removed,
    props: { directory: `/workspace/${removed}`, folderGone: true },
  },
  {
    id: "pull-request-panel-content-narrow-long", width: 216, direction: "ltr", folderName: longName,
    props: { directory: `/workspace/${longName}`, folderGone: true },
  },
  {
    id: "pull-request-panel-content-rtl", width: 320, direction: "rtl", folderName: rtlName,
    props: { directory: `/workspace/${rtlName}`, folderGone: true },
  },
];

export const pullRequestPanelContentRows = [
  pullRequestPanelContentStates.slice(0, 3),
  pullRequestPanelContentStates.slice(3),
];
