import { useEffect, useRef } from "react";

import type { DiffViewRef } from "nsh/base";

import type { ContextExpansionRequest } from "@/components/views/pierreDiff/types";

type RenderedHunk = {
  gap: number;
  additionStart: number;
  additionCount: number;
};

type RenderedDiff = {
  view: Pick<DiffViewRef, "expand">;
  hunks: readonly RenderedHunk[];
  trailingGap: number;
  partial: boolean;
};

type ContextExpansionInput = {
  suspended?: boolean;
  diff: RenderedDiff | undefined;
  expandOnDemand: boolean;
  expandLoading: boolean;
  onExpandContextRequest?: (request: ContextExpansionRequest) => void;
  pendingContextExpansion: ContextExpansionRequest | null;
};

export function useContextExpansion({
  suspended, diff, expandOnDemand, expandLoading, onExpandContextRequest, pendingContextExpansion,
}: ContextExpansionInput) {
  const canRequest = !suspended && Boolean(onExpandContextRequest) && !expandLoading;
  const applied = useRef<ContextExpansionRequest | null>(null);

  useEffect(() => {
    if (suspended || !diff || diff.partial || !pendingContextExpansion || applied.current === pendingContextExpansion) return;
    applied.current = pendingContextExpansion;

    if (pendingContextExpansion.gap === "after-last-hunk") {
      diff.view.expand(diff.trailingGap, "down", 20);
      return;
    }

    const { additionStart, direction } = pendingContextExpansion;
    const hunk = diff.hunks.find((candidate) =>
      candidate.additionStart <= additionStart &&
      additionStart < candidate.additionStart + Math.max(candidate.additionCount, 1));
    if (!hunk) return;

    if (hunk.gap === 0) {
      diff.view.expand(hunk.gap, "up", 20);
      return;
    }
    if (direction !== "down") diff.view.expand(hunk.gap, "up", 20);
    if (direction !== "up") diff.view.expand(hunk.gap, "down", 20);
  }, [diff, pendingContextExpansion, suspended]);

  return {
    canExpand: canRequest && expandOnDemand,
    requestTrailingExpansion: () => {
      if (canRequest) onExpandContextRequest?.({ gap: "after-last-hunk" });
    },
    requestSeparatorExpansion: (additionStart: number, first: boolean) => {
      if (!canRequest || !expandOnDemand || !diff) return;
      onExpandContextRequest?.({ gap: "before-hunk", additionStart, direction: first ? "down" : "both" });
    },
  };
}
