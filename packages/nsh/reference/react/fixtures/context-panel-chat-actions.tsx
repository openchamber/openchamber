import * as React from "react";

import { ContextPanelOpenChatButton, ContextPanelOpenChatMenuItem } from "@/components/layout/ContextPanelChatActions";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { MenuDisabledReason } from "@/components/ui/menu-disabled-reason";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { dict as french } from "@/lib/i18n/messages/fr";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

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
} from "../../../src/ui/context-panel-chat-actions.states";
import { PortalsInFixture } from "./portals";
import { Tag } from "./tag";

function tagPopupParts() {
  const root = document.getElementById("fixture");
  const trigger = root?.querySelector("button[data-popup-open][data-testid]");
  const tooltip = document.querySelector('[data-slot="tooltip-content"]');
  const triggerID = trigger?.getAttribute("data-testid");
  if (root && tooltip && triggerID) {
    tooltip.setAttribute("data-testid", `${triggerID}-tooltip`);
    let portal = tooltip;
    while (portal.parentElement && portal.parentElement !== document.body && portal.parentElement !== root) {
      portal = portal.parentElement;
    }
    if (portal.parentElement === document.body) root.append(portal);
  }
  const menu = document.querySelector(`[data-testid="${menuItemID}-popup"]`);
  menu?.querySelector('[role="separator"]')?.setAttribute("data-testid", `${menuItemID}-separator`);
}

function ActionCases(props: { closedTab: string | null }) {
  const { t } = useI18n();
  const menu = actionMenuState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  const menuTrigger = React.useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);
  React.useLayoutEffect(() => {
    const observer = new MutationObserver(tagPopupParts);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open"] });
    tagPopupParts();
    return () => observer.disconnect();
  }, []);
  React.useEffect(() => {
    const trigger = menuTrigger.current;
    if (menu.menu !== "open" || !trigger) return;
    const rect = trigger.getBoundingClientRect();
    trigger.dispatchEvent(new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      button: 2,
      clientX: rect.left,
      clientY: rect.bottom - 5,
    }));
  }, [menu]);
  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={150}>
      <PortalsInFixture />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8, padding: 16 }}>
        {contextPanelChatActionsStates.map(({ id, width, direction, props: action }, index) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width, display: "flex", alignItems: "center", gap: 8, height: index === 0 ? 40 : 28 }}>
            {props.closedTab === action.tab?.id && action.tab ? (
              <div data-testid={`${id}-navigated`} style={{ width: 4, height: 4 }} />
            ) : (
              <Tag id={id}><ContextPanelOpenChatButton {...action} /></Tag>
            )}
            {index === 0 ? (
              <ContextMenu open={menuOpen} onOpenChange={setMenuOpen}>
                <ContextMenuTrigger ref={menuTrigger} tabIndex={0} data-testid={menuTriggerID} className="flex h-7 w-24 items-center justify-center typography-ui-label">
                  {t(menuTriggerLabelKey)}
                </ContextMenuTrigger>
                <ContextMenuContent data-testid={`${menuItemID}-popup`}>
                  <MenuDisabledReason.Provider value={menu.menu === "disabled" ? t("common.unavailable") : null}>
                    {menu.menu === "disabled" ? (
                      <div className="px-2 py-1 typography-meta text-muted-foreground">{t("common.unavailable")}</div>
                    ) : null}
                    <Tag id={menuItemID}><ContextPanelOpenChatMenuItem {...menuProps(menu)} /></Tag>
                  </MenuDisabledReason.Provider>
                  <ContextMenuItem data-testid={`${actionFixtureUnit}-menu-close`}>{t("contextPanel.tab.menu.close")}</ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            ) : null}
          </div>
        ))}
      </div>
    </TooltipProvider>
  );
}

export function ContextPanelOpenChatButtonFixture() {
  const [closedTab, setClosedTab] = React.useState<string | null>(null);
  React.useLayoutEffect(() => {
    const sessions = useGlobalSessionsStore.getState();
    const selection = useSessionUIStore.getState();
    const ui = useUIStore.getState();
    const i18n = useI18nStore.getState();
    useI18nStore.setState({ locale: actionFixtureLocale, dictionary: french });
    useGlobalSessionsStore.setState({ entityById: actionSessions });
    useSessionUIStore.setState({
      currentSessionId: "ses_already-selected",
      setCurrentSession: (id) => selectFixtureSession(id, (currentSessionId) => useSessionUIStore.setState({ currentSessionId })),
    });
    useUIStore.setState({
      closeMainSurfaces: () => {},
      closeContextPanelTab: (_directory, tabID) => setClosedTab(tabID),
    });
    return () => {
      useGlobalSessionsStore.setState({ entityById: sessions.entityById });
      useSessionUIStore.setState({ currentSessionId: selection.currentSessionId, setCurrentSession: selection.setCurrentSession });
      useUIStore.setState({ closeMainSurfaces: ui.closeMainSurfaces, closeContextPanelTab: ui.closeContextPanelTab });
      useI18nStore.setState({ locale: i18n.locale, dictionary: i18n.dictionary });
    };
  }, []);
  return <I18nProvider><ActionCases closedTab={closedTab} /></I18nProvider>;
}
