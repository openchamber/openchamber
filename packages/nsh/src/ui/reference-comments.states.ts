import type { ReferenceCommentItem, ReferenceTimelineEntry } from "@/components/references/referenceTimeline";

export const REFERENCE_NOW = Date.parse("2026-03-10T12:00:00Z");

export type ReferenceCommentsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  entries: ReferenceTimelineEntry[];
  actions: boolean;
};

const comment = (key: string, fields: Partial<ReferenceCommentItem>): ReferenceCommentItem => ({
  kind: "comment",
  key,
  author: "mona",
  avatarUrl: null,
  body: "",
  createdAt: "2026-03-10T11:20:00Z",
  context: null,
  location: null,
  ...fields,
});

const CONVERSATION: ReferenceTimelineEntry[] = [
  comment("c1", { id: "c1", author: "mona", body: "The cache is read before the lock is taken, so two writers can both commit.", createdAt: "2026-03-10T11:58:30Z" }),
  { kind: "commits", key: "commits-1", commits: [
    { sha: "a1b2c3d4e5f6", headline: "Take the lock before reading the cache", author: "dana", avatarUrl: null, committedAt: "2026-03-10T10:00:00Z", url: "https://github.com/example/repo/commit/a1b2c3d" },
    { sha: "0f9e8d7c6b5a", headline: "Test two writers racing on the same version and the retry that follows", author: null, avatarUrl: null, committedAt: "2026-03-09T10:00:00Z", url: null },
  ] },
  { kind: "reference", key: "ref-1", reference: { kind: "pull", number: 1842, title: "Lock the cache before the read", url: "https://github.com/example/repo/pull/1842", createdAt: "2026-03-08T12:00:00Z", author: { login: "lee" } } },
  comment("c2", { id: "c2", author: "lee", body: "", createdAt: "2026-03-01T12:00:00Z", canDelete: false }),
];

const THREADS: ReferenceTimelineEntry[] = [
  comment("t1", {
    author: "dana",
    body: "Should this retry, or fail the save?",
    context: "src/lib/cache.ts:42",
    location: "src/lib/cache.ts:42",
    thread: {
      id: "T1",
      resolved: false,
      canResolve: true,
      canReply: true,
      replies: [comment("t1-r1", { author: "mona", body: "Retry once, then fail.", createdAt: "2026-03-10T11:50:00Z" })],
    },
  }),
  comment("t2", {
    author: "lee",
    body: "Rename this to `readLocked`.",
    context: "src/lib/cache.ts:58",
    location: "src/lib/cache.ts:58",
    thread: { id: "T2", resolved: true, outdated: true, canResolve: true, canReply: true, replies: [comment("t2-r1", { body: "Done." }), comment("t2-r2", { body: "Thanks." })] },
  }),
  comment("t3", {
    author: "kai",
    body: "Use the same lock for the index.",
    answer: { chosen: true, canChange: true },
    thread: { id: "T3", resolved: false, canResolve: false, canReply: false, replies: [] },
  }),
];

const RTL: ReferenceTimelineEntry[] = [
  comment("r1", { author: "سارة", body: "يقرأ هذا الفرع الإعدادات القديمة قبل تشغيل الترحيل." }),
];

const VARIANTS: ReferenceTimelineEntry[] = [
  comment("v1", { id: "v1", author: "noa", body: "Only deletable here.", createdAt: "2026-03-10T09:00:00Z", canUpdate: false }),
  { kind: "commits", key: "commits-single", commits: [
    { sha: "1234567890ab", headline: "Bump the lockfile", author: "dana", avatarUrl: null, committedAt: "2026-03-07T12:00:00Z", url: null },
  ] },
  { kind: "reference", key: "ref-other", reference: { kind: "issue", number: 77, url: "https://github.com/other/lib/issues/77", repo: "other/lib", createdAt: null, author: null } },
  comment("v2", {
    author: "kai",
    body: "Pick this as the answer?",
    answer: { chosen: false, canChange: true },
    thread: { id: "V2", resolved: false, canResolve: false, canReply: false, replies: [] },
  }),
  comment("v3", {
    author: "lee",
    body: "Resolved without replies.",
    thread: { id: "V3", resolved: true, canResolve: true, canReply: true, replies: [] },
  }),
  comment("v4", {
    author: "dana",
    body: "Resolved with one reply.",
    thread: { id: "V4", resolved: true, canResolve: false, canReply: false, replies: [comment("v4-r1", { body: "Відповідь українською." })] },
  }),
];

export const referenceCommentsStates: readonly ReferenceCommentsState[] = [
  { id: "comments-conversation", width: 560, direction: "ltr", entries: CONVERSATION, actions: false },
  { id: "comments-threads", width: 560, direction: "ltr", entries: THREADS, actions: false },
  { id: "comments-actions", width: 560, direction: "ltr", entries: [...CONVERSATION.slice(0, 1), ...THREADS], actions: true },
  { id: "comments-variants", width: 560, direction: "ltr", entries: VARIANTS, actions: true },
  { id: "comments-narrow", width: 240, direction: "ltr", entries: CONVERSATION, actions: false },
  { id: "comments-rtl", width: 560, direction: "rtl", entries: RTL, actions: false },
];
