import { useState } from "react";
import { OpenCode } from "@opencode/client";

import { PermissionDock } from "@/components/chat/PermissionDock";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import { useDirectoryStore } from "@/sync/directory-sync-hooks";
import { SyncProvider } from "@/sync/sync-context";

import { permissionDockStates, type PermissionDockState } from "../../../src/ui/permission-dock.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://permission-dock.test", fetch: () => new Promise<Response>(() => {}) });

function Seeded({ state }: { state: PermissionDockState }) {
  const store = useDirectoryStore(state.directory);
  useState(() => {
    store.setState({ permission: { ...store.getState().permission, [state.sessionId]: state.permissions } });
    return true;
  });
  return <PermissionDock sessionId={state.sessionId} directory={state.directory} hidden={state.hidden} />;
}

const tag = (root: HTMLElement) => {
  for (const { id } of permissionDockStates) {
    const frame = root.querySelector(`[data-testid="${id}-frame"]`);
    const panel = frame?.querySelector('[role="dialog"]');
    if (!panel) continue;
    panel.setAttribute("data-testid", id);
    panel.querySelector("button[aria-expanded]")?.setAttribute("data-testid", `${id}-toggle`);
    panel.querySelectorAll('[role="tab"]').forEach((tab, index) => tab.setAttribute("data-testid", `${id}-step-${index}`));
    panel.querySelector('[role="tablist"]')?.setAttribute("data-testid", `${id}-steps`);
  }
};

export function PermissionDockFixture() {
  return (
    <SyncProvider sdk={sdk} directory={permissionDockStates[0].directory}>
      <I18nProvider>
        <TooltipProvider>
          <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
            {permissionDockStates.map((state) => (
              <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
                <Seeded state={state} />
              </div>
            ))}
          </div>
          <Tagger apply={tag} />
        </TooltipProvider>
      </I18nProvider>
    </SyncProvider>
  );
}
