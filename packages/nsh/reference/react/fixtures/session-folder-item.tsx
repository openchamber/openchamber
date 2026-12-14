import { useState } from "react";

import { SessionFolderItem } from "@/components/session/SessionFolderItem";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { sessionFolder, sessionFolderItemStates } from "../../../src/ui/session-folder-item.states";
import type { SessionFolderItemState } from "../../../src/ui/session-folder-item.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;

const PARTS: [string, string][] = [
  ["[aria-label^='Delete']", "delete"],
  ["[aria-label^='Rename']", "rename-start"],
  ["[aria-label^='New session']", "new-session"],
  ["input", "rename-input"],
];

function Item({ state }: { state: SessionFolderItemState }) {
  const [collapsed, setCollapsed] = useState(state.isCollapsed);
  const [draft, setDraft] = useState(state.name);
  return (
    <SessionFolderItem
      folder={sessionFolder(state)}
      sessions={state.sessions}
      isCollapsed={collapsed}
      depth={state.depth}
      projectLabel={state.projectLabel}
      collapsedActivityState={state.activity}
      alwaysShowActions={state.alwaysShowActions}
      isDropTarget={state.isDropTarget}
      canExpand={state.canExpand}
      archivedBucket={state.archivedBucket}
      isRenaming={state.isRenaming}
      renameDraft={draft}
      onRenameDraftChange={setDraft}
      onRenameSave={noop}
      onRenameCancel={noop}
      onToggle={() => setCollapsed((value) => !value)}
      onRename={noop}
      onDelete={noop}
      onNewSession={state.withNewSession ? noop : undefined}
    >
      <div style={{ paddingInlineStart: 32 }}>
        {state.sessions.map((session) => (
          <div key={session} className="py-1 typography-ui-label text-foreground">{session}</div>
        ))}
      </div>
    </SessionFolderItem>
  );
}

export function SessionFolderItemFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sessionFolderItemStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={state.id} style={{ width: state.width }}>
              <Item state={state} />
              <Tagger
                apply={(root) => {
                  const scope = root.querySelector(`[data-testid="${state.id}"]`);
                  scope?.querySelector(".oc-folder > div")?.setAttribute("data-testid", `${state.id}-item-header`);
                  for (const [selector, part] of PARTS) scope?.querySelector(selector)?.setAttribute("data-testid", `${state.id}-item-${part}`);
                }}
              />
            </div>
          ))}
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
