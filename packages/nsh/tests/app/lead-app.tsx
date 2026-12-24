import "../../src/host/install";

import { host, mount, signal, Storage, View } from "nsh";

import { LEAD_ANSWER_METADATA_KEY } from "@/lib/sessionLead";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { LeadSurface } from "../../src/app/lead/lead-panel";
import { LeadStrip } from "../../src/app/lead/lead-strip";
import { initializeRuntimeEndpoint } from "../../src/state/runtime-switch";
import { installScreenProviders } from "./screen-providers";
import { CALLS_KEY, CHILD, DIGEST, DIRECTION, DIRECTORY, LEAD, NOW, OVERVIEW, QUEUE, TASK } from "./lead-keys";

installScreenProviders(DIRECTORY);
initializeRuntimeEndpoint({ apiBaseUrl: "https://lead.test", runtimeKey: "lead-test" });

const calls: string[] = [];
const call = (entry: string) => {
  calls.push(entry);
  void Storage.setItem(CALLS_KEY, JSON.stringify(calls));
};
const json = <T,>(value: T, status = 200) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
let messagesFail = host.params.messages === "fail";
let failing = host.params.failing === "true";

function control(body: { action: string; input: { key?: string; enabled?: boolean; directionId?: string } }): Response {
  call(`${body.action}${"key" in body.input ? `:${String(body.input.key)}` : ""}${"enabled" in body.input ? `:${String(body.input.enabled)}` : ""}`);
  if (failing && body.action === "lead.overview") return json({}, 500);
  switch (body.action) {
    case "lead.overview": return json("directionId" in body.input ? { direction: DIRECTION } : OVERVIEW);
    case "lead.strategy": return json({ ...OVERVIEW, strategy: { ...OVERVIEW.strategy, enabled: body.input.enabled } });
    case "lead.poolDetails": return json(body.input.key ? TASK : QUEUE);
    case "lead.readBrief": return json({ sessionId: LEAD, brief: "# The brief\n\nKeep it small." });
    default: return json({});
  }
}

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://stand.invalid");
  if (url.pathname.endsWith("/openchamber/control")) return control(JSON.parse(input instanceof Request ? await input.text() : String(init?.body)));
  if (url.pathname.endsWith("/message")) {
    const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
    call(`messages:${decodeURIComponent(`${url.search} ${[...headers].flat().join(" ")}`)}`);
    if (messagesFail) return json({}, 500);
    const type = url.searchParams.get("type");
    if (type === "synthetic") {
      const reply = { answers: [{ id: "q2", at: DIGEST.questions[1]?.at, question: "Answered already?", answer: "Yes" }], suggestions: [] };
      return json({ data: [{ id: "msg_answer", type: "synthetic", text: "The user replied", metadata: { [LEAD_ANSWER_METADATA_KEY]: reply }, time: { created: NOW - 650_000 } }], cursor: {} });
    }
    return json({ data: [{ id: "msg_user", type: "user", text: "go", time: { created: NOW - 800_000 } }], cursor: {} });
  }
  return json({ data: null });
};

host.on("heal", () => { failing = false; messagesFail = false; });
const directory = signal(DIRECTORY);
host.on("move", () => { directory.set("/repo/moved"); });

const session = (id: string, title: string, rest: { parentID?: string; metadata?: { openchamber: { lead?: { at: number; digest: typeof DIGEST } } } }) => ({
  id, title, projectID: "project", directory: DIRECTORY, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: NOW - 900_000, updated: NOW }, ...rest,
});
const sessions = [
  session(LEAD, "Port lead", { metadata: { openchamber: { lead: host.params.lead === "off" ? undefined : { at: NOW, digest: DIGEST } } } }),
  session(CHILD, "Parser agent", { parentID: LEAD }),
];
// SAFETY: the lead's parts read a session's id, title, folder, parent and metadata, all set here.
useGlobalSessionsStore.setState({ activeSessions: sessions as never, entityById: new Map(sessions.map((entry) => [entry.id, entry])) as never });
useSessionUIStore.setState({
  currentSessionId: LEAD, currentSessionDirectory: DIRECTORY,
  setCurrentSession: async (id: string | null) => { call(`open:${String(id)}`); },
});
useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: {}, isMobile: host.params.mobile === "true" });
useUIStore.subscribe((state, previous) => {
  if (state.contextPanelByDirectory === previous.contextPanelByDirectory) return;
  const tab = state.contextPanelByDirectory[normalizeContextPanelDirectoryKey(DIRECTORY)]?.tabs.at(-1);
  call(`panel:${tab?.mode ?? ""}`);
  if (state.contextPanelByDirectory["/repo/moved"]) call("panel-folder:/repo/moved");
});

mount(() => (
  <View class="flex-1 bg-background">
    <LeadStrip testID="strip" sessionId={LEAD} directory={directory()} standalone={host.params.standalone === "true"} />
    {host.params.standalone === "true" ? null : (
      <View class="min-h-0 flex-1"><LeadSurface testID="lead" directory={directory()} /></View>
    )}
  </View>
));
