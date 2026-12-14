import { host, signal, Text, View } from "nsh";

import type { SettingsTargetArea } from "@/lib/settings/machine-target";

import { showLocale } from "../../src/lib/i18n";
import { MachineCredentialLock, SettingsDirectoryContext, SettingsMachineTarget, SettingsTargetAreaContext } from "../../src/ui/settings-machine-target";
import { settingsMachineTargetStateOf, targetMachineName } from "../../src/ui/settings-machine-target.states";
import { probe } from "../probe";

function TargetContents({ id }: { id: string }) {
  const lock = MachineCredentialLock();
  const route = SettingsDirectoryContext();
  const area = SettingsTargetAreaContext();
  return (
    <View testID={`${id}-contents`} class="items-start p-2">
      <Text>{area()}</Text>
      <Text>{route() ?? "Global"}</Text>
      {lock() ? <Text>{lock()}</Text> : null}
    </View>
  );
}

export function SettingsMachineTargetFixture() {
  const state = settingsMachineTargetStateOf(String(host.params.state ?? ""));
  const local = signal(state.machine === null);
  const translated = state.direction === "rtl";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  const target = () => local() && state.machine !== null ? { machine: null, available: true, pending: false, routeDirectory: null }
    : { machine: state.machine, available: state.available, pending: state.pending ?? false, routeDirectory: state.routeDirectory };

  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      <View testID={state.id} style={{ width: state.width, height: 260, direction: state.direction }}>
        {ready() ? (
          <SettingsMachineTarget
            area={state.area}
            scope={state.scope}
            runtimeKey="fixture"
            target={target()}
            node={state.reach ? { reach: state.reach, name: targetMachineName, projectsKnown: state.projectsKnown } : undefined}
            support={state.support && state.machine ? { machine: state.machine, runtime: "fixture", status: state.support, enterpriseMode: state.enterpriseMode } : null}
            testID={`${state.id}-unavailable`}
            retryMachine={async (machine) => probe(`${state.id}:retry:${machine}`)()}
            retrySupport={probe(`${state.id}:support`)}
            refreshRecentGlobalSessions={probe(`${state.id}:refresh`)}
            onSelectTarget={(area: SettingsTargetArea, machine: string | null, directory: string | null) => {
              probe(`${state.id}:select:${area}:${machine}:${directory}`)();
              local.set(machine === null);
            }}
          >
            <TargetContents id={state.id} />
          </SettingsMachineTarget>
        ) : null}
      </View>
    </View>
  );
}
