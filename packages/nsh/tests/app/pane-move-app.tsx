import { cleanup, mount, Scroll, signal, Text, View } from "nsh";
import type { Sessions, SessionsByDirectory } from "openchamber-native";

import type { ContextZone } from "@/lib/workspace/zones";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import "../../src/host/install";
import { ContextPanelScreen } from "../../src/app/context-panel";
import { createKeptPanes, KeptPanesContext, KeptPanesOwner } from "../../src/app/context-panel/kept-panes";
import { RegisterCloseTabContext } from "../../src/host/close-tab-place";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { Button } from "../../src/ui/button";
import { ContextPanelHeaderToolbar } from "../../src/ui/context-panel-header-slot";
import { Input } from "../../src/ui/input/input";
import { DIRECTORY, SESSION } from "./context-panel-keys";

bridgeI18n();
bridgeRuntimeAPIs();
bridgeSync({ sessions: signal<SessionsByDirectory>({ entries: [] }), live: signal<Sessions>({ items: [], loaded: true }), load: async () => undefined, directory: () => DIRECTORY });
// SAFETY: the panel reads only id, title and directory of a session; the rest of Session stays out of the fixture.
useGlobalSessionsStore.setState({ activeSessions: [{ id: SESSION, title: "Chat", directory: DIRECTORY, time: { created: 1, updated: 1 } }] as never, archivedSessions: [] });
useSessionUIStore.setState({ currentSessionId: SESSION, currentSessionDirectory: DIRECTORY });
const key = normalizeContextPanelDirectoryKey(DIRECTORY);
const ui = () => useUIStore.getState();
useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: { git: "left" }, layoutAnimations: false });
ui().openContextSurface(key, "git");
ui().openContextSurface(key, "terminal");

const made = signal(0);
const gone = signal(0);
const top = signal(0);
const closed = signal(0);

function Pane() {
  made.update((count) => count + 1);
  cleanup(() => gone.update((count) => count + 1));
  cleanup(RegisterCloseTabContext()(() => closed.update((count) => count + 1)));
  const text = signal("");
  return (
    <View testID="pane" class="min-h-0 flex-1">
      <ContextPanelHeaderToolbar><Text testID="toolbar">Pane toolbar</Text></ContextPanelHeaderToolbar>
      <Input testID="field" label="Message" value={text()} onChange={text.set} />
      <Scroll testID="scroll" class="min-h-0 flex-1" onScroll={({ offset }) => top.set(Math.round(offset.y))}>
        {Array.from({ length: 60 }, (_, index) => <Text class="h-5">{`Row ${index}`}</Text>)}
      </Scroll>
    </View>
  );
}

const zone = (name: ContextZone) => (
  <ContextPanelScreen testID={`panel-${name}`} zone={name} availableSize={name === "bottom" ? 700 : 1200} git={<Text testID="git">Git body</Text>} terminal={() => <Pane />} />
);
const panes = createKeptPanes();

mount(() => (
  <KeptPanesContext.Provider value={panes}>
    <KeptPanesOwner panes={panes} />
    <View class="h-[760px] w-[1200px] bg-background">
      <View class="flex-row gap-1">
        <Button testID="move-left" label="Move left" onPress={() => ui().moveContextSurfaceToZone("terminal", "left")} />
        <Button testID="move-bottom" label="Move down" onPress={() => ui().moveContextSurfaceToZone("terminal", "bottom")} />
        <Button testID="move-right" label="Move right" onPress={() => ui().moveContextSurfaceToZone("terminal", "right")} />
        <Button testID="show-git" label="Git" onPress={() => ui().openContextSurface(key, "git")} />
        <Button testID="close-tab" label="Close tab" onPress={() => window.dispatchEvent(new Event("openchamber:close-tab"))} />
        <Button testID="close" label="Close" onPress={() => ui().closeContextZone(key, "right")} />
        <Text>{`made ${made()} gone ${gone()} top ${top()} closed ${closed()}`}</Text>
      </View>
      <View class="min-h-0 flex-1 flex-row">
        {zone("left")}
        <View class="min-h-0 min-w-0 flex-1 flex-col"><View class="min-h-0 flex-1" />{zone("bottom")}</View>
        {zone("right")}
      </View>
    </View>
  </KeptPanesContext.Provider>
));
