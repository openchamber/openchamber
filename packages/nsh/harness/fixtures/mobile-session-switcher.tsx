import { host, View } from "nsh";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../src/lib/i18n";
import { MobileSessionSwitcher } from "../../src/ui/mobile-session-switcher";
import {
  SWITCHER_ID,
  SWITCHER_RUNNING_SESSION,
  SWITCHER_TABLET_ANCHOR_LEFT,
  switcherItems,
  switcherMarkedUnread,
  switcherSessions,
  switcherUnread,
  switcherVariantOf,
} from "../../src/ui/mobile-session-switcher.states";
import { probe } from "../probe";

export function MobileSessionSwitcherFixture() {
  useSessionUIStore.setState({ currentSessionId: "ses_1" });
  const variant = switcherVariantOf(String(host.params.variant ?? ""));
  const sessionOf = (sessionId: string) => switcherSessions.find((entry) => entry.id === sessionId);
  return (
    <View testID="fixture" class="relative h-[700px] w-[390px] bg-background text-foreground antialiased">
      <MobileSessionSwitcher
        testID={SWITCHER_ID}
        open
        onClose={probe("close")}
        items={variant === "empty" ? [] : switcherItems}
        isTabletLayout={variant === "tablet"}
        anchorLeft={variant === "tablet" ? SWITCHER_TABLET_ANCHOR_LEFT : null}
        rowState={(sessionId) => {
          const entry = sessionOf(sessionId);
          return {
            unread: entry ? switcherUnread(entry) : false,
            markedUnread: entry ? switcherMarkedUnread(entry) : false,
            turnActivity: variant === "running" && sessionId === SWITCHER_RUNNING_SESSION ? "running" : null,
            hasActivityDuration: false,
          };
        }}
        onShown={probe("shown")}
        timeLabel={(session) => t("common.relative.yearsAgoCompact", { count: Math.floor((Date.now() - (session.time?.updated ?? 0)) / (365 * 24 * 60 * 60_000)) })}
      />
    </View>
  );
}
