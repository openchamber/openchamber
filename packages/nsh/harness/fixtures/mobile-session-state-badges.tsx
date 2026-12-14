import { host, platform, signal, View } from "nsh";

import type { BlockingRequestKind } from "@/sync/session-request-hooks";

import { showLocale } from "../../src/lib/i18n";
import { MobileSessionGoalGlyph, MobileSessionPendingBadges, MobileSessionPendingBadgeButtons } from "../../src/ui/mobile-session-state-badges";
import { mobileSessionStateBadgesStates } from "../../src/ui/mobile-session-state-badges.states";
import { probe } from "../probe";

function BadgeFrame({ state }: { state: (typeof mobileSessionStateBadgesStates)[number] }) {
  const { id, width, direction, height } = state;
  const opened = signal<BlockingRequestKind | null>(null);
  const onOpen = (kind: BlockingRequestKind) => {
    probe(`${id}-opened-${kind}`)();
    opened.set(kind);
  };
  return (
    <View
      testID={id}
      style={{ width, height, direction }}
      class="relative flex-row items-center gap-2.5 px-2"
      focusable={false}
      onPress={state.kind === "buttons" ? probe(`${id}-row`) : undefined}
    >
      {state.kind === "goal" ? <MobileSessionGoalGlyph testID={`${id}-glyph`} {...state.props} /> : null}
      {state.kind === "pending" ? <MobileSessionPendingBadges testID={id} {...state.props} /> : null}
      {state.kind === "buttons" ? <MobileSessionPendingBadgeButtons testID={id} onOpen={onOpen} {...state.props} /> : null}
      {opened() ? <View testID={`${id}-opened-${opened()}`} class="absolute end-2 top-3.5 size-2 rounded-full bg-status-warning" /> : null}
    </View>
  );
}

export function MobileSessionStateBadgesFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(host.params.locale === "en" ? "en" : "ar");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobileSessionStateBadgesStates.map((state) => <BadgeFrame state={state} />)}
    </View>
  );
}
