import { host, signal, View } from "nsh";
import { ContextMenu, Input, Menu } from "nsh/base";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DROPDOWN_MENU_POPUP_CLASS, DROPDOWN_MENU_POPUP_ENDING_CLASS, DropdownMenuNavigation } from "../../src/ui/dropdown-menu/dropdown-menu";
import { useSessionRowMenus } from "../../src/ui/use-session-row-menus";
import { rowMenuState } from "../../src/ui/use-session-row-menus.states";
import { probe } from "../probe";
import { bridgeUnitContexts } from "../unit-bridges";

export function UseSessionRowMenusFixture() {
  bridgeUnitContexts("/repo");
  const state = rowMenuState(String(host.params.state ?? ""));
  const contextKey = state.legacy ? null : "context-target";
  const open = signal<string | null>(state.context ? contextKey : "overflow-target");
  const editing = signal<string | null>(null);
  const editTitle = signal("");
  const { node } = state;
  const shown = signal(node);
  const checking = signal(true);
  if (state.late) setTimeout(() => {
    if (state.late === "record") shown.set({ ...node, session: { ...node.session, title: "Renamed session", time: { ...node.session.time, updated: 3 } } });
    else checking.set(false);
    probe("late")();
  }, 3000);
  useGlobalSessionsStore.getState().upsertSession(node.session);
  const menus = useSessionRowMenus({
    get node() { return shown(); }, sessionRowKey: "row:target", sessionTitle: node.session.title, sessionDirectory: node.session.directory,
    menuInstanceKey: "overflow-target", contextMenuInstanceKey: contextKey,
    archivedBucket: state.archived ?? false, isPinnedSession: state.pinned ?? false,
    canTrackWork: state.track ?? false, pinBlocksWork: state.pinned ?? false, isInWork: state.inWork ?? false,
    toggleWork: probe(`work:${node.session.id}`), projectId: "project", sessionProjectId: "project", folderOwnerKey: "/repo",
    hasFolderMutationAuthority: state.folders ?? false, isZoneRow: state.zone ?? false, mobileVariant: state.mobile ?? false,
    get editingId() { return editing(); }, get openSidebarMenuKey() { return open(); },
    setOpenSidebarMenuKey: (key) => { probe(`menu:${key ?? "closed"}`)(); open.set(key); },
    setEditingId: (id) => { probe(`editing:${id}`)(); editing.set(id); },
    setEditingRowKey: (key) => probe(`row:${key}`)(), setEditTitle: (title) => { probe(`title:${title}`)(); editTitle.set(title); },
    createFolderAndStartRename: (scope) => { probe(`folder:${scope}`)(); return { id: "fixture-folder" }; },
    handleDeleteSession: (session, source) => probe(`${source?.hardDelete ? "delete" : "archive"}:${session.id}:${String(source?.archivedBucket)}`)(),
    handleRestoreSession: (session) => probe(`restore:${session.id}`)(),
    sessionExport: { requestExport: (session, directory, tree) => probe(`export:${session.id}:${directory}:${tree.session.id}`)(), dialog: null },
    menuSupport: {
      get aiRenameAction() {
        return { pending: false, disabled: checking(), hint: t(checking() ? "sessions.aiRename.checking" : "sessions.aiRename.action"), run: probe("ai-rename") };
      },
    },
    testID: "row-menu",
  });
  if (state.legacy) menus.handleContextMenuOpenChange(true);
  const close = (kind: "context" | "overflow") => {
    probe(`focus-return:${String(menus.restoreMenuFocus())}`)();
    menus.handleMenuOpenChangeComplete(false, kind);
  };
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ width: state.width ?? 500, height: 620, direction: state.rtl ? "rtl" : "ltr" }}>
      <ContextMenu testID="row-context" open={menus.isContextMenuOpen} popupClass={`${DROPDOWN_MENU_POPUP_CLASS} min-w-[180px]`} onOpenChange={({ open }) => menus.handleContextMenuOpenChange(open)} onClose={() => close("context")} trigger={<View testID="row-context-trigger" class="w-48"><Button label={node.session.title} /></View>}>
        <DropdownMenuNavigation open={() => menus.isContextMenuOpen}>{menus.contextMenuContent}</DropdownMenuNavigation>
      </ContextMenu>
      <Menu testID="row-overflow" open={menus.isMenuOpen} popupClass={`${DROPDOWN_MENU_POPUP_CLASS} min-w-[180px]`} popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS} align="end" onOpenChange={({ open }) => menus.handleMenuOpenChange(open)} onClose={() => close("overflow")} trigger={<Button testID="row-overflow-trigger" label="More" />}>
        <DropdownMenuNavigation open={() => menus.isMenuOpen}>{menus.sessionMenuContent}</DropdownMenuNavigation>
      </Menu>
      {() => editing() ? <Input testID="row-rename-input" autoFocus value={editTitle()} onChange={({ value }) => editTitle.set(value)} /> : null}
      {menus.dialogs}
    </View>
  );
}
