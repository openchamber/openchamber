import { host, signal, View } from "nsh";

import { usageDisplay } from "../../src/app/settings-pages/usage-display";
import { Button } from "../../src/ui/button";
import { UsagePage } from "../../src/ui/usage-page";
import { usageFrameHeight, usageMachineID, usageMachineName, usageModelNames, usagePageStates, usageScope } from "../../src/ui/usage-page.states";
import type { UsagePageState } from "../../src/ui/usage-page.states";
import { probe } from "../probe";

function UsageFrame({ state }: { state: UsagePageState }) {
  const selected = signal(state.selected);
  const dropdown = signal(state.selected ? [state.selected] : []);
  const modelSelections = signal<Record<string, string[]>>({ "opencode-go": usageModelNames.slice(0, 1) });
  const record = (name: string, value: string) => probe(`usage-page:${name}:${value}`)();
  const machine = state.reach ? { machine: usageMachineID, online: state.reach === "online", name: usageMachineName, reach: state.reach } : undefined;
  return (
    <View testID="usage-page-frame" style={{ width: state.width ?? 350, height: usageFrameHeight, direction: state.direction ?? "ltr" }}>
      <UsagePage testID="usage-page" usageMachine={machine} scope={usageScope(state)}
        display={usageDisplay({ displayMode: "usage", resetDisplay: "absolute" }, "auto")}
        selectedProviderId={selected()} setSelectedProvider={selected.set}
        providers={state.result ? [{ id: state.result.providerId, name: state.result.providerName }] : []}
        dropdownProviderIds={dropdown()} setProviderInDropdown={(id, checked) => {
          const next = checked ? [...new Set([...dropdown(), id])] : dropdown().filter((provider) => provider !== id);
          dropdown.set(next);
          record("dropdown", JSON.stringify([id, checked]));
          return next;
        }}
        selectedModels={modelSelections()} setSelectedModels={(id, names) => {
          modelSelections.set({ ...modelSelections(), [id]: names });
          record("models", JSON.stringify([id, names]));
        }}
        persistSettings={(settings) => record("persist", JSON.stringify(settings))}
        onRetryMachine={(target) => record("retry", JSON.stringify(target))} />
    </View>
  );
}

export function UsagePageFixture() {
  const state = signal(usagePageStates.find(({ id }) => host.params.only === id) ?? usagePageStates[0]);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {host.params.only ? null : (
        <View class="max-w-[350px] flex-row flex-wrap gap-1">
          {usagePageStates.map((item) => <Button testID={`usage-case-${item.id}`} variant="outline" size="sm" label={item.id} onPress={() => state.set(item)} />)}
        </View>
      )}
      {usagePageStates.map((item) => state() === item ? <UsageFrame state={item} /> : null)}
    </View>
  );
}
