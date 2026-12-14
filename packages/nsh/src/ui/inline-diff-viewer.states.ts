import type { DiffData } from "@/components/views/diffView/types";

export type InlineDiffViewerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { filePath: string; diff: DiffData; staged: boolean; renderSideBySide: boolean };
};

const RED = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGP4z8CAB+GTG8HSALfKY52fTcuYAAAAAElFTkSuQmCC";
const BLUE = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEklEQVR4nGNkYPjPgAcw4ZMbwdIAqOMBf1n+OEQAAAAASUVORK5CYII=";

const text: DiffData = {
  original: "export const answer = 41;\n",
  modified: "export const answer = 42;\n",
};

export const inlineDiffViewerStates: readonly InlineDiffViewerState[] = [
  { id: "inline-diff-viewer-binary", width: 520, direction: "ltr", props: { filePath: "assets/font.woff2", diff: { original: "", modified: "", isBinary: true }, staged: false, renderSideBySide: false } },
  {
    id: "inline-diff-viewer-submodule",
    width: 520,
    direction: "ltr",
    props: {
      filePath: "vendor/opencode",
      diff: { original: "", modified: "", submodule: { headCommit: "a1b2c3d4e5f6a7b8", indexCommit: "a1b2c3d4e5f6a7b8", worktreeCommit: "f9e8d7c6b5a4f3e2", hasTrackedChanges: true, hasUntrackedFiles: false, hasConflict: false } },
      staged: false,
      renderSideBySide: false,
    },
  },
  { id: "inline-diff-viewer-image-side", width: 520, direction: "ltr", props: { filePath: "docs/logo.png", diff: { original: RED, modified: BLUE }, staged: false, renderSideBySide: true } },
  { id: "inline-diff-viewer-image-stacked", width: 520, direction: "ltr", props: { filePath: "docs/logo.png", diff: { original: RED, modified: BLUE }, staged: false, renderSideBySide: false } },
  { id: "inline-diff-viewer-image-new", width: 520, direction: "ltr", props: { filePath: "docs/icon.png", diff: { original: "", modified: BLUE }, staged: true, renderSideBySide: false } },
  { id: "inline-diff-viewer-text", width: 520, direction: "ltr", props: { filePath: "src/answer.ts", diff: text, staged: false, renderSideBySide: false } },
  { id: "inline-diff-viewer-rtl", width: 520, direction: "rtl", props: { filePath: "docs/logo.png", diff: { original: RED, modified: BLUE }, staged: false, renderSideBySide: true } },
];
