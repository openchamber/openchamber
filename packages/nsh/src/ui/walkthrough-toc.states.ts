import { buildWalkthroughView } from "@/lib/walkthrough/model";
import type { WalkthroughView } from "@/lib/walkthrough/model";
import type { WalkthroughHunk, WalkthroughResult } from "@/lib/walkthrough/types";

const hunk = (id: string, path: string, added = 4, deleted = 1): WalkthroughHunk => ({
  id, path, oldPath: null, status: "modified", scope: "", header: "@@", newStart: 1, added, deleted, patch: "",
});

const HUNKS: WalkthroughHunk[] = [
  hunk("h1", "packages/ui/src/lib/walkthrough/model.ts"),
  hunk("h2", "packages/ui/src/lib/walkthrough/types.ts"),
  hunk("h3", "packages/ui/src/components/views/walkthrough/WalkthroughToc.tsx"),
  hunk("h4", "packages/web/server/lib/walkthrough/routes.js"),
  hunk("h5", "packages/ui/src/lib/i18n/messages/en.ts"),
  hunk("h6", "README.md"),
];

const result = (longTitles: boolean): WalkthroughResult => ({
  source: { kind: "working-tree", scope: "all" },
  hunks: HUNKS,
  hunkCount: HUNKS.length,
  uncoveredHunkIds: ["h6"],
  walkthrough: {
    title: "Walkthrough",
    focus: longTitles
      ? "Read the model first: everything the table of contents shows is derived from it, including the stale and uncovered counts, so a wrong grouping there shows up everywhere else as well."
      : "Read the model first.",
    chapters: [
      {
        id: "c1", title: "The model", icon: "path", blurb: "",
        stops: [
          { id: "s1", title: longTitles ? "Group hunks into stops and chapters, keeping the order the agent chose for them" : "Group hunks into stops", hunkIds: ["h1", "h2"], importance: "critical", prose: "" },
          { id: "s2", title: "Mark stale stops", hunkIds: ["h3", "missing"], importance: "normal", prose: "" },
        ],
      },
      {
        id: "c2", title: "Server", icon: "gear", blurb: "",
        stops: [
          { id: "s3", title: "Serve the walkthrough", hunkIds: ["h4"], importance: "normal", prose: "" },
          { id: "s4", title: "Translate the labels", hunkIds: ["h5"], importance: "context", prose: "" },
        ],
      },
      { id: "c3", title: "Fixes", icon: "bug", blurb: "", stops: [{ id: "s5", title: "Fix the count", hunkIds: [], importance: "normal", prose: "" }] },
    ],
  },
});

const viewOf = (longTitles: boolean): WalkthroughView => {
  const view = buildWalkthroughView(result(longTitles));
  if (!view) throw new Error("The walkthrough fixture has no view.");
  return view;
};
const emptySections = viewOf(false);
const emptyView: WalkthroughView = {
  ...emptySections, chapters: [], stops: [], uncoveredHunks: [],
  walkthrough: { ...emptySections.walkthrough, focus: "", chapters: [] },
};

export type WalkthroughTocState = {
  id: string;
  frameWidth: number;
  height: number;
  direction: "ltr" | "rtl";
  view: WalkthroughView;
  activeStopId: string | null;
  visitedStopIds: readonly string[];
  reviewedPaths?: readonly string[];
  totalFileCount?: number;
  width?: number;
};

export const walkthroughTocStates: readonly WalkthroughTocState[] = [
  { id: "walkthrough-toc-rail", frameWidth: 280, height: 460, direction: "ltr", view: viewOf(false), activeStopId: "s1", visitedStopIds: ["s3"], width: 260 },
  {
    id: "walkthrough-toc-reviewed",
    frameWidth: 280,
    height: 460,
    direction: "ltr",
    view: viewOf(false),
    activeStopId: "s3",
    visitedStopIds: [],
    reviewedPaths: ["packages/ui/src/lib/walkthrough/model.ts", "packages/ui/src/lib/walkthrough/types.ts"],
    totalFileCount: 6,
    width: 260,
  },
  { id: "walkthrough-toc-page", frameWidth: 420, height: 520, direction: "ltr", view: viewOf(true), activeStopId: null, visitedStopIds: [] },
  { id: "walkthrough-toc-narrow", frameWidth: 180, height: 460, direction: "ltr", view: viewOf(true), activeStopId: "s2", visitedStopIds: [], width: 160 },
  { id: "walkthrough-toc-rtl", frameWidth: 280, height: 460, direction: "rtl", view: viewOf(false), activeStopId: "s1", visitedStopIds: ["s3"], width: 260 },
  { id: "walkthrough-toc-empty", frameWidth: 280, height: 160, direction: "ltr", view: emptyView, activeStopId: null, visitedStopIds: [] },
  { id: "walkthrough-toc-review-without-total", frameWidth: 280, height: 460, direction: "ltr", view: viewOf(false), activeStopId: "s2", visitedStopIds: [], reviewedPaths: ["packages/ui/src/lib/walkthrough/model.ts"], width: 260 },
  { id: "walkthrough-toc-scroll", frameWidth: 280, height: 144, direction: "ltr", view: viewOf(false), activeStopId: "s1", visitedStopIds: [], width: 260 },
];
