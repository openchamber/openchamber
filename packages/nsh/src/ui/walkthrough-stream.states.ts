import { buildWalkthroughView } from "@/lib/walkthrough/model";
import type { WalkthroughHunk, WalkthroughResult } from "@/lib/walkthrough/types";

function hunk(id: string, path: string): WalkthroughHunk {
  return {
    id, path, oldPath: null, status: "modified", scope: "all",
    header: "@@ -1,1 +1,1 @@", newStart: 1, added: 1, deleted: 1,
    patch: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,1 +1,1 @@\n-before\n+after\n`,
  };
}

export const FIRST_PATH = "src/a.ts";
export const SECOND_PATH = "src/b.ts";
export const TAIL_PATH = "src/generated/report.ts";
const STEPS = {
  source: { kind: "working-tree", scope: "all" },
  walkthrough: {
    title: "Walkthrough",
    focus: "Review focus",
    chapters: [{
      id: "main", title: "Main", icon: "wrench", blurb: "",
      stops: [{ id: "first", title: "First step", prose: "Step one prose.", hunkIds: ["a", "b"], importance: "normal" }],
    }],
  },
  hunks: [hunk("a", FIRST_PATH), hunk("b", SECOND_PATH)],
  hunkCount: 2,
} satisfies WalkthroughResult;

const MORE: WalkthroughResult = {
  ...STEPS,
  walkthrough: {
    ...STEPS.walkthrough,
    routine: [{ path: TAIL_PATH, note: "Regenerates the report." }],
    chapters: [{
      ...STEPS.walkthrough.chapters[0],
      stops: [
        {
          id: "first", title: "Перевірка повторної спроби після помилки зʼєднання", prose: "Зʼєднання відкривається повторно після тимчасової помилки.",
          hunkIds: ["a", "missing"], importance: "critical",
          observations: [
            { kind: "decision", note: "The caller owns the retry." },
            { kind: "cost", note: "A retry takes another network round trip." },
            { kind: "limitation", note: "Offline requests remain queued." },
            { kind: "asymmetry", note: "The restore path opens one connection." },
            { kind: "unproven", note: "The timeout path has no integration test yet." },
          ],
        },
        { id: "stale", title: "Moved code", prose: "This stop lost its only hunk.", hunkIds: ["missing-2"], importance: "context" },
        { id: "prose", title: "Background", prose: "This only explains the design.", hunkIds: [], importance: "normal" },
      ],
    }],
  },
  hunks: [...STEPS.hunks, hunk("c", TAIL_PATH), hunk("d", TAIL_PATH)],
  hunkCount: 4,
};

export const streamView = (sample: "steps" | "more" | "empty") => {
  const result = sample === "steps" ? STEPS : sample === "more" ? MORE : {
    ...STEPS, hunks: [], hunkCount: 0, walkthrough: { ...STEPS.walkthrough, chapters: [] },
  };
  const view = buildWalkthroughView(result);
  if (!view) throw new Error("The walkthrough fixture requires a result.");
  return view;
};

type StreamState = {
  id: string;
  width: number;
  direction?: "rtl";
  sample: "steps" | "more" | "empty";
  collapsed?: boolean;
  reviewed?: readonly string[];
  filter?: boolean;
  withSummary?: boolean;
  reveal?: "first" | "__uncovered__";
};

export const walkthroughStreamStates: readonly StreamState[] = [
  { id: "walkthrough-stream-base", width: 540, sample: "steps" },
  { id: "walkthrough-stream-folded", width: 540, sample: "steps", collapsed: true },
  { id: "walkthrough-stream-part-reviewed", width: 540, sample: "steps", reviewed: [FIRST_PATH] },
  { id: "walkthrough-stream-all-reviewed", width: 540, sample: "steps", reviewed: [FIRST_PATH, SECOND_PATH] },
  { id: "walkthrough-stream-filtered", width: 540, sample: "steps", reviewed: [FIRST_PATH], filter: true },
  { id: "walkthrough-stream-none-left", width: 540, sample: "steps", reviewed: [FIRST_PATH, SECOND_PATH], filter: true },
  { id: "walkthrough-stream-stale", width: 540, sample: "more", withSummary: true },
  { id: "walkthrough-stream-tail", width: 540, sample: "more", reveal: "__uncovered__" },
  { id: "walkthrough-stream-tail-hidden", width: 540, sample: "more", reviewed: [SECOND_PATH, TAIL_PATH], filter: true },
  { id: "walkthrough-stream-narrow", width: 285, sample: "more" },
  { id: "walkthrough-stream-rtl", width: 540, sample: "more", direction: "rtl" },
  { id: "walkthrough-stream-empty", width: 540, sample: "empty" },
];

export const FRAME_HEIGHT = 340;
export const FIRST_RUN_REVEAL = { stopId: "first", runKey: "first::0::a", path: FIRST_PATH, nonce: 1 };
export const TAIL_REVEAL = { stopId: "__uncovered__", runKey: "__uncovered__::1::c,d", path: TAIL_PATH, nonce: 1 };
