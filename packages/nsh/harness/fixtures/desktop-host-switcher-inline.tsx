import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { DesktopHostSwitcherInline } from "../../src/ui/desktop-host-switcher-inline";
import {
  desktopHostSwitcherInlineLocale,
  desktopHostSwitcherInlineOpenState,
  desktopHostSwitcherInlineStates,
} from "../../src/ui/desktop-host-switcher-inline.states";
import { probe } from "../probe";

export function DesktopHostSwitcherInlineFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(desktopHostSwitcherInlineLocale);
  const startOpen = host.params.state === desktopHostSwitcherInlineOpenState.id;
  const fixtureOpen = signal<boolean>(desktopHostSwitcherInlineOpenState.props.open);

  return () => locale() === desktopHostSwitcherInlineLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {desktopHostSwitcherInlineStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="flex-row items-center" style={{ width, direction }}>
          <DesktopHostSwitcherInline
            {...props}
            testID={id}
            open={startOpen && id === desktopHostSwitcherInlineOpenState.from ? fixtureOpen() : undefined}
            onOpenChange={(open) => {
              if (startOpen && id === desktopHostSwitcherInlineOpenState.from) fixtureOpen.set(open);
              probe(`${id}:${open}`)();
            }}
          />
        </View>
      ))}
    </View>
  ) : null;
}
