import { cleanup, host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { BackgroundWorkButton } from "../../src/ui/background-work-button";
import { backgroundWorkButtonStates } from "../../src/ui/background-work-button.states";
import type { BackgroundWorkButtonState } from "../../src/ui/background-work-button.states";
import { probe } from "../probe";

function WorkButtonCase({ state, autoFocus }: { state: BackgroundWorkButtonState; autoFocus: boolean }) {
  const { id, width, direction, className, shortcut, disabled } = state;
  const pressed = signal(false);
  const onClick = probe(`${id}:onClick`);
  let focusTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => clearTimeout(focusTimer));

  return (
    <View
      testID={`${id}-frame`}
      class="relative flex-row items-center justify-center"
      style={{ width, direction }}
      focusable={false}
      onPress={id === "background-work-button-base" ? probe(`${id}:parent`) : undefined}
    >
      <BackgroundWorkButton
        testID={id}
        className={className}
        shortcut={shortcut}
        disabled={disabled}
        ref={autoFocus ? (view) => { focusTimer = setTimeout(() => view.focus(), 0); } : undefined}
        onClick={() => {
          onClick();
          pressed.set(true);
        }}
      />
      {pressed() ? <View testID={`${id}-pressed`} class="absolute top-0 start-0 size-1" /> : null}
    </View>
  );
}

export function BackgroundWorkButtonFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const translated = host.params.locale !== "en";
  const ready = signal(!translated);
  if (translated) void showLocale("fr").then(() => ready.set(true));
  const requested = backgroundWorkButtonStates.find((state) => state.id === host.params.unit);
  const states = requested ? [requested] : backgroundWorkButtonStates;
  return () => ready() ? (
    <View testID="fixture" class="self-start items-start gap-12 bg-background p-16 text-foreground">
      {states.map((state) => (
        <WorkButtonCase state={state} autoFocus={state.focused === true && host.params.interactive !== "true"} />
      ))}
    </View>
  ) : null;
}
