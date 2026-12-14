import { host, signal, View } from "nsh";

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
  let openDiff = (_directory: string, _path: string, _staged: boolean) => {};
  const record = (name: string, ...args: unknown[]) => probe(`${id}:${name}:${JSON.stringify(args)}`)();
  const model: MobileChangesModel = {
    isGitRepo, loadingStatus: state.scenario === "checking", status: isGitRepo ? status : null,
    onModeChange: (mode) => record("mode", mode),
    onRetryDiscovery: () => record("discover", props.rootDirectory),
    onActivate: (target) => record("activate", target),
    commitBase: { commits: [], selectedHash: null, loading: false, error: null, onSelect: (commit) => record("commit", commit), onRefresh: () => record("commit-refresh", directory) },
    turn: { files: [], data: new Map(), settled: true, reviewed: new Set(), toggleReview: () => {}, retry: () => {} },
    working: {
      get groups(): NonNullable<MobileChangesModel["working"]>["groups"] {
        return status.files.length ? [{
          id: "working", title: "Changes", entries: status.files, statsScope: "working", actionSymbol: "+", actionAllLabel: "Stage all",
          getActionLabel: (path) => `Stage ${path}`,
          onActionFile: (path) => record("stage", directory, path),
          onActionAll: (paths) => record("stage-all", directory, paths),
          onViewDiff: (path) => openDiff(directory, path, false),
          onRevertFile: (path) => record("revert", directory, path),
          showRevertActions: true,
          repository: directory,
        }] : [];
      },
      shownGroups: (onlyUnreviewed) => {
        const groups = model.working?.groups ?? [];
        return onlyUnreviewed ? groups.map((group) => ({ ...group, entries: group.entries.filter((file) => !reviewed().has(file.path)) })).filter((group) => group.entries.length) : groups;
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
        return null;
      },
      filesIn: (target) => target === directory ? status.files : [],
      onOpenDiffChange: (callback) => {
        openDiff = callback;
        return () => { openDiff = () => {}; };
      },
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
