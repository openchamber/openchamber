import { cleanup, host, platform, signal, Text, View } from "nsh";

import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { ContextMenu, ContextMenuItem } from "../../src/ui/context-menu";
import { ContextPanelOpenChatButton, ContextPanelOpenChatMenuItem } from "../../src/ui/context-panel-chat-actions";
import {
  actionFixtureLocale,
  actionFixtureUnit,
  actionMenuState,
  actionSessions,
  contextPanelChatActionsStates,
  menuItemID,
  menuProps,
  menuTriggerID,
  menuTriggerLabelKey,
  selectFixtureSession,
} from "../../src/ui/context-panel-chat-actions.states";
import { MenuAvailability } from "../../src/ui/dropdown-menu/menu-availability";
import { probe } from "../probe";

export function ContextPanelOpenChatButtonFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const menu = actionMenuState(String(host.params.state ?? ""));
  const menuOpen = signal(menu.menu === "open");
  const closedTab = signal<string | null>(null);
  const sessions = useGlobalSessionsStore.getState();
  const selection = useSessionUIStore.getState();
  const ui = useUIStore.getState();
  useGlobalSessionsStore.setState({ entityById: actionSessions });
  useSessionUIStore.setState({
    currentSessionId: "ses_already-selected",
    setCurrentSession: (id, directory) => {
      probe(`select:${id}:${directory}`)();
      return selectFixtureSession(id, (currentSessionId) => useSessionUIStore.setState({ currentSessionId }));
    },
  });
  useUIStore.setState({
    closeMainSurfaces: probe("close-main"),
    closeContextPanelTab: (directory, tabID) => {
      probe(`close-tab:${directory}:${tabID}`)();
      closedTab.set(tabID);
    },
  });
  cleanup(() => {
    useGlobalSessionsStore.setState({ entityById: sessions.entityById });
    useSessionUIStore.setState({ currentSessionId: selection.currentSessionId, setCurrentSession: selection.setCurrentSession });
    useUIStore.setState({ closeMainSurfaces: ui.closeMainSurfaces, closeContextPanelTab: ui.closeContextPanelTab });
  });

  void showLocale(actionFixtureLocale);
  return () => locale() === actionFixtureLocale ? (
    <View testID="fixture" class="self-start items-start gap-2 bg-background p-4 text-foreground antialiased">
      {contextPanelChatActionsStates.map(({ id, width, direction, props }, index) => (
        <View testID={`${id}-frame`} class="flex-row items-center gap-2" style={{ width, direction, height: index === 0 ? 40 : 28 }}>
          {closedTab() === props.tab?.id && props.tab ? (
            <View testID={`${id}-navigated`} class="size-1" />
          ) : (
            <ContextPanelOpenChatButton {...props} testID={id} />
          )}
          {index === 0 ? (
            <ContextMenu
              triggerFocusable
              triggerTestID={menuTriggerID}
              triggerClass="h-7 w-24 items-center justify-center"
              testID={`${menuItemID}-popup`}
              open={menuOpen()}
              onOpenChange={menuOpen.set}
              trigger={<Text class="text-[13.5px] leading-[20px]">{t(menuTriggerLabelKey)}</Text>}
            >
              <MenuAvailability reason={menu.menu === "disabled" ? t("common.unavailable") : null}>
                <ContextPanelOpenChatMenuItem {...menuProps(menu)} testID={menuItemID} />
              </MenuAvailability>
              <ContextMenuItem testID={`${actionFixtureUnit}-menu-close`} label={t("contextPanel.tab.menu.close")} />
            </ContextMenu>
          ) : null}
        </View>
      ))}
    </View>
  ) : null;
}
