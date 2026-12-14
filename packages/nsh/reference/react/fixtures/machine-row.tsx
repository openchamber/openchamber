import { useState } from "react";

import { MachineRow, type MachineWindowControls } from "@/components/sections/machines/MachineRow";
import { I18nProvider } from "@/lib/i18n";
import { useNodesStore, type NodeMark } from "@/lib/locations/nodes-store";
import { useProjectsStore } from "@/stores/useProjectsStore";

import { MACHINE_ROW_CHECKOUT_ID, machineRowLocalProject, machineRowNodeProject, machineRowStates } from "../../../src/ui/machine-row.states";
import type { MachineRowState } from "../../../src/ui/machine-row.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;

const checkoutNode: NodeMark = {
  id: MACHINE_ROW_CHECKOUT_ID,
  name: "Studio",
  serverId: null,
  state: "complete",
  conflicts: 0,
  reach: "online",
  route: "ssh",
  slots: null,
  projects: [{
    directory: machineRowNodeProject.directory,
    path: machineRowNodeProject.path,
    name: machineRowNodeProject.name,
    identity: machineRowNodeProject.identity,
    hubProjectDirectory: machineRowNodeProject.hubProjectDirectory,
    hubProjectDirectories: [],
    worktrees: [],
    chosenWorktrees: [],
  }],
};

const installStores = () => {
  useProjectsStore.setState({ projects: [{ ...machineRowLocalProject }], activeProjectId: null });
  useNodesStore.setState({ nodes: new Map([[MACHINE_ROW_CHECKOUT_ID, checkoutNode]]) });
  return true;
};

const controlsOf = (state: MachineRowState): MachineWindowControls[] => state.windows.map((window) => ({
  label: window.label,
  address: window.address,
  status: { reach: window.reach, text: window.statusText },
  isDefault: window.isDefault,
  isCurrent: false,
  switchTo: noop,
  openWindow: noop,
  setDefault: noop,
  edit: noop,
  remove: async () => undefined,
}));

const MENU_ITEMS: ReadonlyArray<[string, string]> = [
  ["Rename", "rename"],
  ["Remove", "remove"],
  ["Agents at once…", "slots"],
  ["Retry", "retry"],
];

const tag = (element: Element | null | undefined, id: string) => element?.setAttribute("data-testid", id);

const tagRows = (root: HTMLElement) => {
  for (const state of machineRowStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const row = frame?.firstElementChild;
    if (!frame || !row) continue;
    tag(row, state.id);
    const name = state.machine?.name ?? state.windows[0]?.label ?? "";
    tag(row.querySelector(`span[title="${CSS.escape(name)}"]`), `${state.id}-name`);
    tag(row.querySelector('span[role="img"]'), `${state.id}-reach`);
    tag(row.querySelector("span.rounded-full.px-1\\.5"), `${state.id}-satellite`);
    tag(row.querySelector("div.truncate.typography-meta"), `${state.id}-details`);
    tag(row.querySelector('button[aria-label^="Actions for"]'), `${state.id}-actions`);
    tag(row.querySelector(":scope > div.flex-wrap.gap-x-2"), `${state.id}-notice`);
    for (const button of row.querySelectorAll("button")) {
      const text = button.textContent?.trim();
      if (text === "Pair again") tag(button, `${state.id}-pair-again`);
      if (text === "Check again" || (text === "Retry" && button.closest(":scope > div.flex-wrap"))) tag(button, `${state.id}-check-again`);
    }
    for (const chip of row.querySelectorAll(":scope > div.flex-wrap.gap-1\\.5 > button")) {
      tag(chip, `${state.id}-checkout-${machineRowLocalProject.id}`);
    }
    for (const chip of row.querySelectorAll(":scope > div.flex-wrap.gap-1\\.5 > span[title]")) {
      tag(chip, `${state.id}-project-${chip.textContent?.trim() ?? ""}`);
    }
    const meter = [...row.querySelectorAll(":scope > div.typography-meta, :scope > div.flex.items-center.gap-2")]
      .find((element) => element.textContent?.includes("agent"));
    tag(meter, `${state.id}-slots-meter`);
  }
  const dialog = document.querySelector('[role="dialog"]');
  tag(dialog, "machine-row-base-dialog");
  tag(dialog?.querySelector('input[aria-label="Machine name"]'), "machine-row-base-name-input");
  tag(dialog?.querySelector('input:not([aria-label="Machine name"])'), "machine-row-base-slots-input");
  for (const button of dialog?.querySelectorAll("form button") ?? []) {
    tag(button, button.getAttribute("type") === "submit" ? "machine-row-base-submit" : "machine-row-base-cancel");
  }
  for (const item of document.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]')) {
    const match = MENU_ITEMS.find(([text]) => item.textContent?.trim() === text);
    if (match) tag(item, `machine-row-base-${match[1]}`);
  }
};

export function MachineRowFixture() {
  useState(installStores);
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagRows} />
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {machineRowStates.map((state) => (
          <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
            <MachineRow
              machine={state.machine}
              controls={controlsOf(state)}
              onChange={noop}
              onPairAgain={state.pairAgain ? noop : undefined}
              onSetUpAccount={state.setUpAccount ? noop : undefined}
              account={state.account}
              accountPending={state.accountPending}
            />
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
