import * as React from "react";

import { SidebarHeader } from "@/components/session/sidebar/shell/SidebarHeader";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import type { SearchScope } from "@/lib/search/omniQuery";

import {
  SIDEBAR_HEADER_ICON_CLASS,
  SIDEBAR_HEADER_REACT_BUTTON_CLASS,
  sidebarHeaderStates,
} from "../../../src/ui/sidebar-header.states";
import type { SidebarHeaderState } from "../../../src/ui/sidebar-header.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;

function StatefulHeader({ state }: { state: SidebarHeaderState }) {
  const initial = state.props;
  const [query, setQuery] = React.useState(initial.sessionSearchQuery);
  const [scope, setScope] = React.useState<SearchScope>(initial.searchScope);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  return (
    <SidebarHeader
      hideDirectoryControls={initial.hideDirectoryControls}
      showProjectDisplayControls={initial.showProjectDisplayControls}
      showSectionControls={initial.showSectionControls}
      showPagesSection={initial.showPagesSection}
      headerActionIconClass={SIDEBAR_HEADER_ICON_CLASS}
      headerActionButtonClass={SIDEBAR_HEADER_REACT_BUTTON_CLASS}
      closeSessionSearch={noop}
      sessionSearchInputRef={inputRef}
      sessionSearchQuery={query}
      setSessionSearchQuery={setQuery}
      searchScope={scope}
      setSearchScope={setScope}
      searchStatus={initial.searchStatus}
      searchMatchCount={initial.searchMatchCount}
      collapseAll={noop}
      expandAll={noop}
    />
  );
}

const MENU_ITEMS: ReadonlyArray<[string, string]> = [
  ["Select sessions", "select-sessions"],
  ["Collapse all", "collapse-all"],
  ["Expand all", "expand-all"],
  ["Mark all as read", "mark-all-read"],
  ["Detailed rows", "detailed-rows"],
  ["Show subagent sessions", "show-subagents"],
  ["Name worktrees by branch", "worktree-by-branch"],
];

const SUBMENUS: ReadonlyArray<[string, string]> = [
  ["Sessions", "grouping"],
  ["Sort projects", "sort"],
  ["Show projects", "project-display"],
];

const tagHeaders = (root: HTMLElement) => {
  for (const state of sidebarHeaderStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const header = frame?.firstElementChild;
    if (!header) continue;
    header.setAttribute("data-testid", state.id);
    header.querySelector('button[aria-label="Customize sections"]')?.setAttribute("data-testid", `${state.id}-customize`);
    header.querySelector('button[aria-label="Display mode"]')?.setAttribute("data-testid", `${state.id}-display`);
    header.querySelector("span.tabular-nums[aria-label]")?.setAttribute("data-testid", `${state.id}-match-count`);
  }
  const owner = root.querySelector('button[aria-label="Display mode"][aria-expanded="true"]')?.closest("[data-testid$='-frame']")?.getAttribute("data-testid")?.replace(/-frame$/, "");
  if (!owner) return;
  for (const item of document.querySelectorAll('[role="menuitem"]')) {
    const text = item.textContent?.trim() ?? "";
    const match = item.hasAttribute("aria-haspopup")
      ? SUBMENUS.find(([label]) => text.startsWith(label))
      : MENU_ITEMS.find(([label]) => text === label);
    if (match) item.setAttribute("data-testid", `${owner}-${match[1]}`);
  }
};

export function SidebarHeaderFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={tagHeaders} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {sidebarHeaderStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <StatefulHeader state={state} />
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
