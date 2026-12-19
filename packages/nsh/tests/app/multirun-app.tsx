import "../../src/host/install";

import { host, mount, Storage, View } from "nsh";
import { create } from "zustand";

import type { PendingBlockingRequests } from "@/sync/global-blocking-requests";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { MultirunScreen } from "../../src/app/multirun/MultirunScreen";
import type { MultirunModules } from "../../src/app/multirun/MultirunScreen";
import { installScreenProviders } from "./screen-providers";
import { RUN, RUN_FRAME, RUN_KEY, RUN_PROMPT, RUN_SESSIONS } from "../../src/ui/run-overview.states";
import { MULTIRUN_CALLS_KEY } from "./multirun-keys";

// The unadmitted modules are stand-ins that record each call; the admitted stores are packages/ui's own.
const calls: string[] = [];
const record = (line: string) => {
  calls.push(line);
  void Storage.setItem(MULTIRUN_CALLS_KEY, calls.join("\n"));
};

class NoOutputs extends Error {}

const sessionById = new Map(RUN_SESSIONS.map((session) => [session.id, session]));
const activeSessionIds: ReadonlySet<string> = new Set(["lane-c"]);
const statusStore = create(() => ({ activeSessionIds, observedById: new Map(), statusById: new Map() }));
const waiting = host.params.waiting === "true";
const pending: PendingBlockingRequests = {
  directory: "/repo/.worktrees/lane-c",
  permissions: [{ id: "perm-1", sessionID: "lane-c", action: "edit", resources: [], save: [] }],
  forms: [],
  pages: [],
};
const bySession: ReadonlyMap<string, PendingBlockingRequests> = new Map(waiting ? [["lane-c", pending]] : []);
const blockingStore = create(() => ({ bySession }));

const modules: MultirunModules = {
  useMultiRun: (key: string | null) => ({ run: key === RUN_KEY ? RUN : null, sessionById }),
  multiRunVariantLabel: () => "A",
  useLaneSummaries: () => new Map(),
  loadLaneFirstPrompt: async (sessionId: string) => {
    record(`prompt:${sessionId}`);
    return { messageId: "m1", text: RUN_PROMPT, files: [] };
  },
  keepRunMember: async (run: typeof RUN, sessionId: string) => {
    record(`keep:${run.key}:${sessionId}`);
    return { keptSessionId: sessionId, archivedIds: [], inUseIds: [], failures: [] };
  },
  fusionModeFor: () => "code" as const,
  startRunFusion: async (input: { run: typeof RUN; sourceIds: readonly string[]; judge: { providerID: string; modelID: string } }) => {
    record(`fuse:${input.run.key}:${input.sourceIds.join(",")}:${input.judge.providerID}/${input.judge.modelID}`);
    return { sessionId: "fusion", directory: "/repo", mode: "code" as const };
  },
  NoFusionOutputsError: NoOutputs,
  resolveFusionJudge: (selection: { providerID: string; modelID: string; variant?: string; agent?: string }) => ({ ...selection, modelName: selection.modelID }),
  RunAutoFusion: () => null,
  RUN_LAUNCHER_ID: "00000000-0000-4000-8000-000000000000",
  addLaneToRun: async () => "lane-new",
  renameRun: async (run: typeof RUN, title: string) => {
    record(`rename:${run.key}:${title}`);
    return [];
  },
  detachFromRun: async () => undefined,
  archiveRun: async (run: typeof RUN) => {
    record(`archive:${run.key}`);
    return { archivedIds: [...run.memberIds], failedIds: [] };
  },
  traitsOf: () => ({
    ownServer: false, foreignDisk: false, catalog: "host", isolated: false, liveness: "always",
    windowedChildren: true, hostStatusSeed: true, preview: "direct", warming: true,
  }),
  useRemoteCatalogDirectory: () => undefined,
  useSpaceModelOffer: () => null,
  spaceOfferAllows: () => true,
  modelForSpaceOffer: () => null,
  refuseSpaceModel: () => false,
  useGlobalSessionStatusStore: statusStore,
  useGlobalBlockingRequestsStore: blockingStore,
  isSessionUnread: () => false,
};

installScreenProviders(RUN_SESSIONS[0].directory);
useConfigStore.setState({ currentProviderId: "anthropic", currentModelId: "claude-sonnet" });
useUIStore.setState({ runOverviewKey: RUN_KEY });

function App() {
  return (
    <View testID="frame" class="relative bg-background" style={RUN_FRAME}>
      {host.params.modules === "none"
        ? <MultirunScreen testID="multirun" />
        : <MultirunScreen testID="multirun" modules={modules} />}
    </View>
  );
}

mount(App);
