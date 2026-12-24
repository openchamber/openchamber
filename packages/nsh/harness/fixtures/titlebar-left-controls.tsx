import { host, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { TitlebarLeftControls } from "../../src/ui/titlebar-left-controls";
import {
  TITLEBAR_NEW_SESSION_SHORTCUT,
  TITLEBAR_TOGGLE_SHORTCUT,
  titlebarLeftControlsStates,
} from "../../src/ui/titlebar-left-controls.states";
import { probe } from "../probe";

const REACT_STAND_HEADER_HEIGHT = 56;

export function TitlebarLeftControlsFixture() {
  const behavior = host.params.behavior === "true";
  useUIStore.setState({ isSidebarOpen: host.params.sidebar === "open", sessionTabsEnabled: host.params.tabs === "on" });
  useSessionUIStore.subscribe((state, previous) => {
    if (state.newSessionDraft.open && !previous.newSessionDraft.open) probe("new-session-draft-opened")();
  });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {titlebarLeftControlsStates.filter((state) => behavior || !state.behaviorOnly).map((state) => (
        <View testID={`${state.id}-frame`} class="relative h-12" style={{ width: state.width, direction: state.direction }}>
          <TitlebarLeftControls
            testID={state.id}
            height={REACT_STAND_HEADER_HEIGHT}
            windowControls={{ usesFramelessChrome: state.frameless, side: "right" }}
            toggleSidebarShortcut={TITLEBAR_TOGGLE_SHORTCUT}
            newSessionShortcut={TITLEBAR_NEW_SESSION_SHORTCUT}
            onOpenAppMenu={probe(`${state.id}:app-menu`)}
            onWidthChange={(width) => probe(`${state.id}:width:${Math.round(width)}`)()}
          />
        </View>
      ))}
    </View>
  );
}
