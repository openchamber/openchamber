import { useEffect, useMemo, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  isReviewedFile,
  type ReviewedFileFingerprint,
} from '@/lib/reviewedFiles';
import {
  readReviewedFile,
  selectReviewedFilesForScope,
  useReviewedFilesStore,
} from '@/stores/useReviewedFilesStore';

export interface ReviewedFilesLane {
  scopeKey: string | null;
  fingerprints: ReadonlyMap<string, ReviewedFileFingerprint>;
  legacyPaths?: ReadonlyMap<string, string>;
}

export function useReviewedFilesSubscription({
  primary,
  secondary,
  ready,
  pruneMissing,
  onAutoUnreviewed,
}: {
  primary: ReviewedFilesLane;
  secondary?: ReviewedFilesLane;
  ready: boolean;
  pruneMissing: boolean;
  onAutoUnreviewed?: (paths: string[]) => void;
}) {
  const primaryStored = useReviewedFilesStore(selectReviewedFilesForScope(primary.scopeKey));
  const secondaryStored = useReviewedFilesStore(selectReviewedFilesForScope(secondary?.scopeKey ?? null));
  const onAutoUnreviewedRef = useRef(onAutoUnreviewed);
  onAutoUnreviewedRef.current = onAutoUnreviewed;
  const manualUnmarkedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!ready) return;
    const store = useReviewedFilesStore.getState();
    const invalidated: string[] = [];
    if (primary.scopeKey) {
      invalidated.push(...store.reconcileScope(primary.scopeKey, primary.fingerprints, { pruneMissing, legacyPaths: primary.legacyPaths }));
    }
    if (secondary?.scopeKey) {
      invalidated.push(...store.reconcileScope(secondary.scopeKey, secondary.fingerprints, { pruneMissing, legacyPaths: secondary.legacyPaths }));
    }
    if (invalidated.length > 0) {
      onAutoUnreviewedRef.current?.([...new Set(invalidated)]);
    }
  }, [primary.fingerprints, primary.legacyPaths, primary.scopeKey, pruneMissing, ready, secondary?.fingerprints, secondary?.legacyPaths, secondary?.scopeKey]);

  const reviewedPaths = useMemo(() => {
    const next = new Set<string>();
    const allPaths = new Set<string>(primary.fingerprints.keys());
    if (secondary) {
      for (const path of secondary.fingerprints.keys()) allPaths.add(path);
    }
    for (const path of allPaths) {
      const pCurrent = primary.fingerprints.get(path);
      const sCurrent = secondary?.fingerprints.get(path);
      const pStored = readReviewedFile(primaryStored, path);
      const sStored = readReviewedFile(secondaryStored, path);
      const pOk = !pCurrent || (pStored !== undefined && isReviewedFile(path, pStored, pCurrent));
      const sOk = !sCurrent || (sStored !== undefined && isReviewedFile(path, sStored, sCurrent));
      if ((pCurrent || sCurrent) && pOk && sOk) {
        next.add(path);
      }
    }
    return next;
  }, [primary.fingerprints, primaryStored, secondary, secondaryStored]);

  const combinedScopeKey = `${primary.scopeKey ?? ''}\0${secondary?.scopeKey ?? ''}`;
  const prevStateRef = useRef<{ scopeKey: string; reviewed: ReadonlySet<string> }>({
    scopeKey: combinedScopeKey,
    reviewed: reviewedPaths,
  });

  useEffect(() => {
    const prev = prevStateRef.current;
    prevStateRef.current = { scopeKey: combinedScopeKey, reviewed: reviewedPaths };
    if (prev.scopeKey !== combinedScopeKey || !ready) {
      manualUnmarkedRef.current.clear();
      return;
    }
    const autoCleared: string[] = [];
    for (const path of prev.reviewed) {
      if (reviewedPaths.has(path)) continue;
      if (manualUnmarkedRef.current.delete(path)) continue;
      if (primary.fingerprints.has(path) || secondary?.fingerprints.has(path)) {
        autoCleared.push(path);
      }
    }
    if (autoCleared.length > 0) {
      onAutoUnreviewedRef.current?.(autoCleared);
    }
  }, [combinedScopeKey, primary.fingerprints, ready, reviewedPaths, secondary?.fingerprints]);

  const markManualUnmark = (path: string) => {
    manualUnmarkedRef.current.add(path);
  };

  return {
    reviewedPaths,
    markManualUnmark,
  };
}

const NONE_REVIEWED: ReadonlySet<string> = new Set();

export function useReviewedFilesLanes(lanes: ReadonlyArray<ReviewedFilesLane & { scopeKey: string; ready: boolean }>): ReadonlySet<string>[] {
  const stored = useReviewedFilesStore(useShallow((state) => lanes.map((lane) => selectReviewedFilesForScope(lane.scopeKey)(state))));

  useEffect(() => {
    const store = useReviewedFilesStore.getState();
    for (const lane of lanes) {
      if (lane.ready) store.reconcileScope(lane.scopeKey, lane.fingerprints, { pruneMissing: true });
    }
  }, [lanes]);

  return useMemo(() => lanes.map((lane, index) => {
    if (!lane.ready) return NONE_REVIEWED;
    const reviewed = new Set<string>();
    for (const [path, current] of lane.fingerprints) {
      const kept = readReviewedFile(stored[index], path);
      if (kept !== undefined && isReviewedFile(path, kept, current)) reviewed.add(path);
    }
    return reviewed;
  }), [lanes, stored]);
}
