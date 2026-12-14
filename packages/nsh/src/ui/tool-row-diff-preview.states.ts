import { TOOL_DIFF_PREVIEW_MAX_CHARS } from "../lib/tool-diff-preview-limit";
import type { DiffPreviewProps } from "./tool-row-diff-preview";

type DiffPreviewState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Omit<DiffPreviewProps, "testID">;
};

function patch(path: string, before: string, after: string) {
  return `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1 @@\n-${before}\n+${after}`;
}

const diff = patch("settings.txt", "old setting", "new setting");
const longDiff = patch(
  "messages.txt",
  "Зміни збережено.",
  "Зміни збережено. Оновлені налаштування вже діють у всіх відкритих проєктах.",
);
const rtlDiff = patch("messages.ar.txt", "تم الحفظ", "تم حفظ الإعدادات الجديدة");
const oversizedPrefix = "+kept from the oversized patch";

export const diffPreviewStates = {
  unified: { id: "tool-row-diff-preview-unified", width: 360, direction: "ltr", props: { diff, diffViewMode: "unified" } },
  split: { id: "tool-row-diff-preview-split", width: 360, direction: "ltr", props: { diff, diffViewMode: "side-by-side" } },
  pending: {
    id: "tool-row-diff-preview-pending",
    width: 360,
    direction: "ltr",
    props: { diff, diffViewMode: "unified", toolPartDiffPreviewPending: true },
  },
  oversized: {
    id: "tool-row-diff-preview-oversized",
    width: 360,
    direction: "ltr",
    props: {
      diff: `${oversizedPrefix}${" ".repeat(TOOL_DIFF_PREVIEW_MAX_CHARS - oversizedPrefix.length - 1)}🧪`,
      diffViewMode: "side-by-side",
    },
  },
  empty: { id: "tool-row-diff-preview-empty", width: 360, direction: "ltr", props: { diff: "", diffViewMode: "unified" } },
  error: {
    id: "tool-row-diff-preview-error",
    width: 360,
    direction: "ltr",
    props: { diff: `${diff}\n${patch("other.txt", "before error case", "after error case")}`, diffViewMode: "unified" },
  },
  narrow: { id: "tool-row-diff-preview-narrow", width: 208, direction: "ltr", props: { diff: longDiff, diffViewMode: "unified" } },
  rtl: { id: "tool-row-diff-preview-rtl", width: 360, direction: "rtl", props: { diff: rtlDiff, diffViewMode: "side-by-side" } },
} satisfies Record<string, DiffPreviewState>;

export const diffPreviewColumns: readonly (readonly DiffPreviewState[])[] = [
  [diffPreviewStates.unified, diffPreviewStates.split, diffPreviewStates.narrow, diffPreviewStates.rtl],
  [diffPreviewStates.pending, diffPreviewStates.oversized, diffPreviewStates.empty, diffPreviewStates.error],
];
