import { host, signal, View, windowSize } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { MobileConnectionWelcome } from "../../src/ui/mobile-connection-welcome";
import { mobileConnectionWelcomeLocale, mobileConnectionWelcomeStates } from "../../src/ui/mobile-connection-welcome.states";
import { probe } from "../probe";

export function MobileConnectionWelcomeFixture() {
  const selected = host.params.state;
  const states = mobileConnectionWelcomeStates.filter(({ id }) => !selected || id === selected);
  const ready = signal(false);
  void showLocale(mobileConnectionWelcomeLocale).then((loaded) => ready.set(loaded));

  return (
    <>
      {ready() ? (
        <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background text-foreground antialiased" style={{ direction: "ltr" }}>
          {states.map(({ id, width, direction, props }) => (
            <View testID={id} class="shrink-0 bg-background" style={{ width, height: windowSize().height, direction }}>
              <MobileConnectionWelcome {...props} onConnected={probe(`${id}:onConnected`)} />
            </View>
          ))}
        </View>
      ) : null}
    </>
  );
}
