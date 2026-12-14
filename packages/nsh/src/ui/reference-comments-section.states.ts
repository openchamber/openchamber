import type { CachedValue } from "@/components/references/referenceCache";
import type { ReferenceCommentItem, ReferenceTimelineEntry } from "@/components/references/referenceTimeline";

export type ReferenceCommentsSectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  state: CachedValue<ReferenceTimelineEntry[]>;
  total: number | null;
  activity?: boolean;
  attachments?: boolean;
  newestFirst?: boolean;
  threadsUnavailable?: boolean;
  toggleThreads?: boolean;
};

export const REFERENCE_COMMENTS_NOW = Date.UTC(2026, 0, 10);

const comment = (key: string, body: string, createdAt: string, thread?: { resolved: boolean }): ReferenceCommentItem => {
  const item: ReferenceCommentItem = { kind: "comment", key, author: "mona", avatarUrl: null, body, createdAt, context: null, location: null };
  if (thread) item.thread = { id: `T-${key}`, resolved: thread.resolved, canResolve: true, canReply: true, replies: [] };
  return item;
};

const COMMITS: ReferenceTimelineEntry = {
  kind: "commits",
  key: "commit:abc",
  commits: [{ sha: "abc1234", headline: "Add the login form", author: "mona", avatarUrl: null, committedAt: "2026-01-02T00:00:00Z", url: null }],
};

const PLAIN = comment("c1", "Looks good to me, ship it after the docs land.", "2026-01-01T00:00:00Z");
const RESOLVED = comment("t1", "A resolved thread", "2026-01-03T00:00:00Z", { resolved: true });
const OPEN = comment("t2", "An open thread that still needs an answer about the retry budget and the timeout it uses", "2026-01-04T00:00:00Z", { resolved: false });

const ready = (value: ReferenceTimelineEntry[]): CachedValue<ReferenceTimelineEntry[]> => ({ status: "ready", value });

export const referenceCommentsSectionStates: readonly ReferenceCommentsSectionState[] = [
  { id: "reference-comments-section-comments", width: 520, direction: "ltr", state: ready([PLAIN, OPEN]), total: null },
  { id: "reference-comments-section-activity", width: 520, direction: "ltr", state: ready([PLAIN, COMMITS, RESOLVED, OPEN]), total: null, activity: true },
  { id: "reference-comments-section-latest", width: 520, direction: "ltr", state: ready([PLAIN, OPEN]), total: 14 },
  { id: "reference-comments-section-attachments", width: 520, direction: "ltr", state: ready([PLAIN, OPEN]), total: null, attachments: true },
  { id: "reference-comments-section-newest-first", width: 520, direction: "ltr", state: ready([PLAIN, COMMITS, OPEN]), total: null, activity: true, newestFirst: true },
  { id: "reference-comments-section-empty", width: 520, direction: "ltr", state: ready([]), total: null },
  { id: "reference-comments-section-loading", width: 520, direction: "ltr", state: { status: "loading" }, total: null },
  { id: "reference-comments-section-idle", width: 520, direction: "ltr", state: { status: "idle" }, total: null, activity: true },
  { id: "reference-comments-section-error", width: 520, direction: "ltr", state: { status: "error", error: "GitHub answered 502" }, total: null },
  { id: "reference-comments-section-threads-unavailable", width: 520, direction: "ltr", state: ready([COMMITS, RESOLVED]), total: null, activity: true, threadsUnavailable: true },
  { id: "reference-comments-section-fallback", width: 520, direction: "ltr", state: ready([COMMITS, RESOLVED]), total: null, activity: true, toggleThreads: true },
  { id: "reference-comments-section-threads-unavailable-empty", width: 520, direction: "ltr", state: ready([]), total: null, activity: true, threadsUnavailable: true },
  { id: "reference-comments-section-narrow", width: 260, direction: "ltr", state: ready([PLAIN, RESOLVED, OPEN]), total: 9, activity: true, attachments: true },
  { id: "reference-comments-section-rtl", width: 520, direction: "rtl", state: ready([PLAIN, RESOLVED]), total: null, activity: true },
];
