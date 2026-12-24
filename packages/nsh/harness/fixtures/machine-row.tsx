import { View } from "nsh";

import { machineUpdateSupport } from "@/lib/locations/machine-update";
import type { Machine } from "@/lib/locations/nodes-api";

import { t } from "../../src/lib/i18n";
import { MachineRow } from "../../src/ui/machine-row";
import type { MachineCheckout, MachineLocalProject, MachineWindowControls } from "../../src/ui/machine-row";
import { machineOf, machineRowLocalProject, machineRowNodeProject, machineRowStates } from "../../src/ui/machine-row.states";
import type { MachineRowState } from "../../src/ui/machine-row.states";
import { probe } from "../probe";

const hubDetailsOf = (machine: Machine) => {
  const word = t("settings.machines.reachedBy.ssh");
  return {
    compactText: [word, machine.last?.version].filter(Boolean).join(" · "),
    title: machine.routes.map((route) => `${word}: ${route.label}`).join("\n"),
  };
};

const visibleProjectsOf = (machine: Machine) => {
  const kept = new Set(machine.satellite.map((project) => project.identity));
  return (machine.projects ?? []).filter((project) => !project.identity || !kept.has(project.identity));
};

const controlsOf = (state: MachineRowState): MachineWindowControls[] => state.windows.map((window, index) => ({
  label: window.label,
  address: window.address,
  status: { reach: window.reach, text: window.statusText },
  isDefault: window.isDefault,
  switchTo: probe(`${state.id}:window-${index}:switchTo`),
  openWindow: probe(`${state.id}:window-${index}:openWindow`),
  setDefault: probe(`${state.id}:window-${index}:setDefault`),
  edit: probe(`${state.id}:window-${index}:edit`),
  remove: async () => probe(`${state.id}:window-${index}:remove`)(),
}));

const localProjects: MachineLocalProject[] = [{
  id: machineRowLocalProject.id,
  label: machineRowLocalProject.label,
  normalizedPath: machineRowLocalProject.path,
  displayLabel: machineRowLocalProject.label,
}];

const checkouts: MachineCheckout[] = localProjects.map((project) => ({
  directory: machineRowNodeProject.directory,
  machinePath: machineRowNodeProject.path,
  project,
}));

export function MachineRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {machineRowStates.map((state) => {
        const machine = state.machine;
        return (
          <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
            <MachineRow
              testID={state.id}
              machine={machine}
              controls={controlsOf(state)}
              onChange={(machineId) => probe(`${state.id}:onChange:${machineId}`)()}
              onPairAgain={state.pairAgain ? probe(`${state.id}:onPairAgain`) : undefined}
              onSetUpAccount={state.setUpAccount ? probe(`${state.id}:onSetUpAccount`) : undefined}
              account={state.account}
              accountPending={state.accountPending}
              hubDetails={machine?.linked ? hubDetailsOf(machine) : null}
              notice={state.notice}
              localProjects={localProjects}
              nodeProjects={state.checkout ? [{ path: machineRowNodeProject.path, identity: machineRowNodeProject.identity }] : undefined}
              checkouts={state.checkout ? checkouts : undefined}
              revealMachineCheckout={(project) => probe(`${state.id}:reveal:${project.id}`)()}
              openMachineWorkDialog={(request) => probe(`${state.id}:addProject:${request.machineId}`)()}
              projects={machine?.linked ? visibleProjectsOf(machine) : []}
              machineError={state.errorKey && machine ? { text: t(state.errorKey), diagnostic: machine.error ?? undefined } : undefined}
              machineUpdate={(hub) => ({
                state: () => {
                  const linked = hub();
                  return linked ? { support: machineUpdateSupport(linked) } : {};
                },
                request: (target) => probe(`${state.id}:requestUpdate:${target.id}`)(),
              })}
              retryMachine={async (machineId) => {
                probe(`${state.id}:retry:${machineId}`)();
                return { node: machine ?? machineOf({}) };
              }}
              removeMachine={async (machineId) => {
                probe(`${state.id}:remove:${machineId}`)();
                return { revoked: true };
              }}
              updateMachine={async (machineId, input) => {
                probe(`${state.id}:update:${machineId}:${Object.keys(input).join(",")}`)();
                return { ok: true };
              }}
            />
          </View>
        );
      })}
    </View>
  );
}
