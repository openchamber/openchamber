import { computed, effect, signal, untracked } from "nsh";

import type { PierreDiffViewerProps } from "@/components/views/pierreDiff/types";
import type { DiffCommentOrigin } from "@/lib/diffCommentOrigin";
import { getLanguageFromExtension } from "@/lib/toolHelpers";
import { mergeRunPatch } from "@/lib/walkthrough/model";
import type { WalkthroughHunk } from "@/lib/walkthrough/types";

import { PierreDiffViewer } from "./pierre-diff-viewer";
import type { DiffFindWordRequest, PierreDiffViewerHandle } from "./pierre-diff-viewer";

export type WalkthroughHunkRunProps = {
  path: string;
  hunks: WalkthroughHunk[];
  renderSideBySide: boolean;
  wrapLines: boolean;
  commentOrigin?: DiffCommentOrigin;
  runKey?: string;
  registerFindViewerRef?: (runKey: string, handle: PierreDiffViewerHandle | null) => void;
  onFindWordRequest?: (runKey: string, request: DiffFindWordRequest) => void;
  fileDiff?: PierreDiffViewerProps["fileDiff"];
};

export function WalkthroughHunkRun(props: WalkthroughHunkRunProps) {
  const hasPatch = computed(() => Boolean(mergeRunPatch(props.hunks)));
  const showViewer = computed(() => hasPatch() && props.fileDiff !== undefined);
  const handle = signal<PierreDiffViewerHandle | null>(null);

  effect(() => {
    const viewer = handle();
    const runKey = props.runKey;
    const register = props.registerFindViewerRef;
    if (!viewer || runKey === undefined || !register) return;

    untracked(() => register(runKey, viewer));
    return () => register(runKey, null);
  });

  const handleFindWordRequest = (request: DiffFindWordRequest) => {
    const runKey = props.runKey;
    if (runKey !== undefined) props.onFindWordRequest?.(runKey, request);
  };

  return () => showViewer() ? (
    <PierreDiffViewer
      ref={handle.set}
      original=""
      modified=""
      fileDiff={props.fileDiff}
      language={getLanguageFromExtension(props.path) || ""}
      fileName={props.path}
      commentOrigin={props.commentOrigin}
      renderSideBySide={props.renderSideBySide}
      wrapLines={props.wrapLines}
      layout="inline"
      onFindWordRequest={handleFindWordRequest}
    />
  ) : null;
}
