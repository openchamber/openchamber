import { computed, host, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ModelKeySource } from "../../src/ui/model-key-source";
import {
  modelKeySourceColumns,
  modelKeySourceFixtureControls,
  showModelKeySourceState,
} from "../../src/ui/model-key-source.states";
import type { ModelKeySourceState } from "../../src/ui/model-key-source.states";
import { probe } from "../probe";

function Frame({ state }: { state: ModelKeySourceState }) {
  const { id, width, direction, keysLocked, props } = state;
  const choice = signal(props.choice);
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <ModelKeySource
        {...props}
        testID={id}
        keysLocked={keysLocked}
        choice={choice()}
        onChange={(change) => {
          probe(`${id}:onChange`)();
          if (change.source !== undefined) probe(`${id}:source:${change.source}`)();
          if (change.envName !== undefined) probe(`${id}:env:${change.envName === "a" ? "example" : "other"}`)();
          if (change.value !== undefined) probe(`${id}:key:${change.value === "X" ? "example" : "other"}`)();
          choice.set({ ...choice(), ...change });
        }}
      />
    </View>
  );
}

export function ModelKeySourceFixture() {
  const keysLocked = signal(host.params.keysLocked === "true");
  const { policy, locale: language } = modelKeySourceFixtureControls;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      <View class="flex-row items-start gap-3">
        {modelKeySourceColumns.map((column) => (
          <View class="w-[340px] gap-3">
            {column.map((state) => {
              const visible = computed(() => showModelKeySourceState(state, keysLocked(), locale() === "ar"));
              return () => visible() ? <Frame state={state} /> : null;
            })}
          </View>
        ))}
      </View>
      <View class="flex-row gap-2">
        <Button testID={policy.id} label={policy.label} variant="outline" size="sm" pressed={keysLocked()} onPress={() => keysLocked.set(!keysLocked())} />
        <Button testID={language.id} label={language.label} variant="outline" size="sm" pressed={locale() === "ar"} onPress={() => void showLocale(locale() === "ar" ? "en" : "ar")} />
      </View>
    </View>
  );
}
