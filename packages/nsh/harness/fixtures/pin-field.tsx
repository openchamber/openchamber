import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { PinField } from "../../src/ui/pin-field";
import { pinFieldStates, type PinFieldState } from "../../src/ui/pin-field.states";
import { probe } from "../probe";

function Frame({ state }: { state: PinFieldState }) {
  const { id, width, direction, props, afterComplete } = state;
  const disabled = signal(props.disabled);
  const invalid = signal(props.invalid);
  const resetKey = signal(props.resetKey);
  const completed = probe(`${id}:onComplete`);
  return (
    <View testID={`${id}-frame`} class="items-stretch" style={{ width, direction }}>
      <PinField
        testID={id}
        disabled={disabled()}
        invalid={invalid()}
        resetKey={resetKey()}
        onComplete={(pin) => {
          completed();
          probe(`${id}:pin:${pin}`)();
          if (afterComplete === "disable") disabled.set(true);
          if (afterComplete === "reset") {
            invalid.set(true);
            resetKey.set((resetKey() ?? 0) + 1);
          }
        }}
      />
    </View>
  );
}

export function PinFieldFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale("ar");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {pinFieldStates.map((state) => <Frame state={state} />)}
    </View>
  );
}
