import type { LaneStatus } from "@/lib/multirun/laneStatus";
import type { LaneSummary } from "@/lib/multirun/useLaneSummaries";
import type { Session } from "@/lib/opencode/model";

export type RunLaneCardState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  session: Session;
  modelLabel: string;
  variantLabel: string | null;
  isFusion: boolean;
  busy: boolean;
  status: LaneStatus;
  unread: boolean;
  summary: LaneSummary | undefined;
  fuseSource: { checked: boolean; selectable: boolean } | null;
  hasWorktree: boolean;
  keep: boolean;
};

const session = (overrides: Partial<Session> = {}): Session => ({
  id: "ses_lane",
  projectID: "project",
  directory: "/work/app",
  title: "Lane",
  cost: 0.42,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1_700_000_000_000, updated: 1_700_000_200_000, idle: 1_700_000_125_000 },
  ...overrides,
});

const LONG_REPLY = "I traced the stale badge to the archive handler, which removes the session from the list but never decrements the unread counter. The fix keeps one counter per project and recomputes it from the remaining rows after every archive, so a reload is no longer needed. I added a test that archives two unread sessions and checks the badge. Everything else in the sidebar stays as it was.";

const finished: LaneSummary = {
  reply: { state: "ready", text: LONG_REPLY, error: null },
  diff: { state: "ready", stat: { files: 3, insertions: 42, deletions: 7 } },
};

const base: RunLaneCardState = {
  id: "lane-finished",
  width: 320,
  direction: "ltr",
  session: session(),
  modelLabel: "Claude Sonnet",
  variantLabel: "high",
  isFusion: false,
  busy: false,
  status: "finished",
  unread: true,
  summary: finished,
  fuseSource: null,
  hasWorktree: true,
  keep: true,
};

export const runLaneCardStates: readonly RunLaneCardState[] = [
  base,
  { ...base, id: "lane-permission", status: "permission", unread: false, summary: undefined, keep: false },
  { ...base, id: "lane-failed", status: "failed", summary: { reply: { state: "ready", text: "", error: "The provider refused the request." }, diff: { state: "error" } } },
  { ...base, id: "lane-no-changes", status: "noReply", summary: { reply: { state: "ready", text: "", error: null }, diff: { state: "ready", stat: { files: 0, insertions: 0, deletions: 0 } } }, variantLabel: null },
  { ...base, id: "lane-fuse-checked", fuseSource: { checked: true, selectable: true } },
  { ...base, id: "lane-fuse-excluded", fuseSource: { checked: false, selectable: true } },
  { ...base, id: "lane-fusion", width: 660, isFusion: true, session: session({ cost: 0 }) },
  { ...base, id: "lane-goal", session: session({ metadata: { openchamber: { goal: { id: "goal-1", objective: "Fix the badge", status: "complete" } } } }) },
  { ...base, id: "lane-rtl", direction: "rtl" },
];
