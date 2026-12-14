import type { Session } from "@/lib/opencode/model";

export const ARCHIVE_VIEW_PROJECT = { path: "/workspace", label: "Workspace" };
export const ARCHIVE_VIEW_HOME = "/home/test";

const archivedAt = (day: number) => new Date(2026, 2, day, 12, 0, 0).getTime();

const session = (id: string, title: string, day: number): Session => ({
  id,
  title,
  projectID: "project",
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  directory: ARCHIVE_VIEW_PROJECT.path,
  time: { created: archivedAt(day) - 3_600_000, updated: archivedAt(day) - 60_000, archived: archivedAt(day) },
});

export const archiveViewSessions: readonly Session[] = [
  session("ses_archive_1", "Release notes for the spring update", 12),
  session("ses_archive_2", "Fix the flaky sync test", 9),
  session("ses_archive_3", "Explore the archive page on phones, including the long titles that have to truncate at the end of the row", 3),
];

export type ArchiveViewState = {
  id: string;
  layout: "page" | "mobile";
  width: number;
  height: number;
  direction: "ltr" | "rtl";
};

export const archiveViewStates: readonly ArchiveViewState[] = [
  { id: "archive-view-page", layout: "page", width: 960, height: 520, direction: "ltr" },
  { id: "archive-view-page-narrow", layout: "page", width: 600, height: 420, direction: "ltr" },
  { id: "archive-view-mobile", layout: "mobile", width: 390, height: 560, direction: "ltr" },
  { id: "archive-view-rtl", layout: "page", width: 960, height: 520, direction: "rtl" },
];

export const archiveScenarios = ["ready", "loading", "error", "empty"] as const;
export type ArchiveScenario = (typeof archiveScenarios)[number];

export const archiveSearchExample = {
  query: "needle",
  sessionId: archiveViewSessions[0].id,
  messageId: "msg_archive_excerpt",
  nextMessageId: "msg_archive_follow_up",
  excerpt: "A needle in an archived reply",
  followUp: "A second needle in the same chat",
};
