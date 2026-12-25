import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { host, mount, signal, Text, View } from "nsh";
import { Transcript } from "openchamber-native";

import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { workflowRunSchema } from "@/lib/workflows/model";
import { useTrackedItemsStore } from "@/stores/useTrackedItemsStore";
import { useUIStore } from "@/stores/useUIStore";
import { trackedItemRecordSchema } from "@/lib/trackedItems/model";

import { createWorkStatusLinks } from "../../src/app/chat/work-status-links";
import { createWorkStatusWorkflows } from "../../src/app/chat/work-status-workflows";
import { TranscriptToolDetails } from "../../src/chat/TranscriptToolDetails";

const DIRECTORY = "/work/alpha";
const SESSION = "ses_colours";
const REPO = "https://github.com/acme/app";
installScreenProviders(DIRECTORY);
const github = githubLikeDescriptor();
useSourceControlProviderRegistry.setState({ status: "ready", holdsList: true, ordered: [github], byId: new Map([[github.id, github]]) });

const STATES = ["awaiting-approval", "running", "waiting", "completed", "failed", "stopped", "declined"];
const RUNS = STATES.map((state, index) => workflowRunSchema.parse({
  id: `wfr_${index}`, version: 2, parentSessionId: SESSION, directory: DIRECTORY, name: `run-${state}`, description: "", state,
  attempt: 1, createdAt: 1_000 + index, startedAt: 1_000 + index, currentPhase: "Ask", phases: ["Ask"], agents: [], logs: [],
}));
const link = (kind: "issue" | "pull", number: number) => ({
  id: `acme/app#${number}`, kind, number, title: `Item ${number}`, url: `${REPO}/${kind === "pull" ? "pull" : "issues"}/${number}`, linkedAt: number,
});
const LINKS = [link("issue", 11), link("issue", 12), link("issue", 13), link("pull", 21), link("pull", 22)];
const record = (kind: "issue" | "pull", number: number, state: string) => {
  const parsed = trackedItemRecordSchema.parse({
    key: `github|github.com|${kind}|acme/app#${number}`,
    item: { provider: "github", instance: "github.com", owner: "acme", repo: "app", number, kind },
    state: kind === "issue" ? { owner: "acme", repo: "app", number, title: `Item ${number}`, state } : {
      owner: "acme", repo: "app", number, title: `Item ${number}`, state,
      url: `${REPO}/pull/${number}`, draft: false, base: "main", mergeable: true, mergeableState: "clean", checks: null,
    },
    fetchedAt: Date.now(),
  });
  if (!parsed) throw new Error(`The record of ${kind} ${number} does not parse`);
  return parsed;
};

const input = { action: "workflow.list", parameters: {} };
Object.assign(Transcript, {
  toolState: () => JSON.stringify({ input }),
  copyableToolOutput: () => JSON.stringify({
    schemaVersion: 1, ok: true, action: "workflow.list",
    data: { workflows: [], runs: RUNS.map(({ id, name, state }) => ({ runId: id, name, state })) },
  }),
  hasCopyableToolOutput: () => true,
});

function App() {
  useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
  useWorkflowRunsStore.setState({ load: async () => undefined, bySession: { [SESSION]: { status: "ready", runs: RUNS } } });
  useTrackedItemsStore.getState().apply(getRuntimeKey(), [
    record("issue", 11, "open"), record("issue", 12, "completed"), record("issue", 13, "not_planned"), record("pull", 21, "open"), record("pull", 22, "merged"),
  ]);
  // SAFETY: the links read only the metadata; the rest of the session stays out of the fixture.
  const session = { id: SESSION, metadata: { openchamber: { linked_issues: LINKS } } } as never;
  const id = signal<string | null>(SESSION);
  const workflows = createWorkStatusWorkflows(id, () => undefined);
  const links = createWorkStatusLinks({ sessionId: id, directory: () => DIRECTORY, session: () => session, visible: () => true });
  const described = (look: { icon: string; color?: string } | undefined) => `${look?.icon} ${look?.color ?? "none"}`;
  const lines = () => [
    ...(workflows().runs ?? []).map(({ state }) => (
      `${state}: ${described(workflows().workflowRunLook?.(state))}`
    )),
    `${links().linked?.length} linked, ${links().linkedLooks?.size} known`,
    ...[...links().linkedLooks ?? []].map(([, look]) => `${look.reference}: ${look.color} ${look.status}`),
  ];
  return () => (
    <View class="h-[800px] w-[700px]">
      {host.params.part === "tool" ? (
        <TranscriptToolDetails directory={DIRECTORY} sessionId={SESSION}
          row={{ kind: "tool", key: "call", turnId: "turn", depth: 0, partId: "call", tool: "openchamber_workflow", status: "completed", duration: null, target: null, counts: null, hasDiff: false, expandable: true, open: true }} />
      ) : lines().map((line) => <Text>{line}</Text>)}
    </View>
  );
}

mount(App);
