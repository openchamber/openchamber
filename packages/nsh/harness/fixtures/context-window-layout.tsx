import { host, signal, View } from "nsh";
import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { select } from "../../src/state/bind";
import { ContextWindowLayout } from "../../src/ui/context-window-layout";
import { contextWindowState } from "../../src/ui/context-window-layout.states";
import { probe } from "../probe";

export function ContextWindowLayoutFixture() {
  const state = contextWindowState(String(host.params.state ?? ""));
  const ready = signal(!state.locale);
  const directoryKey = normalizeContextPanelDirectoryKey(state.directory ?? "");
  const panel = select(useUIStore, (ui) => ui.contextPanelByDirectory[directoryKey]);
  const zones = select(useUIStore, (ui) => ui.contextSurfaceZones);
  const ui = useUIStore.getState();
  ui.moveContextSurfaceToZone("file", state.sideOpen ? "left" : "bottom");
  if (state.centerOpen || state.sideOpen) ui.openContextPanelTab(directoryKey, { mode: "file" });
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start bg-background" style={{ width: state.width, height: 470, direction: state.locale ? "rtl" : "ltr" }}>
      {ready() ? (
        <ContextWindowLayout
          testID="context-window"
          effectiveDirectory={state.directory}
          followedSessionTitle={state.title}
          desktop={state.platform ? { macosMajor: state.macosMajor, framelessControlsSide: state.side } : undefined}
          rail={{
            testID: "context-window-rail", directoryKey, panelState: panel(), contextSurfaceZones: zones(), onReturnToOwner: probe("return-to-chat"),
            onOpenSurface: (directory: string, mode: Parameters<typeof ui.openContextPanelTab>[1]["mode"]) => ui.openContextPanelTab(directory, { mode }),
          }}
          connectWindow={() => { probe("window-connected")(); }}
        />
      ) : null}
    </View>
  );
}
