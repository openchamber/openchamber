import { useCallback, useMemo, useState } from "react";

import type { UseDiffFindResult } from "@/components/views/diffFind/useDiffFind";
import { buildFindSources, enumerateFindRuns, UNCOVERED_STOP_ID } from "@/components/views/walkthrough/walkthroughFind";
import type { WalkthroughView } from "@/lib/walkthrough/model";

import { useDiffFindSurface } from "../diffFind/useDiffFindSurface";

type RevealRequest = { stopId: string; runKey: string; path: string; nonce: number };

type WalkthroughFindOptions = {
  view: WalkthroughView | null;
  hiddenPaths?: ReadonlySet<string>;
  renderSideBySide: boolean;
  visible: boolean;
  selectStop: (stopId: string) => void;
  markStopActive: (stopId: string) => void;
  useSearch: (buildSources: () => ReturnType<typeof searchSources>) => UseDiffFindResult;
};

const searchSources = (runs: ReturnType<typeof enumerateFindRuns>, sideBySide: boolean) =>
  buildFindSources(runs, sideBySide ? "side-by-side" : "inline");

export function useWalkthroughFind(options: WalkthroughFindOptions) {
  const { view, hiddenPaths, renderSideBySide, visible, selectStop, markStopActive, useSearch } = options;
  const runs = useMemo(() => (view ? enumerateFindRuns(view) : []), [view]);
  const buildSources = useCallback(
    () => searchSources(hiddenPaths ? runs.filter((run) => !hiddenPaths.has(run.identity)) : runs, renderSideBySide),
    [hiddenPaths, renderSideBySide, runs],
  );
  const find = useSearch(buildSources);

  const runByKey = useMemo(() => new Map(runs.map((run) => [run.key, run])), [runs]);
  const [revealRequest, setRevealRequest] = useState<RevealRequest | null>(null);
  const reveal = useCallback((match: { filePath: string }, viewerMounted: boolean) => {
    const run = runByKey.get(match.filePath);
    if (!run) return;
    if (!viewerMounted) {
      setRevealRequest((previous) => ({ stopId: run.stopId, runKey: run.key, path: run.identity, nonce: (previous?.nonce ?? 0) + 1 }));
    }
    if (run.stopId === UNCOVERED_STOP_ID) return;
    if (viewerMounted) markStopActive(run.stopId);
    else selectStop(run.stopId);
  }, [markStopActive, runByKey, selectStop]);

  const surface = useDiffFindSurface({ find, visible, reveal });
  return { find, revealRequest, ...surface };
}
