import * as React from "react";

import { ChangesPanel, type ChangesGroupConfig } from "@/components/views/git/ChangesPanel";
import { I18nProvider } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { CHANGES_PANEL_DIFF_STATS, changesPanelStates } from "../../../src/ui/changes-panel.states";
import type { ChangesPanelState } from "../../../src/ui/changes-panel.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;

const groupsOf = (state: ChangesPanelState): ChangesGroupConfig[] => state.groups.map((group) => ({
  ...group,
  repository: "/workspace/openchamber",
  getActionLabel: (path) => `${group.actionSymbol === "+" ? "Stage" : "Unstage"} ${path}`,
  onActionFile: noop,
  onActionAll: noop,
  onViewDiff: noop,
  onRevertFile: noop,
}));

const groupsByState = new Map(changesPanelStates.map((state) => [state.id, groupsOf(state)]));
const NO_PATHS: ReadonlySet<string> = new Set();

const tagPanels = (root: HTMLElement) => {
  for (const state of changesPanelStates) {
    const panel = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!panel) continue;
    panel.setAttribute("data-testid", state.id);
    const items = panel.querySelectorAll('[role="list"] > div');
    items.forEach((item, index) => item.setAttribute("data-testid", `${state.id}-item-${index}`));
    const revertAll = [...panel.querySelectorAll("button")].find((button) => button.querySelector("svg") && button.closest(".justify-end"));
    revertAll?.setAttribute("data-testid", `${state.id}-revert-all`);
  }
  const dialog = document.querySelector('[data-slot="dialog-content"]');
  if (dialog) {
    dialog.setAttribute("data-testid", "changes-panel-base-revert-all-dialog");
    const buttons = dialog.querySelectorAll('[data-slot="dialog-footer"] button');
    buttons[0]?.setAttribute("data-testid", "changes-panel-base-revert-all-cancel");
    buttons[1]?.setAttribute("data-testid", "changes-panel-base-revert-all-confirm");
  }
};

export function ChangesPanelFixture() {
  React.useState(() => {
    useUIStore.setState({ gitChangesViewMode: "flat" });
    return null;
  });
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagPanels} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {changesPanelStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }}>
            <ChangesPanel
              groups={groupsByState.get(state.id) ?? []}
              diffStats={CHANGES_PANEL_DIFF_STATS}
              revertingPaths={NO_PATHS}
              revertIn={state.revertIn}
              selectedKey={state.selectedKey}
              onRevertAll={state.revertAll || state.revertIn ? noop : undefined}
            />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
