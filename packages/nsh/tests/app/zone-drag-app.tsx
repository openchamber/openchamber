import { cleanup, host, mount, signal, Text, View } from "nsh";

import { zoneOfMode } from "@/lib/workspace/zones";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import "../../src/host/install";
import { select } from "../../src/state/bind";
import { ContextPanel } from "../../src/ui/context-panel";
import { ContextPanelRail } from "../../src/ui/context-panel-rail";
import { createZoneDragSurface, ZoneDragContext } from "../../src/ui/zone-drag";
import { ZoneDropOverlay } from "../../src/ui/zone-drop-overlay";

const layoutDirection = host.params.rtl === "true" ? "rtl" : "ltr";

const key = normalizeContextPanelDirectoryKey("/repo");
const surface = host.params.surface === "notes" ? "notes" : "git";
useUIStore.setState({ contextPanelByDirectory: {}, contextSurfaceZones: surface === "notes" ? { git: "left" } : {} });
useUIStore.getState().openContextSurface(key, surface);
const railKey = signal(key);

function App() {
  const panelOpen = signal(true);
  cleanup(host.on("close-panel", () => panelOpen.set(false)));
  const zoneDrag = createZoneDragSurface({ centre: false, layoutDirection });
  const placement = select(useUIStore, (state) => state.contextSurfaceZones);
  const order = select(useUIStore, (state) => state.contextRailOrder);
  const panel = select(useUIStore, (state) => state.contextPanelByDirectory[key]);
  const panels = select(useUIStore, (state) => state.contextPanelByDirectory);
  return (
    <ZoneDragContext.Provider value={zoneDrag}>
      <View class="h-[700px] w-[1200px] bg-background" style={{ direction: layoutDirection }}>
        <Text testID="git-zone">{`git ${zoneOfMode(placement(), "git")}`}</Text>
        <Text testID="order">{`order ${order().join(" ")}`}</Text>
        <Text>{`tabs ${Object.entries(panels()).map(([directory, entry]) => `${directory}:${entry.tabs.map((tab) => tab.mode).join("+")}`).join(" ")}`}</Text>
        <View testID="other-session" onPress={() => railKey.set(normalizeContextPanelDirectoryKey("/other"))}><Text>Other session</Text></View>
        <View class="min-h-0 flex-1 flex-row">
          <View ref={zoneDrag.setRow} class="min-w-0 flex-1 flex-row">
            <View ref={zoneDrag.setChat} testID="chat" class="min-w-0 flex-1" />
            <ContextPanel testID="panel" layoutDirection={layoutDirection} zone="right" open={panelOpen()} retainedContent={surface === "notes" ? <View /> : undefined} availableSize={1150} size={400} activeTab={panel()?.tabs[0]} tabs={[]} directoryKey={key} onClose={() => useUIStore.getState().closeContextZone(key, "right")}
              onCardRef={(ref) => zoneDrag.setCard("right", ref)}
              onHeaderDragOut={() => {
                const gesture = zoneDrag.start({ mode: "git", label: "Changes", from: "right" }, () => true);
                return { move: gesture.move, finish: () => gesture.finish(key), cancel: gesture.cancel };
              }} />
          </View>
          <ContextPanelRail testID="rail" directoryKey={railKey()} contextSurfaceZones={placement()} panelState={panel()} railOrder={order()}
            onReorder={(next) => useUIStore.getState().setContextRailOrder(next)} />
        </View>
        <ZoneDropOverlay testID="drop" drag={zoneDrag.overlay.drag} hovered={zoneDrag.overlay.hovered} pointer={zoneDrag.overlay.pointer} />
      </View>
    </ZoneDragContext.Provider>
  );
}

mount(App);
