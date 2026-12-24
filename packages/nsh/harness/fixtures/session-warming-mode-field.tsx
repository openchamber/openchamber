import { signal, View } from "nsh";

import { direction, showLocale } from "../../src/lib/i18n";
import { SessionWarmingModeField } from "../../src/ui/session-warming-mode-field";
import {
  SESSION_WARMING_FIELD_ID,
  SESSION_WARMING_FRAME,
  readWarmingFixtureConfig,
  warmingFixtureStates,
} from "../../src/ui/session-warming-mode-field.states";
import type { WarmingFixtureState } from "../../src/ui/session-warming-mode-field.states";
import { probe } from "../probe";

function Fixture({ state }: { state: WarmingFixtureState }) {
  const enabled = signal(state.enabled);
  const minutes = signal(state.minutes);
  if (state.locale) void showLocale(state.locale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View testID={`${SESSION_WARMING_FIELD_ID}-frame`} style={{ width: state.width ?? SESSION_WARMING_FRAME.width, direction: direction() }}>
        <View testID={SESSION_WARMING_FIELD_ID} class="@container flex-col">
          <SessionWarmingModeField
            testID={SESSION_WARMING_FIELD_ID}
            readConfig={() => readWarmingFixtureConfig(state)}
            perSessionStatus={state.status}
            perSessionEnabled={enabled()}
            perSessionMinutes={minutes()}
            onSetMode={async (mode) => {
              probe(`setMode:${mode}`)();
              enabled.set(mode === "session");
            }}
            onSetMinutes={async (scope, next) => {
              probe(`setMinutes:${scope}:${next}`)();
              if (scope === "session") minutes.set(next);
            }}
          />
        </View>
      </View>
    </View>
  );
}

export const sessionWarmingModeFieldFixtures = Object.entries(warmingFixtureStates).map(
  ([id, state]): [string, () => ReturnType<typeof Fixture>] => [id, () => <Fixture state={state} />],
);
