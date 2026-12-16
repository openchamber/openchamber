import { useCallback, useMemo, useState, type RefObject } from 'react';

import { useDiffFind, type DiffFindLayout } from '@/components/views/diffFind/useDiffFind';
import { useDiffFindSurface } from '@/components/views/diffFind/useDiffFindSurface';
import type { WalkthroughView } from '@/lib/walkthrough/model';

import { buildFindSources, enumerateFindRuns, UNCOVERED_STOP_ID } from './walkthroughFind';

interface UseWalkthroughFindOptions {
  view: WalkthroughView | null;
  hiddenPaths?: ReadonlySet<string>;
  renderSideBySide: boolean;
  visible: boolean;
  rootRef: RefObject<HTMLElement | null>;
  selectStop: (stopId: string) => void;
  markStopActive: (stopId: string) => void;
}

export interface WalkthroughFindRevealRequest {
  stopId: string;
  runKey: string;
  path: string;
  nonce: number;
}

export const useWalkthroughFind = ({ view, hiddenPaths, renderSideBySide, visible, rootRef, selectStop, markStopActive }: UseWalkthroughFindOptions) => {
  const runs = useMemo(() => (view ? enumerateFindRuns(view) : []), [view]);
  const searchableRuns = useMemo(() => hiddenPaths ? runs.filter((run) => !hiddenPaths.has(run.identity)) : runs, [hiddenPaths, runs]);
  const layout: DiffFindLayout = renderSideBySide ? 'side-by-side' : 'inline';
  const sources = useMemo(() => buildFindSources(searchableRuns, layout), [layout, searchableRuns]);
  const find = useDiffFind({ sources });

  const runByKey = useMemo(() => new Map(runs.map((run) => [run.key, run])), [runs]);
  const [revealRequest, setRevealRequest] = useState<WalkthroughFindRevealRequest | null>(null);
  const reveal = useCallback((match: { filePath: string }, viewerMounted: boolean) => {
    const run = runByKey.get(match.filePath);
    if (!run) return;
    if (!viewerMounted) {
      setRevealRequest((previous) => ({
        stopId: run.stopId,
        runKey: run.key,
        path: run.identity,
        nonce: (previous?.nonce ?? 0) + 1,
      }));
    }
    if (run.stopId === UNCOVERED_STOP_ID) return;
    if (viewerMounted) markStopActive(run.stopId);
    else selectStop(run.stopId);
  }, [markStopActive, runByKey, selectStop]);

  const surface = useDiffFindSurface({ find, visible, rootRef, reveal });
  return { find, revealRequest, ...surface };
};
