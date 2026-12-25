import { computed, effect, platform, signal, untracked } from "nsh";
import { useContext } from "react";

import { useOpenTrackerItem } from "@/components/sourceBoard/openTrackerItem";
import { useSessionProjectLabel } from "@/components/session/useSessionProjectLabel";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useNestedGitDirectory } from "@/hooks/useNestedGitDirectory";
import { useWorktreeBootstrapPending } from "@/hooks/useWorktreeBootstrapPending";
import type { GitAPI } from "@/lib/api/types";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { useNodeMark } from "@/lib/locations/nodes-store";
import { useDraftRemoteTarget } from "@/lib/locations/useDraftRemoteTarget";
import { normalizePath } from "@/lib/pathNormalization";
import { sessionEvents } from "@/lib/sessionEvents";
import { useSourceControlProvider } from "@/lib/source-control/providers/registry";
import { panelContentDirectory } from "@/lib/spaces/space-creation-requests";
import { useSpaceNameOf } from "@/lib/spaces/space-mark";
import { useFreshestSourceControlVisualSummaryForBranch } from "@/stores/useGitHubPrStatusStore";
import { useGitStore } from "@/stores/useGitStore";
import { useUIStore } from "@/stores/useUIStore";

import { memo, select, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { WorkStatusSectionListProps } from "../../ui/work-status-section-list";
import type { WorkStatusSectionScope } from "./work-status-sections";

type PrimaryInputs = NonNullable<NonNullable<WorkStatusSectionListProps["sections"]>["primary"]>;
export type WorkStatusRepository = Pick<PrimaryInputs,
  "draftSpace" | "gitDirectory" | "gitStatus" | "statusPending" | "spaceName" | "machineMark" | "projectLabel" | "prSummary" | "prDescriptor" | "openTrackerItem"
>;

export function createWorkStatusRepository(
  scope: WorkStatusSectionScope,
  source: (runtimeGit: GitAPI | undefined) => GitAPI | undefined,
): WorkStatusRepository {
  const runtime = useHook(() => useContext(RuntimeAPIContext));
  const git = () => source(runtime()?.git);
  const enabled = memo(() => scope.repositoryEnabled?.() ?? true);
  const hiddenSections = select(useUIStore, (state) => (platform.idiom === "phone" ? state.mobileWorkStatusHiddenSections : state.workStatusHiddenSections));
  const shown = memo(() => enabled() && scope.visible() && !hiddenSections().includes("repository"));

  const draftSpace = useHook(() => useDraftRemoteTarget());
  const root = memo(() => (scope.sessionId() ? scope.directory() : panelContentDirectory(draftSpace(), scope.directory())));
  const hasRuntime = memo(() => runtime() !== null);
  const nested = computed(() => (hasRuntime()
    ? useHook(() => useNestedGitDirectory(root(), { enabled: shown() }).gitDirectory)
    : root));
  const gitDirectory = memo(() => nested()());
  const gitStatus = memo(() => {
    const directory = gitDirectory();
    return directory ? track(useGitStore).directories.get(directory)?.status ?? null : null;
  });

  effect(() => {
    const directory = gitDirectory();
    const api = git();
    if (!directory || !api || !enabled()) return;
    void scope.working();
    const own = root();
    untracked(() => {
      const { fetchStatus } = useGitStore.getState();
      void fetchStatus(directory, api, { silent: true });
      if (own && own !== directory) void fetchStatus(own, api, { silent: true });
    });
  });

  const settingUp = useHook(() => useWorktreeBootstrapPending(gitDirectory()));
  const staleSetup = signal<string | null>(null);
  effect(() => {
    const directory = gitDirectory();
    const api = git();
    if (!directory || !api || !shown()) return;
    if (settingUp()) {
      staleSetup.set(directory);
      return;
    }
    if (staleSetup() !== directory) {
      untracked(() => void useGitStore.getState().ensureStatus(directory, api));
      return;
    }
    let cancelled = false;
    void untracked(() => useGitStore.getState().fetchStatus(directory, api, { force: true, silent: true, throwOnError: true }))
      .then(() => { if (!cancelled) staleSetup.set(null); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  });
  effect(() => {
    const directory = gitDirectory();
    const api = git();
    if (!directory || !api || !shown()) return;
    return sessionEvents.onGitRefreshHint((hint) => {
      if (normalizePath(hint.directory) !== normalizePath(directory)) return;
      const store = useGitStore.getState();
      if (hint.paths?.length) store.clearDiffCache(directory, hint.paths);
      void store.fetchStatus(directory, api, { silent: true });
    });
  });

  const projectLabel = useHook(() => useSessionProjectLabel(scope.sessionId(), scope.directory()));
  const spaceName = useHook(() => useSpaceNameOf(scope.directory()));
  const machineMark = useHook(() => useNodeMark(nodeIdOfLocation(scope.directory())));
  const branch = memo(() => gitStatus()?.current?.trim() || null);
  const prSummary = useHook(() => useFreshestSourceControlVisualSummaryForBranch(gitDirectory(), branch()));
  const prDescriptor = useHook(() => useSourceControlProvider(prSummary()?.provider));
  const opener = useHook(() => useOpenTrackerItem());
  const openTrackerItem = (url: string, directory: string) => { void opener()(url, directory); };

  return {
    get draftSpace() { return draftSpace() ?? undefined; },
    get gitDirectory() { return gitDirectory(); },
    get gitStatus() { return gitStatus(); },
    get statusPending() { return settingUp() || (staleSetup() !== null && staleSetup() === gitDirectory()); },
    get spaceName() { return spaceName(); },
    get machineMark() { return machineMark(); },
    get projectLabel() { return projectLabel() ?? undefined; },
    get prSummary() { return prSummary(); },
    get prDescriptor() { return prDescriptor(); },
    openTrackerItem,
  };
}
