import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { effect, host, mount, signal, Text, untracked, View, windowSize } from "nsh";

import type { MobileAppActions } from "@/apps/MobileAppScope";
import { resolveProjectContextId } from "@/lib/projectContextApi";
import { workflowRunSchema } from "@/lib/workflows/model";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import type { Session } from "@/lib/opencode/model";
import { useGitStore } from "@/stores/useGitStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectContextStore } from "@/stores/useProjectContextStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";

import type { SessionRecord } from "../../src/app/chat/work-status-sections";
import { MobileWorkspaceStatus } from "../../src/app/mobile-shell/workspace-status";
import { select } from "../../src/state/bind";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { MobileAppScope } from "../../src/ui/mobile-app-scope";

const DIRECTORY = "/work/alpha";
const SESSION = "ses_status";
installScreenProviders(DIRECTORY);

const PROJECT = { id: "alpha", path: DIRECTORY };
const RUN = workflowRunSchema.parse({
  id: "wfr_1", version: 2, parentSessionId: SESSION, directory: DIRECTORY, name: "Review run", description: "Reviews the change", state: "running",
  attempt: 1, createdAt: 1_000, startedAt: 1_000, currentPhase: null, phases: [], agents: [], logs: [],
});
const planOf = (id: string, sessionId: string) => ({
  id, file: `${id}.md`, title: `Plan ${id}`, createdAt: 1_000, pinned: false, source: "personal", session: { sessionId, linkedAt: 1_000 }, progress: { done: 1, total: 2 },
});
const sessionAt = (updated: number): Session => ({
  id: SESSION, projectID: "alpha", directory: DIRECTORY, title: "Status", cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1_000, updated },
  metadata: { openchamber: { linked_issues: [{ id: "acme/app#7", number: 7, title: "Own one", url: "https://github.com/acme/app/issues/7", kind: "issue", linkedAt: 1 }] } },
});
const update = (updated: number) => useGlobalSessionsStore.getState().upsertSessions([sessionAt(updated)]);

const REPLY = {
  id: "msg_reply", sessionID: SESSION, role: "assistant", providerID: "anthropic", modelID: "claude",
  time: { created: 1_000, completed: 61_000 }, cost: 0.25,
  tokens: { input: 1_000, output: 200, reasoning: 0, cache: { read: 1_000, write: 0 } },
};
const skillCall = (id: string, metadata: Record<string, string>) => ({
  id: `prt_${id}`, sessionID: SESSION, messageID: REPLY.id, type: "tool", callID: `call_${id}`, tool: "skill",
  state: { status: "completed", input: { id }, output: "", title: id, metadata, time: { start: 1_000, end: 2_000 } },
});
const SKILLS = [skillCall("on-disk", { name: "on-disk", directory: "/work/alpha/skills/on-disk" }), skillCall("built-in", { name: "built-in" })];
// SAFETY: the sections read only the fields above; the rest of a message stays out of the fixture.
const RECORDS: SessionRecord[] = [{ info: REPLY as never, parts: SKILLS as never }];
const pins = signal<string[]>([]);
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const { pathname } = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
  if (pathname !== "/api/session-knowledge/pin") return nativeFetch(input, init);
  const { kind, id, pinned } = JSON.parse(String(init?.body));
  pins.update((asked) => [...asked, `${kind} ${id} ${pinned}`]);
  if (id === "refused") return new Response("{}", { status: 500 });
  return new Response(JSON.stringify({ pins: { notes: [], plans: [] } }), { status: 200, headers: { "Content-Type": "application/json" } });
};

function App() {
  bridgePackagesUi();
  const log = signal<string[]>([]);
  const note = (line: string) => log.update((lines) => [...lines, line]);
  const visible = signal(true);
  const settings = select(useUIStore, (state) => (state.isSettingsDialogOpen ? state.settingsPage : "closed"));
  useUIStore.setState({
    isMobile: true, agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true, workStatusExpandedSections: { "context-sources": true },
  });
  useWorkflowRunsStore.setState({ load: async () => undefined, bySession: { [SESSION]: { status: "ready", runs: [RUN] } } });
  useProjectsStore.setState({ projects: [PROJECT] });
  // SAFETY: the linked plans read only the plans; the rest of the project's context stays out of the fixture.
  useProjectContextStore.setState({
    load: async () => undefined,
    entries: { [resolveProjectContextId(PROJECT)]: { notes: [], todos: [], plans: [planOf("own", SESSION), planOf("other", "ses_other")] } } as never,
  });
  if (host.params.linked === "1") {
    update(1_000);
    const first = untracked(windowSize).height;
    effect(() => {
      if (windowSize().height === first) return;
      untracked(() => {
        update(2_000);
        useProjectContextStore.setState((state) => ({ entries: structuredClone(state.entries) }));
        const { bySession } = useWorkflowRunsStore.getState();
        useWorkflowRunsStore.setState({ bySession: { ...bySession, [SESSION]: { status: "ready", runs: [{ ...RUN, attempt: 2 }, { ...RUN, id: "wfr_2", name: "Second run" }] } } });
        note("updated");
      });
    });
  }
  useGlobalSessionStatusStore.setState({ activeSessionIds: new Set() });
  // SAFETY: the Project section reads only this status; the rest of the directory's Git state stays out of the fixture.
  useGitStore.setState({
    directories: new Map([[DIRECTORY, {
      status: { current: "main", tracking: null, ahead: 0, behind: 0, isClean: false, files: [{ path: "a.ts", index: " ", working_dir: "M" }] },
    }]]) as never,
  });
  const actions: MobileAppActions = {
    showChat: () => note("chat"), openChanges: () => note("changes"), openFiles: () => note("files"),
    openSourceBoard: () => note("board"), openPlan: ({ id }) => note(`plan ${id}`), openReceivedPage: () => note("page"),
  };
  return (
    <View class="h-[800px] w-[390px]">
      <Text>{`log:${log().join("|")}`}</Text>
      <Text>{`pins:${pins().join("|")}`}</Text>
      <Text>{`settings:${settings()}`}</Text>
      <View testID="toggle" role="button" accessibilityLabel="toggle" onPress={() => visible.update((shown) => !shown)}><Text>toggle</Text></View>
      <MobileAppScope actions={actions}>
        <MobileWorkspaceStatus
          testID="status" sessionId={SESSION} directory={DIRECTORY} visible={visible()} onLeave={() => note("leave")}
          sectionsDialogOpen={false} onSectionsDialogOpenChange={() => undefined}
          sources={{
            messages: async () => { note("messages"); return RECORDS; },
            session: async () => ({ cost: 0.25 }),
            knowledge: async () => ({
              notes: [{ id: "kept", body: "Kept note" }, { id: "refused", body: "Refused note" }], plans: [{ id: "own", title: "Plan own" }], memory: { global: 0, project: 0 },
            }),
            git: () => undefined,
          }}
        />
      </MobileAppScope>
    </View>
  );
}

mount(App);
