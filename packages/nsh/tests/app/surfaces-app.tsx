import { host, mount, Storage, View } from "nsh";

import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { ReceivedPagesSurface, SubagentsSurface, WorkflowsSurface } from "../../src/app/surfaces";
import { openReceivedPageTab, renameReceivedPageTab } from "../../src/app/surfaces/received-tabs";
import { installScreenProviders } from "./screen-providers";
import { DIRECTORY, DOCUMENTS_KEY, RECEIVED, SESSION, TABS_KEY } from "./surfaces-keys";
installScreenProviders(DIRECTORY);

useSessionUIStore.setState({ currentSessionId: SESSION, currentSessionDirectory: DIRECTORY });
const flags = host.params.workflows !== "off";
useUIStore.setState({ contextPanelByDirectory: {}, agentWorkflowFeatureAvailable: flags, agentWorkflowToolEnabled: flags });

const surface = host.params.surface ?? "workflows";
if (surface === "page") {
  const page = { receivedId: RECEIVED, host: "share.example.test", status: "open", wantsAnswer: true, opened: true, title: "Shared plan", via: "link" };
  let documents = 0;
  globalThis.fetch = async (input) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
    const found = pathname.includes(`/received-pages/${RECEIVED}`);
    if (pathname.endsWith("/document")) void Storage.setItem(DOCUMENTS_KEY, String(documents += 1));
    const body = pathname.endsWith("/document") ? { html: "<p>The plan</p>" } : page;
    return new Response(JSON.stringify(found ? body : {}), { status: found ? 200 : 404, headers: { "Content-Type": "application/json" } });
  };
}
if (surface === "tabs") {
  openReceivedPageTab(DIRECTORY, RECEIVED, "Shared plan");
  renameReceivedPageTab(DIRECTORY, RECEIVED, null);
  renameReceivedPageTab(DIRECTORY, "rcv_missing", "Not open");
  const opened = useUIStore.getState().contextPanelByDirectory[normalizeContextPanelDirectoryKey(DIRECTORY)]?.tabs ?? [];
  const activeAfterOpen = useUIStore.getState().contextPanelByDirectory[normalizeContextPanelDirectoryKey(DIRECTORY)]?.activeTabId ?? null;
  useUIStore.getState().openContextSurface(normalizeContextPanelDirectoryKey(DIRECTORY), "git");
  renameReceivedPageTab(DIRECTORY, RECEIVED, "Renamed plan");
  const panel = useUIStore.getState().contextPanelByDirectory[normalizeContextPanelDirectoryKey(DIRECTORY)];
  const pages = panel?.tabs.filter((tab) => tab.mode === "pages") ?? [];
  const active = panel?.tabs.find((tab) => tab.id === panel.activeTabId);
  void Storage.setItem(TABS_KEY, JSON.stringify({
    afterOpen: opened.map((tab) => `${tab.mode}:${tab.targetPath}:${tab.label}`),
    openedActive: opened.find((tab) => tab.id === activeAfterOpen)?.mode ?? null,
    pages: pages.map((tab) => `${tab.targetPath}:${tab.label}`),
    activeAfterRename: active?.mode ?? null,
  }));
}

mount(() => (
  <View class="h-[800px] w-[720px] bg-background">
    {surface === "workflows" ? <WorkflowsSurface testID="surface" directory={DIRECTORY} /> : null}
    {surface === "subagents" ? <SubagentsSurface testID="surface" directory={DIRECTORY} /> : null}
    {surface === "pages" ? <ReceivedPagesSurface testID="surface" directory={DIRECTORY} /> : null}
    {surface === "page" ? <ReceivedPagesSurface testID="surface" directory={DIRECTORY} receivedId={RECEIVED} /> : null}
  </View>
));
