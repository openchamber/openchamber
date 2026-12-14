import { host, platform, signal, Text, View } from "nsh";

import ar from "../../src/lib/i18n/catalogs/ar.json";
import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ReadOnlyPromptBanner } from "../../src/ui/read-only-prompt-banner";
import { actionLabelKey, leadingLabelKey, readOnlyPromptBannerStates, stopLabelKey } from "../../src/ui/read-only-prompt-banner.states";
import type { ReadOnlyPromptBannerState } from "../../src/ui/read-only-prompt-banner.states";
import { probe } from "../probe";

function Frame({ state }: { state: ReadOnlyPromptBannerState }) {
  const { id, width, direction, text, stop, leading, action, offline } = state;
  const translate = (key: Exclude<typeof text, ""> | typeof stopLabelKey | typeof leadingLabelKey | typeof actionLabelKey) =>
    direction === "rtl" ? ar[key] : t(key);
  const stopped = signal(false);
  const actionTaken = signal(false);

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <ReadOnlyPromptBanner
        testID={id}
        text={text ? translate(text) : ""}
        offline={offline}
        chatWidth={state.wider ? "wider" : "standard"}
        paddingScale={state.paddingScale}
        stopLabel={stop === "named" ? translate(stopLabelKey) : undefined}
        onStop={stop && !stopped() ? () => {
          probe(`${id}:onStop`)();
          stopped.set(true);
        } : undefined}
        leading={leading ? <Text>{translate(leadingLabelKey)}</Text> : undefined}
        action={action && !actionTaken() ? (
          <Button
            testID={`${id}-action`}
            size="sm"
            variant="ghost"
            label={translate(actionLabelKey)}
            onPress={() => {
              probe(`${id}:action`)();
              actionTaken.set(true);
            }}
          />
        ) : undefined}
      />
    </View>
  );
}

function BannerFixture({ offline: initialOffline }: { offline: boolean }) {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const offline = signal(initialOffline);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <Button testID="read-only-prompt-banner-connection-toggle" size="sm" variant="outline" label={offline() ? "Connect" : "Disconnect"} onPress={() => offline.set(!offline())} />
      {readOnlyPromptBannerStates.map((state) => Boolean(state.offline) === offline() ? <Frame state={state} /> : null)}
    </View>
  );
}

export function ReadOnlyPromptBannerFixture() {
  return <BannerFixture offline={false} />;
}

export function ReadOnlyPromptBannerOfflineFixture() {
  return <BannerFixture offline />;
}
