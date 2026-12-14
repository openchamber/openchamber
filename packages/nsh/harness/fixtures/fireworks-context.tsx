import { effect, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { FireworksProvider, useFireworksCelebration } from "../../src/ui/fireworks-context";
import {
  FIREWORKS_CONTEXT_DISMISS_KEY,
  FIREWORKS_CONTEXT_FRAME_HEIGHT,
  FIREWORKS_CONTEXT_LOCALE,
  FIREWORKS_CONTEXT_TRIGGER_KEY,
  fireworksContextStates,
} from "../../src/ui/fireworks-context.states";
import { probe } from "../probe";

type State = (typeof fireworksContextStates)[number];

function Triggers({ state }: { state: State }) {
  const { triggerFireworks, dismissFireworks } = useFireworksCelebration();
  const triggerProbe = probe(`${state.id}-trigger`);
  const dismissProbe = probe(`${state.id}-dismiss`);
  effect(() => {
    if (state.initialOptions) triggerFireworks(state.initialOptions);
  });
  return (
    <View class="flex-row items-start gap-2 p-2">
      <Button
        testID={`${state.id}-trigger`}
        variant="ghost"
        size="xs"
        label={t(state.triggerKey ?? FIREWORKS_CONTEXT_TRIGGER_KEY)}
        disabled={state.disabled}
        onPress={() => {
          triggerProbe();
          triggerFireworks(state.options);
        }}
      />
      <Button
        testID={`${state.id}-dismiss`}
        variant="ghost"
        size="xs"
        label={t(FIREWORKS_CONTEXT_DISMISS_KEY)}
        disabled={state.disabled}
        onPress={() => {
          dismissProbe();
          dismissFireworks();
        }}
      />
    </View>
  );
}

export function FireworksProviderFixture() {
  void showLocale(FIREWORKS_CONTEXT_LOCALE);
  return (
    <View testID="fixture" class="self-start h-[800px] w-[1280px] items-start gap-2 bg-background p-4 text-foreground">
      {locale() === FIREWORKS_CONTEXT_LOCALE && fireworksContextStates.map((state) => (
        <View
          testID={state.id}
          class="shrink-0 bg-background"
          style={{ width: state.width, height: FIREWORKS_CONTEXT_FRAME_HEIGHT, direction: state.direction }}
        >
          {state.outsideProvider ? <Triggers state={state} /> : (
            <FireworksProvider {...state.props} testID={`${state.id}-overlay`}>
              {state.empty ? null : <Triggers state={state} />}
            </FireworksProvider>
          )}
        </View>
      ))}
    </View>
  );
}
