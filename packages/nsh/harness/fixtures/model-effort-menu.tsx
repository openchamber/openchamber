import { host, signal, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { locale, showLocale } from "../../src/lib/i18n";
import { ModelEffortMenu } from "../../src/ui/model-effort-menu";
import { effortMenuFixtureStates, effortMenuProviders } from "../../src/ui/model-effort-menu.states";
import { probe } from "../probe";

type EffortState = ReturnType<typeof effortMenuFixtureStates>[number];

function EffortFrame({ id, width, direction, props }: EffortState) {
  const variant = signal(props.variant);
  return (
    <View testID={`${id}-frame`} class="items-start" style={{ width, direction }}>
      <ModelEffortMenu
        {...props}
        testID={id}
        variant={variant()}
        onChange={(value) => {
          probe(`${id}:onChange`)();
          probe(`${id}:onChange:${value ?? "default"}`)();
          variant.set(value);
        }}
      />
    </View>
  );
}

export function ModelEffortMenuFixture() {
  useConfigStore.setState({ providers: effortMenuProviders });
  const states = effortMenuFixtureStates(String(host.params.state ?? ""));
  const language = states.length === 1 ? states[0]?.locale : undefined;
  if (language) void showLocale(language);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 pb-36 text-foreground">
      {!language || locale() === language ? states.map((entry) => <EffortFrame {...entry} />) : null}
    </View>
  );
}
