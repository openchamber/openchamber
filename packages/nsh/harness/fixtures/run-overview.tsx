import { host, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { RunOverview } from "../../src/ui/run-overview";
import type { RunOverviewData } from "../../src/ui/run-overview";
import { MISSING_RUN_KEY, RUN, RUN_FRAME, RUN_KEY, RUN_PROMPT, RUN_SESSIONS } from "../../src/ui/run-overview.states";
import { probe } from "../probe";

const data = (key: string): RunOverviewData => ({
  run: key === RUN_KEY ? RUN : null,
  sessionById: new Map(RUN_SESSIONS.map((session) => [session.id, session])),
  activeSessionIds: new Set(["lane-c"]),
  blockingOf: () => null,
  summaries: new Map(),
  variantPrompts: new Map([["A", RUN_PROMPT]]),
  worktreeOf: (sessionId) => `/repo/.worktrees/${sessionId}`,
  unread: () => false,
  variantLabel: () => "A",
  fusionMode: () => "code",
  autoFusionHere: false,
  autoFusionModelName: null,
  defaultJudge: { providerID: "anthropic", modelID: "claude-sonnet", instanceId: "judge" },
  spaceTarget: { requestId: null, directory: "/repo" },
  refuseModel: () => false,
  keep: async (sessionId) => {
    probe(`run:keep:${sessionId}`)();
    return { keptSessionId: sessionId, archivedIds: [], inUseIds: [], failures: [] };
  },
  fuse: async (sources) => probe(`run:fuse:${sources.join(",")}`)(),
  isNoOutputsError: () => false,
  addLane: async (model) => probe(`run:add:${model.modelID}`)(),
  rename: async (title) => {
    probe(`run:rename:${title}`)();
    return [];
  },
  detach: async (sessionId) => probe(`run:detach:${sessionId}`)(),
  archiveMember: async (sessionId) => {
    probe(`run:archive-member:${sessionId}`)();
    return { failedIds: [] };
  },
  archive: async () => {
    probe("run:archive")();
    return { failedIds: [] };
  },
});

export function RunOverviewFixture() {
  useUIStore.setState({ runOverviewKey: host.params.behavior === "true" ? RUN_KEY : MISSING_RUN_KEY });
  return (
    <View testID="fixture" class="relative bg-background" style={RUN_FRAME}>
      <RunOverview testID="run-overview" data={data} />
    </View>
  );
}
