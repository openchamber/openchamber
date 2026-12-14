import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { ChangeScopeSelector } from "../../src/ui/change-scope-selector";
import { changeScopeFixtureStates } from "../../src/ui/change-scope-selector.states";
import type { changeScopeSelectorStates } from "../../src/ui/change-scope-selector.states";
import { probe } from "../probe";

function ScopeFrame({ state }: { state: typeof changeScopeSelectorStates[number] }) {
  const scope = signal(state.props.scope);
  const historicalTurn = signal(state.props.historicalTurn);
  const onScopeChange = state.readOnly ? undefined : (next: typeof state.props.scope) => {
    probe(`${state.id}:onScopeChange`)();
    probe(`${state.id}:onScopeChange:${next}`)();
    scope.set(next);
    historicalTurn.set(null);
  };
  return (
    <View testID={`${state.id}-frame`} class="items-start" style={{ width: state.width, direction: state.direction }}>
      <ChangeScopeSelector
        {...state.props}
        testID={state.id}
        scope={scope()}
        historicalTurn={historicalTurn()}
        hideTriggerCount={state.compact}
        defaultOpen={state.open}
        onScopeChange={onScopeChange}
      />
    </View>
  );
}

export function ChangeScopeSelectorFixture() {
  const states = changeScopeFixtureStates(String(host.params.state ?? ""));
  const translated = states.length === 1 && states[0].translated;
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then((loaded) => ready.set(loaded));
  return (
    <View testID="fixture" class="self-start min-w-[352px] min-h-[300px] items-start gap-1.5 bg-background p-4 text-foreground antialiased">
      {ready() ? states.map((state) => <ScopeFrame state={state} />) : null}
      <View testID="change-scope-selector-outside" class="w-8 h-4" onPress={probe("change-scope-selector-outside")} />
    </View>
  );
}
