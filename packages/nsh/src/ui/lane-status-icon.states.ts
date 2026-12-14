import type { LaneStatusIconProps } from "./lane-status-icon";

type LaneStatusIconState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: LaneStatusIconProps;
};

export const laneStatusIconStates: readonly LaneStatusIconState[] = [
  { id: "lane-status-icon-permission", width: 320, direction: "ltr", props: { status: "permission" } },
  { id: "lane-status-icon-question", width: 320, direction: "ltr", props: { status: "question" } },
  { id: "lane-status-icon-working", width: 320, direction: "ltr", props: { status: "working" } },
  { id: "lane-status-icon-failed", width: 320, direction: "ltr", props: { status: "failed" } },
  { id: "lane-status-icon-stopped", width: 320, direction: "ltr", props: { status: "stopped" } },
  { id: "lane-status-icon-not-started", width: 320, direction: "ltr", props: { status: "notStarted" } },
  { id: "lane-status-icon-no-reply", width: 320, direction: "ltr", props: { status: "noReply" } },
  { id: "lane-status-icon-finished", width: 320, direction: "ltr", props: { status: "finished" } },
  { id: "lane-status-icon-narrow", width: 40, direction: "ltr", props: { status: "noReply" } },
  { id: "lane-status-icon-rtl", width: 320, direction: "rtl", props: { status: "noReply" } },
  { id: "lane-status-icon-custom", width: 320, direction: "ltr", props: { status: "working", className: "size-5 text-status-success" } },
];
