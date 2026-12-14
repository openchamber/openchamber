import { useState } from "react";

import { SessionActionsMenuItems } from "@/components/session/sidebar/sessions/SessionActionsMenuItems";
import { dropdownSessionMenuSlots } from "@/components/session/sidebar/sessions/sessionMenuSlots";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider } from "@/lib/i18n";

import {
  SESSION_ACTIONS_DIRECTORY,
  SESSION_ACTIONS_FRAME,
  SESSION_ACTIONS_STATE_PARAM,
  sessionActionsMenuItemsState,
} from "../../../src/ui/session-actions-menu-items.states";
import { Tagger } from "./tag";

const state = sessionActionsMenuItemsState(new URLSearchParams(location.search).get(SESSION_ACTIONS_STATE_PARAM));

const noop = () => undefined;

const ITEMS = new Map<string, string>([
  ["Open in Side Panel", "open-side-panel"],
  ["Rename", "rename"],
  ["Track as in work", "work"],
  ["Mark done", "work"],
  ["Take over", "take-over"],
  ["Make this session a lead", "lead"],
  ["Make it an ordinary session", "lead"],
  ["Move session…", "move-session"],
  ["Export Markdown", "export-markdown"],
  ["Copy session ID", "copy-id"],
  ["Archive", "archive"],
  ["Restore", "restore"],
  ["Delete", "delete"],
]);

const tagItems = (root: HTMLElement) => {
  const popup = root.querySelector('[role="menu"]');
  if (!popup) return;
  popup.setAttribute("data-testid", `${state.id}-menu`);
  popup.querySelectorAll('[role="menuitem"]').forEach((item) => {
    const part = ITEMS.get(item.textContent?.trim() ?? "");
    if (part) item.setAttribute("data-testid", `${state.id}-${part}`);
  });
};

export function SessionActionsMenuItemsFixture() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const work = state.work === "blocked-by-pin" ? "blocked-by-pin" as const
    : state.work ? { inWork: state.work === "done", toggle: noop } : null;
  return (
    <I18nProvider>
      <Tagger apply={tagItems} />
      <div
        ref={setFrame}
        dir={state.direction}
        style={{ width: SESSION_ACTIONS_FRAME.width, height: SESSION_ACTIONS_FRAME.height, padding: 16, position: "relative", transform: "translateZ(0)", overflow: "hidden" }}
      >
        {frame ? (
          <OverlayContainerContext.Provider value={frame}>
            <DropdownMenu open>
              <DropdownMenuTrigger data-testid={`${state.id}-trigger`}>{state.session.title || "…"}</DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <SessionActionsMenuItems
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
                  startWorktreeLoad={null}
                  folders={null}
                  onRename={noop}
                  onExport={noop}
                  onMoveSession={noop}
                  onArchive={noop}
                  onRestore={state.archived ? noop : null}
                  onDelete={noop}
                />
              </DropdownMenuContent>
            </DropdownMenu>
          </OverlayContainerContext.Provider>
        ) : null}
      </div>
    </I18nProvider>
  );
}
