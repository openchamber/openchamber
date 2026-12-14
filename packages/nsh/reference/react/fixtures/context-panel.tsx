import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { ChatColumnSessionContext } from "@/components/chat/chatColumnSession";
import { ContextPanel } from "@/components/layout/ContextPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import { CLOSED_ZONE_VIEW } from "@/lib/workspace/zones";
import type { ContextPanelDirectoryState } from "@/stores/ui/types";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { contextPanelStates } from "../../../src/ui/context-panel.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://context-panel.test", fetch: () => new Promise<Response>(() => {}) });
const api = createWebAPIs();

function ContextPanelFrames() {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const previous = useUIStore.getState();
    const panels: Record<string, ContextPanelDirectoryState> = {};
    for (const { directory, tabs, open, zone } of contextPanelStates) {
      const activeTabId = tabs[0]?.id ?? null;
      const view = { isOpen: open, expanded: false, activeTabId };
      panels[directory] = {
        ...(zone === "right" ? view : CLOSED_ZONE_VIEW),
        tabs,
        zones: { left: zone === "left" ? view : CLOSED_ZONE_VIEW, bottom: zone === "bottom" ? view : CLOSED_ZONE_VIEW },
        touchedAt: 0,
      };
    }
    useUIStore.setState({
      contextPanelByDirectory: panels,
      contextSurfaceZones: { diff: "bottom", git: "left" },
      contextZoneSizes: { left: 420, right: 420, bottom: 320 },
      contextZoneReturnStack: {},
      contextEditorTreeWidth: 280,
      contextEditorTreeVisible: true,
      contextEditorVisible: true,
      fileTreeSide: "left",
    });
    setReady(true);
    return () => {
      useUIStore.setState({
        contextPanelByDirectory: previous.contextPanelByDirectory,
        contextSurfaceZones: previous.contextSurfaceZones,
        contextZoneSizes: previous.contextZoneSizes,
        contextZoneReturnStack: previous.contextZoneReturnStack,
        contextEditorTreeWidth: previous.contextEditorTreeWidth,
        contextEditorTreeVisible: previous.contextEditorTreeVisible,
        contextEditorVisible: previous.contextEditorVisible,
        fileTreeSide: previous.fileTreeSide,
      });
    };
  }, []);
  return (
    <>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {ready && contextPanelStates.map(({ id, width, height, direction, directory, zone, variant }) => (
          <div key={id} data-testid={`${id}-frame`} dir={direction} style={{ display: "flex", flexDirection: "column", width, height }}>
            <ChatColumnSessionContext.Provider value={{ sessionId: id, directory }}>
              <ContextPanel zone={zone} variant={variant} />
            </ChatColumnSessionContext.Provider>
          </div>
        ))}
      </div>
      <Tagger apply={(root) => {
        for (const { id } of contextPanelStates) {
          const panel = root.querySelector(`[data-testid="${id}-frame"] [data-context-panel]`);
          if (!panel) continue;
          panel.setAttribute("data-testid", id);
          if (panel.getAttribute("data-context-panel-open") !== "true") continue;
          panel.querySelector("[data-zone-card]")?.setAttribute("data-testid", `${id}-card`);
          panel.querySelector("header")?.setAttribute("data-testid", `${id}-header`);
          panel.querySelector("[role=separator]")?.setAttribute("data-testid", `${id}-resize`);
          const labels = {
            close: t("contextPanel.actions.closePanel"),
            "new-tab": t("contextPanel.browser.newTab"),
            tree: t("contextRail.editorTree.toggle"),
            editor: t("contextRail.editor.toggle"),
          };
          for (const button of panel.querySelectorAll("header button[aria-label]")) {
            const part = Object.entries(labels).find(([, name]) => name === button.getAttribute("aria-label"))?.[0];
            if (part) button.setAttribute("data-testid", `${id}-${part}`);
          }
          for (const row of panel.querySelectorAll("[data-sortable-tab-id]")) {
            const tabId = row.getAttribute("data-sortable-tab-id");
            row.querySelector("[role=tab]")?.setAttribute("data-testid", `${id}-tabs-${tabId}`);
          }
        }
      }} />
    </>
  );
}

export function ContextPanelFixture() {
  return (
    <LogoProviders>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <SyncProvider sdk={sdk} directory=""><ContextPanelFrames /></SyncProvider>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </LogoProviders>
  );
}
