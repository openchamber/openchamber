import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createWorkStatusCard } from "../../src/app/chat/work-status-card";
import { NATIVE_WORK_STATUS_SOURCES } from "../../src/app/chat/work-status-sections";
import { ContextPanelScreen } from "../../src/app/context-panel";
import { deferredContextPanels } from "../../src/app/deferred-context-panels";
import { AppShell } from "../../src/app/shell";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { DIRECTORY, SESSION_A } from "./shell-keys";

bridgeI18n();
bridgeRuntimeAPIs();
bridgeSync({ directory: () => DIRECTORY, sessions: () => ({ entries: [] }), live: () => ({ loaded: true, items: [] }), load: async () => {} });

const key = normalizeContextPanelDirectoryKey(DIRECTORY);
useSessionUIStore.setState({ currentSessionId: SESSION_A, currentSessionDirectory: DIRECTORY });
useUIStore.setState({
  isSidebarOpen: false, isMobile: false, workStatusPanelEnabled: host.params.card !== "off",
  contextPanelByDirectory: {}, contextSurfaceZones: { git: "right", terminal: "bottom", notes: "left" }, contextZoneSizes: { right: 500, left: 640, bottom: 260 },
});
if (host.params.sizes) useUIStore.setState({ contextZoneSizes: JSON.parse(host.params.sizes) });
for (const mode of (host.params.open ?? "").split(",")) {
  if (mode === "git" || mode === "terminal" || mode === "notes") useUIStore.getState().openContextSurface(key, mode);
}

const expanded = host.params.expanded;
if (expanded === "left" || expanded === "right" || expanded === "bottom") useUIStore.getState().toggleContextPanelExpanded(key, expanded);

const knowledgeReads = signal(0);

let arrive: (() => void) | undefined;
let fail: (() => void) | undefined;
const code = new Promise<{ Screen: typeof ContextPanelScreen }>((resolve, reject) => {
  arrive = () => resolve({ Screen: ContextPanelScreen });
  fail = () => reject(new Error("panels did not load"));
});
const needed = signal(true);

function Chat() {
  const card = createWorkStatusCard({
    sessionId: () => SESSION_A, directory: () => DIRECTORY, working: () => false, repositoryEnabled: () => false,
    sources: {
      ...NATIVE_WORK_STATUS_SOURCES,
      knowledge: async () => { knowledgeReads.update((count) => count + 1); return { notes: [], plans: [], memory: { global: 0, project: 0 } }; },
    },
  });
  return <View testID="chat" class="flex-1" onLayout={({ bounds }) => card.measure(bounds.size.width, bounds.size.height)}><Text>Chat</Text></View>;
}

const contextPanels = deferredContextPanels(needed, () => code, ({ Screen }, panel) => (
  <Screen testID={`panel-${panel.zone}`} zone={panel.zone} availableSize={panel.availableSize} detached={panel.detached}
    git={() => <Text>Git</Text>} terminal={() => <Text>Terminal</Text>} />
));

function Button(props: { id: string; onPress: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}><Text>{props.id}</Text></View>;
}

mount(() => (
  <View class="flex-1 flex-col bg-background">
    <View class="flex-row gap-2">
      <Button id="arrive" onPress={() => arrive?.()} />
      <Button id="fail" onPress={() => fail?.()} />
      <Button id="card" onPress={() => useUIStore.setState({ workStatusPanelEnabled: true })} />
      <Text>{`reads:${knowledgeReads()}`}</Text>
      <Button id="usage" onPress={() => useUIStore.setState({ isUsageStatsPageOpen: true })} />
    </View>
    <View class="flex-1"><AppShell testID="shell" center={<Chat />} contextPanels={contextPanels} /></View>
  </View>
));
