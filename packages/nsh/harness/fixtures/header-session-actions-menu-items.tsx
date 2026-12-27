import { host, signal, View } from "nsh";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DropdownMenu } from "../../src/ui/dropdown-menu/dropdown-menu";
import { HeaderSessionActionsMenuItems } from "../../src/ui/header-session-actions-menu-items";
import { headerSessionState, session } from "../../src/ui/header-session-actions-menu-items.states";
import { dropdownSessionMenuSlots } from "../../src/ui/session-menu-slots";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";
import { bridgeUnitContexts } from "../unit-bridges";

export function HeaderSessionActionsMenuItemsFixture() {
  const state = headerSessionState(String(host.params.state ?? ""));
  bridgeUnitContexts("/repo");
  const menuOpen = signal(true);
  const initial = useGlobalSessionsStore.getState();
  if (state.parent) initial.upsertSession(state.parent);
  const listed = state.session;
  if (listed) initial.upsertSession(listed);
  if (listed && state.late) setTimeout(() => {
    useGlobalSessionsStore.getState().upsertSession({ ...listed, title: "Renamed session", time: { ...listed.time, updated: 3 } });
    probe("late")();
  }, 3000);
  useUIStore.setState({ sessionWorkEnabled: state.workEnabled ?? true });
  useSessionUIStore.setState({ currentSessionId: state.current ? "target" : "another-session", unarchiveSession: async (id) => {
    probe(`restore:${id}`)();
    if (state.restoreFails) return false;
    const current = useGlobalSessionsStore.getState().entityById.get(id);
    if (current) useGlobalSessionsStore.getState().upsertSession({ ...current, time: { ...current.time, updated: 3, archived: 0 } });
    probe(`current:${useSessionUIStore.getState().currentSessionId ?? ""}`)();
    return true;
  } });

  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ width: state.width ?? 580, height: 740, direction: state.direction ?? "ltr" }}>
      <DropdownMenu testID="header-session-menu" open={menuOpen()} onOpenChange={menuOpen.set} align="start" trigger={<Button testID="header-session-trigger" variant="ghost" size="xs" label="Session actions" />}>
        <HeaderSessionActionsMenuItems
          testID="header-session-action"
          sessionId="target"
          listedSession={host.params.nativeOnly ? session("target") : undefined}
          open={menuOpen()}
          slots={dropdownSessionMenuSlots}
          placement={{ projectId: null, folderOwnerKey: null, ownsWork: true }}
          pinned={state.pinned}
          pinnedInWork={state.pinnedInWork}
          workSessionsInWork={state.pinnedInWork ? [session("target")] : undefined}
          menuSupport={{ shortcuts: { archive: state.shortcut === "mod+shift+x" ? "⇧⌘X" : "", rename: "" }, openSessionInSidePanel: probe("side-panel:target"), aiRenameAction: { pending: false, disabled: true, hint: t("sessions.aiRename.checking"), run: () => undefined } }}
          onToggleWork={(id, directory, nested) => probe(`work:${id}:${directory}:${nested.map((item) => item.id).join(",")}`)()}
          onRename={probe("rename:target")}
          onExport={(selected, directory) => probe(`export:${selected.id}:${directory}`)()}
          onMoveSession={(id, directory) => probe(`move:${id}:${directory}`)()}
          onArchive={probe("archive:target")}
          onDelete={probe("delete:target")}
        />
      </DropdownMenu>
      <Toaster />
    </View>
  );
}
