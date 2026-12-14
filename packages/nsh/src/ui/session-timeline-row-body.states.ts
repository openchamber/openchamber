import type { RowPlace } from "@/components/session/sidebar/types";

import type { IconName } from "./icons";
import type { TimelineRowProject } from "./session-timeline-row-body";

type Direction = "ltr" | "rtl";

export type PlaceLabelKey = "sessions.sidebar.group.space" | "sessions.sidebar.group.machine";

export type FixturePlace = { place: RowPlace; labelKey: PlaceLabelKey };

export type FixtureProject = {
  project: TimelineRowProject;
  iconName: IconName | null;
  iconColor: string | null;
  directoryName: string | null;
};

export type SessionTimelineRowBodyState = {
  id: string;
  width: number;
  direction: Direction;
  compact?: boolean;
  title: string;
  titleClassName?: string;
  timeSlot?: string;
  branchLabel?: string;
  project?: FixtureProject;
  projectLabel?: string;
  place?: FixturePlace;
  metaLineLead?: string;
  leadToggle?: boolean;
  titleMark?: boolean;
  statusDot?: boolean;
  pinned?: boolean;
  goal?: string;
  prBadge?: string;
  zombie?: string;
  marks?: string;
  badges?: string;
  endBadges?: string;
  doneHint?: string;
  metaPaddingClass?: string;
};

export type TimelineProjectIconState = {
  id: string;
  direction: Direction;
  project: FixtureProject;
  label: string | null;
};

export type TimelineProjectNameState = {
  id: string;
  width: number;
  direction: Direction;
  project: FixtureProject;
  fallback: string | null;
  separated: boolean;
};

export type RowPlaceSlotState = {
  id: string;
  direction: Direction;
  place: FixturePlace;
};

const plainProject: FixtureProject = {
  project: { id: "project-a", path: "/work/akm", icon: null, color: null, iconImage: null, iconBackground: null },
  iconName: null,
  iconColor: null,
  directoryName: "akm",
};

const namedProject: FixtureProject = {
  project: { id: "project-b", label: "openchamber-website", path: "/work/openchamber-website", icon: "code", color: "#3b82f6", iconImage: null, iconBackground: null },
  iconName: "code-box",
  iconColor: "#3b82f6",
  directoryName: "openchamber-website",
};

const space: FixturePlace = { place: "space", labelKey: "sessions.sidebar.group.space" };
const machine: FixturePlace = { place: "machine", labelKey: "sessions.sidebar.group.machine" };

const LONG_TITLE = "Refactor the session sidebar so that long titles truncate cleanly before the time and status marks";
const RTL_TITLE = "درخواست پاسخ فارسی با React";

