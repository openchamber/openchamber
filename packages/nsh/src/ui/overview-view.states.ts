import type { Metadata, Session } from "@/lib/opencode/model";

const NOW = Date.now();
const HOUR = 60 * 60 * 1000;

const session = (id: string, title: string, time: Partial<Session["time"]> = {}, metadata?: Metadata): Session => ({
  id,
  directory: "/repo",
  projectID: "project",
  title,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: NOW - HOUR, updated: NOW - HOUR, ...time },
  metadata,
});

const inWork = (extra: Record<string, Metadata[string]> = {}): Metadata => ({ openchamber: { work: { state: "open", openedAt: 1 }, ...extra } });
const hint = inWork({ work: { state: "open", openedAt: 1, suggestDoneAt: NOW } });
const read = { idle: NOW - 2 * HOUR, viewed: NOW - 2 * HOUR };

export const overviewSessions = {
  asking: session("asking", "Fix relay reconnect"),
  finished: session("finished", "Usage stats", { idle: NOW - HOUR, viewed: 0 }, inWork()),
  doneA: session("done-a", "Release notes", read, hint),
  doneB: session("done-b", "Tray icon states", read, hint),
  quiet: session("quiet", "Not in work", { idle: NOW - HOUR, viewed: 0 }),
};

export const OVERVIEW_QUESTION = "Which branch?";

export const overviewWaitingPage = {
  receivedId: "ra_plan",
  title: "Migration plan",
  senderLabel: "Alex",
  createdAt: NOW - 2 * HOUR,
};

export type OverviewVariant = "" | "loading" | "loading-pages" | "calm";

export const overviewVariantOf = (value: string | null | undefined): OverviewVariant =>
  value === "loading" || value === "loading-pages" || value === "calm" ? value : "";

export type OverviewViewState = { id: string; layout: "page" | "mobile"; width: number; height: number; direction: "ltr" | "rtl" };

export const overviewViewStates: readonly OverviewViewState[] = [
  { id: "overview-view-page", layout: "page", width: 900, height: 620, direction: "ltr" },
  { id: "overview-view-mobile", layout: "mobile", width: 390, height: 620, direction: "ltr" },
  { id: "overview-view-rtl", layout: "page", width: 900, height: 620, direction: "rtl" },
];
