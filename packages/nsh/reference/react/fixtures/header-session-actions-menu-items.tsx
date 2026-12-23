import { useState } from "react";
import { OpenCode } from "@opencode/client";

import { HeaderSessionActionsMenuItems } from "@/components/layout/HeaderSessionActionsMenuItems";
import { dropdownSessionMenuSlots } from "@/components/session/sidebar/sessions/sessionMenuSlots";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { headerSessionState } from "../../../src/ui/header-session-actions-menu-items.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://session-menu.test", fetch: () => new Promise<Response>(() => undefined) });
const noop = () => undefined;
const names = { Export: "export-markdown", Archive: "archive", Restore: "restore", Delete: "delete", Rename: "rename", "Mark done": "work", Track: "work" };

function tagParts() {
  const menu = document.querySelector('[data-slot="dropdown-menu-content"]');
  if (!menu) return;
  menu.setAttribute("data-testid", "header-session-menu");
  for (const item of menu.querySelectorAll('[role="menuitem"]')) {
    const result = Object.entries(names).find(([text]) => item.textContent?.trim().startsWith(text));
    if (result) item.setAttribute("data-testid", `header-session-action-${result[1]}`);
  }
}

export function HeaderSessionActionsMenuItemsFixture() {
  const state = headerSessionState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  const [open, setOpen] = useState(() => {
    const sessions = useGlobalSessionsStore.getState();
    if (state.parent) sessions.upsertSession(state.parent);
    if (state.session) sessions.upsertSession(state.session);
    useUIStore.setState({ sessionWorkEnabled: state.workEnabled ?? true, shortcutOverrides: state.shortcut ? { archive_current_session: state.shortcut } : {} });
    useSessionDisplayStore.setState({ pinnedInWork: state.pinnedInWork === true });
    useSessionUIStore.setState({ currentSessionId: state.current ? "target" : "another-session", unarchiveSession: async (id) => {
      if (state.restoreFails) return false;
      const current = useGlobalSessionsStore.getState().entityById.get(id);
      if (current) useGlobalSessionsStore.getState().upsertSession({ ...current, time: { ...current.time, updated: 3, archived: 0 } });
      return true;
    } });
    return true;
  });
  return (
    <LogoProviders>
      <SyncProvider sdk={sdk} directory="/workspace">
        <TooltipProvider>
          <Tagger apply={tagParts} />
          <PortalsInFixture />
          <div dir={state.direction ?? "ltr"} style={{ width: state.width ?? 580, height: 740, padding: 16 }}>
            <DropdownMenu open={open} onOpenChange={setOpen}>
              <DropdownMenuTrigger data-testid="header-session-trigger">Session actions</DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <HeaderSessionActionsMenuItems sessionId="target" open={open} slots={dropdownSessionMenuSlots} onRename={noop} onExport={noop} onMoveSession={noop} onArchive={noop} onDelete={noop} />
              </DropdownMenuContent>
            </DropdownMenu>
            <Toaster />
          </div>
        </TooltipProvider>
      </SyncProvider>
    </LogoProviders>
  );
}