export const sessionTimelineRowBodyStates: readonly SessionTimelineRowBodyState[] = [
  { id: "timeline-row-title-only", width: 320, direction: "ltr", title: "Fix login redirect", timeSlot: "1m" },
  { id: "timeline-row-branch", width: 320, direction: "ltr", title: "Fix login redirect", timeSlot: "5m", branchLabel: "main", statusDot: true },
  { id: "timeline-row-project-branch", width: 320, direction: "ltr", title: "Ship the release notes", timeSlot: "2h", project: namedProject, projectLabel: "openchamber-website", branchLabel: "main" },
  { id: "timeline-row-project-short", width: 320, direction: "ltr", title: "Tidy imports", timeSlot: "3d", project: plainProject, projectLabel: "akm", branchLabel: "feature/rows" },
  { id: "timeline-row-project-alone", width: 320, direction: "ltr", title: "Review the theme", timeSlot: "4h", project: namedProject, projectLabel: "openchamber-website" },
  { id: "timeline-row-space", width: 320, direction: "ltr", title: "Fix login", timeSlot: "8m", branchLabel: "Fix login", place: space },
  { id: "timeline-row-machine", width: 320, direction: "ltr", title: "Deploy the stand", timeSlot: "12m", branchLabel: "deploy", place: machine },
  { id: "timeline-row-project-machine", width: 320, direction: "ltr", title: "Deploy the stand", timeSlot: "12m", project: plainProject, projectLabel: "akm", branchLabel: "deploy", place: machine },
  { id: "timeline-row-toggle", width: 320, direction: "ltr", title: "Parent session", timeSlot: "1m", branchLabel: "main", leadToggle: true },
  { id: "timeline-row-toggle-space", width: 320, direction: "ltr", title: "Parent in a space", timeSlot: "1m", branchLabel: "Fix login", place: space, leadToggle: true },
  { id: "timeline-row-title-mark", width: 320, direction: "ltr", title: "Marked title", timeSlot: "1m", titleMark: true },
  { id: "timeline-row-marks-only", width: 320, direction: "ltr", title: "Extension marked", timeSlot: "1m", marks: "Mark" },
  { id: "timeline-row-slots", width: 320, direction: "ltr", title: "Every slot", timeSlot: "9m", branchLabel: "main", goal: "Goal", prBadge: "#12", marks: "Mark", badges: "Waiting", pinned: true, statusDot: true },
  { id: "timeline-row-zombie", width: 320, direction: "ltr", title: "Stalled session", timeSlot: "1d", zombie: "Stalled", prBadge: "#13" },
  { id: "timeline-row-meta-lead", width: 320, direction: "ltr", title: "Child session", timeSlot: "1m", metaLineLead: "Subagent: explore", badges: "Waiting" },
  { id: "timeline-row-done", width: 320, direction: "ltr", title: "Finished work", timeSlot: "1m", doneHint: "Done", metaPaddingClass: "pe-1" },
  { id: "timeline-row-compact", width: 320, direction: "ltr", compact: true, title: "Compact row", timeSlot: "1m", goal: "Goal", prBadge: "#12", marks: "Mark", badges: "Waiting", statusDot: true },
  { id: "timeline-row-compact-end", width: 320, direction: "ltr", compact: true, title: "Compact with end badges", timeSlot: "1m", endBadges: "Queued", metaPaddingClass: "pe-1" },
  { id: "timeline-row-long", width: 320, direction: "ltr", title: LONG_TITLE, timeSlot: "15m", project: namedProject, projectLabel: "openchamber-website", branchLabel: "feature/very-long-branch-name-that-truncates" },
  { id: "timeline-row-narrow", width: 160, direction: "ltr", title: LONG_TITLE, timeSlot: "15m", branchLabel: "main", statusDot: true },
  { id: "timeline-row-rtl", width: 320, direction: "rtl", title: RTL_TITLE, timeSlot: "1m", project: namedProject, projectLabel: "openchamber-website", branchLabel: "main", place: space },
  { id: "timeline-row-compact-rtl", width: 320, direction: "rtl", compact: true, title: RTL_TITLE, timeSlot: "1m", badges: "Waiting" },
];

export const timelineProjectIconStates: readonly TimelineProjectIconState[] = [
  { id: "timeline-project-icon-folder", direction: "ltr", project: plainProject, label: "akm" },
  { id: "timeline-project-icon-colored", direction: "ltr", project: namedProject, label: "openchamber-website" },
  { id: "timeline-project-icon-unlabelled", direction: "ltr", project: namedProject, label: null },
  { id: "timeline-project-icon-rtl", direction: "rtl", project: plainProject, label: "akm" },
];

export const timelineProjectNameStates: readonly TimelineProjectNameState[] = [
  { id: "timeline-project-name-long", width: 320, direction: "ltr", project: namedProject, fallback: null, separated: true },
  { id: "timeline-project-name-short", width: 320, direction: "ltr", project: plainProject, fallback: null, separated: false },
  { id: "timeline-project-name-fallback", width: 320, direction: "ltr", project: { ...plainProject, project: { id: "project-c" }, directoryName: null }, fallback: "fallback-name", separated: false },
  { id: "timeline-project-name-narrow", width: 80, direction: "ltr", project: namedProject, fallback: null, separated: true },
  { id: "timeline-project-name-rtl", width: 320, direction: "rtl", project: namedProject, fallback: null, separated: true },
];

export const rowPlaceSlotStates: readonly RowPlaceSlotState[] = [
  { id: "row-place-slot-space", direction: "ltr", place: space },
  { id: "row-place-slot-machine", direction: "ltr", place: machine },
  { id: "row-place-slot-rtl", direction: "rtl", place: space },
];
