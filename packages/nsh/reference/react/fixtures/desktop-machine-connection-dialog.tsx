import { useState } from "react";

import { DesktopMachineConnectionDialog, type DesktopConnectionMethod } from "@/components/sections/remote-instances/DesktopMachineConnectionDialog";
import { I18nProvider } from "@/lib/i18n";

import { DESKTOP_MACHINE_DIALOG_STATE_PARAM, desktopMachineConnectionDialogStates, desktopMachineConnectionMethods } from "../../../src/ui/desktop-machine-connection-dialog.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = desktopMachineConnectionDialogStates.find((candidate) => candidate.id === new URLSearchParams(window.location.search).get(DESKTOP_MACHINE_DIALOG_STATE_PARAM))
  ?? desktopMachineConnectionDialogStates[0];

function tagParts(root: HTMLElement) {
  if (!state) return;
  const popup = root.querySelector('[data-slot="dialog-content"]');
  popup?.setAttribute("data-testid", state.id);
  const group = popup?.querySelector('[role="group"]');
  group?.setAttribute("data-testid", `${state.id}-methods`);
  group?.querySelectorAll(":scope button").forEach((chip, index) => {
    const value = desktopMachineConnectionMethods[index];
    if (value) chip.setAttribute("data-testid", `${state.id}-methods-${value}`);
  });
  for (const value of desktopMachineConnectionMethods) {
    root.querySelector(`[data-testid="${state.id}-form-${value}"]`)?.parentElement?.setAttribute("data-testid", `${state.id}-panel-${value}`);
  }
}

export function DesktopMachineConnectionDialogFixture() {
  const [method, setMethod] = useState<DesktopConnectionMethod | null>(state?.method ?? null);
  if (!state) return null;
  return (
    <I18nProvider>
      <PortalsInFixture />
      <Tagger apply={tagParts} />
      <div dir={state.direction} style={{ width: 1280, height: 800 }}>
        <DesktopMachineConnectionDialog method={method} importing={state.importing} saving={state.saving} onSelect={setMethod} onClose={() => setMethod(null)}>
          {(value) => <span data-testid={`${state.id}-form-${value}`}>{`${value} form`}</span>}
        </DesktopMachineConnectionDialog>
      </div>
    </I18nProvider>
  );
}
