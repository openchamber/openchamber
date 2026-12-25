import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { dispatchToolViewEvent } from "@/lib/openchamberEvents";
import { subscribeNodeToolView } from "@/lib/nodeToolView";
import { useViewedNodePlan } from "@/lib/viewedNodePlan";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { followOpenRequests } from "../../src/app/open-requests";
import { select } from "../../src/state/bind";
import { bridgeI18n } from "../../src/state/i18n-bridge";

const LOCAL = "/work/alpha";
const MACHINE = "/nodes/abcdef012345/srv/beta";
const SESSION = "ses_machine";
const machineEvents = [
  { type: "openchamber:event-stream-ready", properties: {} },
  { type: "openchamber:file-open-request", properties: { path: "/srv/beta/other.md", sessionId: "ses_other", directory: "/srv/beta" } },
  { type: "openchamber:file-open-request", properties: { path: "/srv/beta/report.md", sessionId: SESSION, directory: "/srv/beta" } },
  { type: "openchamber:plan-open-request", properties: { projectId: "p", planId: "plan", title: "Machine plan", directory: "/srv/beta", sessionId: SESSION, grant: "g1" } },
  { type: "openchamber:browser-control-request", properties: { requestId: "machine-page", action: "browser.open", parameters: { url: "http://localhost:3000/" }, context: { directory: "/srv/beta", sessionId: SESSION } } },
];

const answers = signal<string[]>([]);
const json = (body: string) => new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
globalThis.fetch = async (input, init) => {
  const request = input instanceof Request ? input : null;
  const url = request?.url ?? String(input);
  if (url.includes("/tool-events")) {
    const lines = machineEvents.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("");
    const body = new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode(lines)) });
    return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
  }
  if (url.includes("/tool-plan")) return json(JSON.stringify({ raw: "# Machine plan" }));
  if (url.includes("/browser-control/claim")) return json(JSON.stringify({ granted: true }));
  if (url.includes("/browser-control/result")) {
    const { requestId, ok, error } = JSON.parse(request ? await request.text() : String(init?.body));
    answers.update((list) => [...list, `${requestId} ${ok ? "opened" : error}`]);
  }
  return json("{}");
};

const ask = (event: Parameters<typeof dispatchToolViewEvent>[0]) => () => dispatchToolViewEvent(event);

function App() {
  bridgeI18n();
  useProjectsStore.setState({ projects: [{ id: "alpha", path: LOCAL, label: "Alpha" }], activeProjectId: "alpha" });
  followOpenRequests(() => LOCAL, { panelPage: host.params.page === "panel" });
  const panels = select(useUIStore, (state) => state.contextPanelByDirectory);
  const plan = select(useViewedNodePlan, (state) => state.plan);
  const tabs = () => Object.entries(panels()).flatMap(([directory, panel]) => panel.tabs.map((tab) => `${directory} ${tab.mode} ${tab.targetPath ?? "-"}`));
  const openMachineSession = () => {
    useSessionUIStore.setState({ currentSessionId: SESSION, currentSessionDirectory: MACHINE });
    subscribeNodeToolView();
  };
  return (
    <View class="h-[400px] w-[800px]">
      <View testID="file" class="h-6 w-20" onPress={ask({ type: "openchamber:file-open-request", properties: { path: `${LOCAL}/notes.md`, directory: null, sessionId: null } })} />
      <View testID="page" class="h-6 w-20" onPress={ask({ type: "openchamber:browser-control-request", properties: { requestId: "page", action: "browser.open", parameters: { url: "http://localhost:3000/" }, context: { directory: LOCAL, sessionId: "ses_1" } } })} />
      <View testID="machine" class="h-6 w-20" onPress={openMachineSession} />
      {tabs().map((tab) => <Text>{`tab:${tab}`}</Text>)}
      <Text>{`tabs:${tabs().length}`}</Text>
      <Text>{`plan:${plan()?.raw ?? "none"}`}</Text>
      {answers().map((answer) => <Text>{`answer:${answer}`}</Text>)}
    </View>
  );
}

mount(App);
