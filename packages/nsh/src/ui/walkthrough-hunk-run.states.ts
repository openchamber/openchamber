import type { WalkthroughHunk } from "@/lib/walkthrough/types";
import type { WalkthroughHunkRunProps } from "./walkthrough-hunk-run";

type WalkthroughHunkRunState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<WalkthroughHunkRunProps, "path" | "hunks" | "renderSideBySide" | "wrapLines" | "commentOrigin" | "runKey">;
};

function hunk(path: string, start: number, before: string, after: string): WalkthroughHunk {
  const header = `@@ -${start},1 +${start},1 @@`;
  return {
    id: `${path}:${start}`,
    path,
    oldPath: null,
    status: "modified",
    scope: "working",
    header,
    newStart: start,
    added: 1,
    deleted: 1,
    patch: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${header}\n-${before}\n+${after}\n`,
  };
}

const path = "src/settings.ts";
const first = hunk(path, 1, "const limit = 5;", "const limit = 10;");
const second = hunk(path, 12, "const timeout = 250;", "const timeout = 500;");
const longPath = "src/settings/walkthrough/presentation/messageForTheCurrentReview.ts";
const longLine = hunk(
  longPath,
  1,
  'const message = "Review the latest changes.";',
  'const message = "Review the latest changes before sharing this walkthrough with the rest of the team.";',
);
const arabicPath = "messages.fixture-data";
const arabicLine = hunk(arabicPath, 1, "راجع التغييرات.", "راجع آخر التغييرات قبل المشاركة.");

export const walkthroughHunkRunStates: readonly WalkthroughHunkRunState[] = [
  {
    id: "walkthrough-hunk-run-base",
    width: 360,
    direction: "ltr",
    props: { path, hunks: [first], renderSideBySide: false, wrapLines: false, runKey: "intro::0::settings" },
  },
  {
    id: "walkthrough-hunk-run-split",
    width: 480,
    direction: "ltr",
    props: {
      path,
      hunks: [first, second],
      renderSideBySide: true,
      wrapLines: false,
      commentOrigin: { kind: "working-tree", staged: true },
      runKey: "settings::0::settings",
    },
  },
  {
    id: "walkthrough-hunk-run-narrow",
    width: 208,
    direction: "ltr",
    props: { path: longPath, hunks: [longLine], renderSideBySide: false, wrapLines: true, runKey: "" },
  },
  {
    id: "walkthrough-hunk-run-rtl",
    width: 360,
    direction: "rtl",
    props: { path: arabicPath, hunks: [arabicLine], renderSideBySide: false, wrapLines: false },
  },
  {
    id: "walkthrough-hunk-run-empty",
    width: 360,
    direction: "ltr",
    props: { path, hunks: [], renderSideBySide: false, wrapLines: false, runKey: "empty" },
  },
  {
    id: "walkthrough-hunk-run-empty-patch",
    width: 360,
    direction: "ltr",
    props: { path, hunks: [{ ...first, patch: "" }], renderSideBySide: false, wrapLines: false, runKey: "empty-patch" },
  },
];
