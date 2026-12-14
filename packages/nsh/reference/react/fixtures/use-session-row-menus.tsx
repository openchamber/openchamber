import { useEffect, useRef, useState } from "react";
import { OpenCode } from "@opencode/client";

import { useSessionRowMenus } from "@/components/session/sidebar/sessions/useSessionRowMenus";
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { SyncProvider } from "@/sync/sync-context";

import { rowMenuState } from "../../../src/ui/use-session-row-menus.states";
import type { RowMenuState } from "../../../src/ui/use-session-row-menus.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "http://row-menus.test", fetch: async () => new Response(null, { status: 503 }) });
const noop = () => undefined;
const labels = { Rename: "rename", Archive: "archive", Restore: "restore", Delete: "delete", Export: "export-markdown", "Move session": "move-session" };

function tag(root: HTMLElement) {
  for (const [slot, id] of [["dropdown-menu-content", "row-overflow"], ["context-menu-content", "row-context"]]) {
    const popup = document.querySelector(`[data-slot="${slot}"]`);
    popup?.setAttribute("data-testid", id);
  }
  for (const row of root.querySelectorAll('[role="menuitem"]')) {
    const label = Object.entries(labels).find(([text]) => row.textContent?.trim().startsWith(text))?.[1];
    if (label) row.setAttribute("data-testid", `row-menu-${label}`);
  }
}

function RowMenuCase({ state }: { state: RowMenuState }) {
  const { node } = state;
  const contextKey = state.legacy ? null : "context-target";
  const [open, setOpen] = useState(state.context ? contextKey : "overflow-target");
  const [editing, setEditingId] = useState<string | null>(null);
  const [title, setEditTitle] = useState("");
  const menus = useSessionRowMenus({
    node, sessionRowKey: "row:target", sessionTitle: node.session.title, sessionDirectory: node.session.directory,
    menuInstanceKey: "overflow-target", contextMenuInstanceKey: contextKey,
    archivedBucket: state.archived ?? false, isPinnedSession: state.pinned ?? false,
    canTrackWork: state.track ?? false, pinBlocksWork: state.pinned ?? false, isInWork: state.inWork ?? false, toggleWork: noop,
    projectId: "project", sessionProjectId: "project", folderOwnerKey: "/repo",
    hasFolderMutationAuthority: state.folders ?? false, isZoneRow: state.zone ?? false, mobileVariant: state.mobile ?? false,
    editingId: editing, openSidebarMenuKey: open, setOpenSidebarMenuKey: setOpen, setEditingId, setEditingRowKey: noop, setEditTitle,
    createFolderAndStartRename: () => ({ id: "fixture-folder" }), handleDeleteSession: noop, handleRestoreSession: noop,
    startSessionWorktreeMenuLoad: () => ({ cachedTargets: [], refreshTargets: Promise.resolve([]) }),
  });
  const openContext = menus.handleContextMenuOpenChange;
  const initializedLegacy = useRef(false);
  useEffect(() => {
    if (!state.legacy || initializedLegacy.current) return;
    initializedLegacy.current = true;
    openContext(true);
  }, [state.legacy, openContext]);
  return (
    <div style={{ width: state.width ?? 500, height: 620, padding: 16 }} dir={state.rtl ? "rtl" : "ltr"}>
      <ContextMenu open={menus.isContextMenuOpen} onOpenChange={menus.handleContextMenuOpenChange} onOpenChangeComplete={menus.handleMenuOpenChangeComplete}>
        <ContextMenuTrigger data-testid="row-context-trigger">{state.node.session.title}</ContextMenuTrigger>
        {menus.contextMenuContent}
      </ContextMenu>
      <DropdownMenu open={menus.isMenuOpen} onOpenChange={menus.handleMenuOpenChange} onOpenChangeComplete={menus.handleMenuOpenChangeComplete}>
        <DropdownMenuTrigger data-testid="row-overflow-trigger">More</DropdownMenuTrigger>
        {menus.sessionMenuContent}
      </DropdownMenu>
      {editing ? <input data-testid="row-rename-input" autoFocus value={title} onChange={(event) => setEditTitle(event.target.value)} /> : null}
      {menus.dialogs}
    </div>
  );
}

export function UseSessionRowMenusFixture() {
  const state = rowMenuState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  useState(() => useGlobalSessionsStore.getState().upsertSession(state.node.session));
  return (
    <LogoProviders>
      <SyncProvider sdk={sdk} directory="/repo">
        <TooltipProvider>
          <Tagger apply={tag} />
          <PortalsInFixture />
          <RowMenuCase state={state} />
        </TooltipProvider>
      </SyncProvider>
    </LogoProviders>
  );
}
