import { cleanup, host, platform, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../src/lib/i18n";
import { TerminalView } from "../../src/ui/terminal-view";
import { TERMINAL_VIEW_ID, terminalViewState } from "../../src/ui/terminal-view.states";
import { TabDragOutContext } from "../../src/ui/zone-drag";
import { probe } from "../probe";

export function TerminalViewFixture() {
  const state = terminalViewState(String(host.params.state ?? host.params.unit ?? ""));
  const model = state.failure === undefined
    ? state.model
    : { ...state.model, connectionError: t("terminalView.error.connectionFailed", { message: state.failure }) };
  useUIStore.setState({ showTerminalQuickKeysOnDesktop: state.quickKeys === true });
  const inZone = host.params.zone === "true";
  if (inZone) {
    const { contextSurfaceZones, moveContextSurfaceToZone } = useUIStore.getState();
    cleanup(() => useUIStore.setState({ contextSurfaceZones, moveContextSurfaceToZone }));
    useUIStore.setState({ contextSurfaceZones: {}, moveContextSurfaceToZone: (mode, zone) => probe(`move:${mode}:${zone}`)() });
  }
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="w-[720px] h-[480px] bg-background text-foreground antialiased">
      <TabDragOutContext.Provider value={inZone ? () => null : null}>
        <TerminalView
          testID={TERMINAL_VIEW_ID}
          visible
          inContextWindow={host.params.contextWindow === "true"}
          directory={model.directory}
          model={model}
          device={state.touch ? { isTouchTerminal: true, hasTouchOnlyPointer: false, touchInput: true } : undefined}
          actions={{
            createTab: probe("create"),
            selectTab: (id) => probe(`select:${id}`)(),
            closeTab: (id) => probe(`close:${id}`)(),
            reorderTab: (id, over) => probe(`reorder:${id}:${over}`)(),
            renameTab: (id, label) => probe(`rename:${id}:${label}`)(),
            restart: probe("restart"),
            hardRestart: probe("hard-restart"),
            retryConnection: probe("retry-connection"),
            sendInput: (data) => probe(`input:${JSON.stringify(data)}`)(),
            resize: () => undefined,
            provisionalSize: () => undefined,
            attachSelection: () => true,
            openPreview: (url) => probe(`preview:${url}`)(),
          }}
        />
      </TabDragOutContext.Provider>
    </View>
  );
}
