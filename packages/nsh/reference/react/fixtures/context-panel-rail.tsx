import { useState } from "react";
import { OpenCode } from "@opencode/client";

import { ContextPanelRail } from "@/components/layout/ContextPanelRail";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider } from "@/lib/i18n";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { SyncProvider } from "@/sync/sync-context";
import { createWebAPIs } from "../../../../web/src/api/index";

import { RAIL_DIRECTORY, RAIL_FRAME } from "../../../src/ui/context-panel-rail.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://rail.test", fetch: () => new Promise<Response>(() => {}) });

const tag = (root: HTMLElement) => {
  const nav = root.querySelector("nav");
  if (!nav) return;
  nav.setAttribute("data-testid", "rail");
  nav.querySelectorAll<HTMLElement>("button[data-context-surface]").forEach((button) => {
    button.setAttribute("data-testid", `rail-surface-${button.dataset.contextSurface ?? ""}`);
  });
  const buttons = Array.from(nav.querySelectorAll(":scope > button"));
  buttons.at(-1)?.setAttribute("data-testid", "rail-configure");
  if (buttons.length > 1) buttons[0]?.setAttribute("data-testid", "rail-window");
};

export function ContextPanelRailFixture() {
  const [api] = useState(() => {
    useDirectoryStore.setState({ currentDirectory: RAIL_DIRECTORY });
    return createWebAPIs();
  });
  return (
    <div style={{ ...RAIL_FRAME, display: "flex" }}>
      <SyncProvider sdk={sdk} directory={RAIL_DIRECTORY}>
        <I18nProvider>
          <TooltipProvider>
            <RuntimeAPIContext.Provider value={api}>
              <ContextPanelRail />
            </RuntimeAPIContext.Provider>
          </TooltipProvider>
        </I18nProvider>
      </SyncProvider>
      <Tagger apply={tag} />
    </div>
  );
}
