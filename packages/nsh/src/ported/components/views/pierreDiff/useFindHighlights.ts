import { useCallback, useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { DiffFindSide } from "@/lib/diff/diffFind";

type FindMatchSpans = ReadonlyArray<{ lineNumber: number; side: DiffFindSide; spanStart: number; spanLength: number }>;
type FindHighlightTarget = {
  paintFindHighlights(matches: FindMatchSpans, currentIndex: number): void;
  subscribeToRows(listener: () => void): () => void;
};

const NO_MATCHES: FindMatchSpans = [];

export function useFindHighlights(target: FindHighlightTarget | null) {
  const findMatchesRef = useRef<FindMatchSpans>(NO_MATCHES);
  const currentIndexRef = useRef(-1);
  const targetRef = useRef(target);
  targetRef.current = target;

  const applyFindHighlights = useCallback(() => {
    targetRef.current?.paintFindHighlights(findMatchesRef.current, currentIndexRef.current);
  }, []);

  const setFindHighlights = useCallback((matches: FindMatchSpans, currentIndex: number) => {
    findMatchesRef.current = matches;
    currentIndexRef.current = currentIndex;
    applyFindHighlights();
  }, [applyFindHighlights]);

  useEffect(() => {
    applyFindHighlights();
  }, [applyFindHighlights, target]);

  return { findMatchesRef, applyFindHighlights, setFindHighlights };
}

type NativeRowsPassInput = {
  suspended?: boolean;
  target: FindHighlightTarget | null;
  forceUpdate: () => void;
  applyFindHighlights: () => void;
  findMatchesRef: RefObject<FindMatchSpans>;
  diffThemeKey: string;
  fileName: string | undefined;
};

export function useShadowRootPass({
  suspended, target, forceUpdate, applyFindHighlights, findMatchesRef, diffThemeKey, fileName,
}: NativeRowsPassInput): void {
  useEffect(() => {
    if (!target || suspended) return;
    let frame: number | undefined;
    const unsubscribe = target.subscribeToRows(() => {
      if (frame !== undefined) return;
      frame = requestAnimationFrame(() => {
        frame = undefined;
        forceUpdate();
        if (findMatchesRef.current.length) applyFindHighlights();
      });
    });
    return () => {
      unsubscribe();
      if (frame !== undefined) cancelAnimationFrame(frame);
    };
  }, [applyFindHighlights, diffThemeKey, fileName, findMatchesRef, forceUpdate, suspended, target]);
}
