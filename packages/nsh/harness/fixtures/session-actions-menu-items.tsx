import { host, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { DropdownMenu } from "../../src/ui/dropdown-menu/dropdown-menu";
import { SessionActionsMenuItems } from "../../src/ui/session-actions-menu-items";
import { dropdownSessionMenuSlots } from "../../src/ui/session-menu-slots";
import { Toaster } from "../../src/ui/sonner";
import {
  SESSION_ACTIONS_DIRECTORY,
  SESSION_ACTIONS_FRAME,
  SESSION_ACTIONS_STATE_PARAM,
  sessionActionsMenuItemsState,
} from "../../src/ui/session-actions-menu-items.states";
import { probe } from "../probe";
import { bridgeUnitContexts } from "../unit-bridges";

export function SessionActionsMenuItemsFixture() {
  const state = sessionActionsMenuItemsState(String(host.params[SESSION_ACTIONS_STATE_PARAM] ?? ""));
  bridgeUnitContexts(SESSION_ACTIONS_DIRECTORY);
  const { id } = state;
  const work = state.work === "blocked-by-pin" ? "blocked-by-pin" as const
    : state.work ? { inWork: state.work === "done", toggle: probe(`${id}:work`) } : null;
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ width: SESSION_ACTIONS_FRAME.width, height: SESSION_ACTIONS_FRAME.height, direction: state.direction }}>
      <DropdownMenu open testID={`${id}-menu`} align="start" trigger={<Button testID={`${id}-trigger`} variant="ghost" size="xs" label={state.session.title || "…"} />}>
        <SessionActionsMenuItems
          testID={id}
          session={state.session}
          directory={SESSION_ACTIONS_DIRECTORY}
          open
          slots={dropdownSessionMenuSlots}
          archived={state.archived}
          pinned={state.pinned}
          work={work}
          projectId={null}
          currentWorktree={null}
          descendants={[]}
          folders={null}
          onRename={probe(`${id}:rename`)}
          onExport={probe(`${id}:export`)}
          onMoveSession={probe(`${id}:move`)}
          onArchive={probe(`${id}:archive`)}
          onRestore={state.archived ? probe(`${id}:restore`) : null}
          onDelete={probe(`${id}:delete`)}
          openSessionInSidePanel={probe(`${id}:side-panel`)}
          setSessionLead={async (lead) => probe(`${id}:lead:${String(lead)}`)()}
          takeOverSession={async () => probe(`${id}:take-over`)()}
          aiRenameAction={{ pending: false, disabled: true, hint: t("sessions.aiRename.checking"), run: () => undefined }}
        />
      </DropdownMenu>
      <Toaster closeLabel={t("dialog.common.actions.close")} rtl={state.direction === "rtl"} />
    </View>
  );
}
