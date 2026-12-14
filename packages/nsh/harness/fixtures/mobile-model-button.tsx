import { useConfigStore } from "@/stores/useConfigStore";
import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { MobileModelButton } from "../../src/ui/mobile-model-button";
import { mobileModelButtonConfig, mobileModelButtonLocale, mobileModelButtonStates } from "../../src/ui/mobile-model-button.states";
import { probe } from "../probe";

function ModelButtonStates() {
  const opened = signal<string | null>(null);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileModelButtonStates.map(({ id, width, direction, disabled, props }) => (
        <View testID={`${id}-frame`} class="relative flex-row" style={{ width, direction }} disabled={disabled}>
          <MobileModelButton
            testID={id}
            {...props}
            onOpenModel={() => {
              probe(`${id}:onOpenModel`)();
              opened.set(id);
            }}
          />
          {opened() === id
            ? <View testID={`${id}-opened`} class="absolute end-0 top-2.5 size-2 rounded-full bg-primary" />
            : null}
        </View>
      ))}
    </View>
  );
}

export function MobileModelButtonFixture() {
  useConfigStore.setState(mobileModelButtonConfig);
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(mobileModelButtonLocale);
  return () => locale() === mobileModelButtonLocale ? <ModelButtonStates /> : null;
}
