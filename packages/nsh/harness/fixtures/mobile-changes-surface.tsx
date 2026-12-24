import { useMobileChangesNavigation } from "@/hooks/useMobileChangesNavigation";
import { host, signal, View } from "nsh";

import { useHook } from "../../src/state/hooks/use-hook";
import { MobileChangesSurface } from "../../src/ui/mobile-changes-surface";
import type { MobileChangesModel } from "../../src/ui/mobile-changes-surface";
import { changesID, changesInputs, fixtureDiff, fixtureHeight, mobileChangesSurfaceStates } from "../../src/ui/mobile-changes-surface.states";
import type { ChangesState } from "../../src/ui/mobile-changes-surface.states";
import { probe } from "../probe";

function ChangesFrame({ state }: { state: ChangesState }) {
  const id = changesID(state);
  const { directory, isGitRepo, status, ...props } = changesInputs(state);
  const reviewed = signal<ReadonlySet<string>>(new Set());
  const loaded = signal(false);
  const record = (name: string, ...args: unknown[]) => probe(`${id}:${name}:${JSON.stringify(args)}`)();
  const navigation = props.initialDiff ? useHook(() => useMobileChangesNavigation({
    ownerKey: props.rootDirectory,
    initialDiff: props.initialDiff,
    visible: !props.closing,
  })) : null;
  const unreviewed = signal(false);
  const refreshes = signal(0);
  const model: MobileChangesModel = {
    isGitRepo, loadingStatus: state.scenario === "checking", status: isGitRepo ? status : null,
    get navigation() {
      if (!navigation) return undefined;
      const { mode, route, changeMode, setRoute, turnFileRequest } = navigation();
      return {
        mode, route, changeMode, setRoute,
        turnPending: turnFileRequest !== null,
        unreviewedOnly: unreviewed(),
        setUnreviewedOnly: unreviewed.set,
      };
    },
    onRetryDiscovery: () => record("discover", props.rootDirectory),
    onActivate: (target) => record("activate", target),
    get commentUnavailablePath() { refreshes(); return undefined; },
    commitBase: {
      commits: [], selectedHash: null, loading: false, error: null,
      onSelect: (commit) => record("commit", commit),
      onRefresh: () => { record("commit-refresh", directory); refreshes.update((count) => count + 1); },
    },
    turn: { files: [], data: new Map(), settled: true, reviewed: new Set(), toggleReview: () => {}, retry: () => {} },
    working: {
      get groups(): NonNullable<MobileChangesModel["working"]>["groups"] {
        return status.files.length ? [{
          id: "working", title: "Changes", entries: status.files, statsScope: "working", actionSymbol: "+", actionAllLabel: "Stage all",
          getActionLabel: (path) => `Stage ${path}`,
          onActionFile: (path) => record("stage", directory, path),
          onActionAll: (paths) => record("stage-all", directory, paths),
          onViewDiff: (path) => record("open", directory, path),
          onRevertFile: (path) => record("revert", directory, path),
          showRevertActions: true,
          repository: directory,
        }] : [];
      },
      panel: { diffStats: status.diffStats, revertingPaths: new Set(), onRevertAll: () => record("revert-all", directory) },
      detail: () => ({ diff: loaded() ? fixtureDiff : null }),
      readDiff: async (entry) => {
        record("read", entry.repository, entry.path, entry.section);
        loaded.set(true);
      },
      isReviewed: (entry) => reviewed().has(entry.path),
      toggleReviewed: (entry) => {
        record("review", entry.repository, entry.path);
        reviewed.set(new Set([...reviewed(), entry.path]));
      },
      filesIn: (target) => target === directory ? status.files : [],
    },
  };
  return (
    <View testID={`${id}-frame`} style={{ width: state.width, height: fixtureHeight, direction: state.direction ?? "ltr" }}>
      <MobileChangesSurface {...props} testID={id} model={model} onClose={() => record("close")} />
    </View>
  );
}

export function MobileChangesSurfaceFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileChangesSurfaceStates.filter((state) => !host.params.only || host.params.only === state.scenario).map((state) => <ChangesFrame state={state} />)}
    </View>
  );
}
