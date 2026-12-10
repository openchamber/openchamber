import { host, Scroll, signal, View } from "nsh";

import { CHAT_SCROLL_STYLE } from "@/components/chat/column/chatScrollStyle";

import { t } from "../../src/lib/i18n";
import { HydrationSkeleton } from "../../src/ui/hydration-skeleton";
import { hydrationSkeletonStates } from "../../src/ui/hydration-skeleton.states";
import { Switch } from "../../src/ui/switch";

export function HydrationSkeletonFixture() {
  const interactive = host.params.interactive === "true";
  const unitState = String(host.params.unit ?? "").replace(/^hydration-skeleton-/, "");
  const state = hydrationSkeletonStates.find(({ id }) => id === (host.params.state ?? unitState))
    ?? hydrationSkeletonStates[0];
  const waiting = signal(state.waiting);

  return (
    <View class="w-full min-h-0 shrink">
      <Scroll class="w-full min-h-0 shrink" style={{ minWidth: CHAT_SCROLL_STYLE.minWidth }}>
        <View testID="fixture" class="w-full bg-background pt-6">
          <HydrationSkeleton waiting={waiting()} freezeAt={interactive ? undefined : state.phase} />
        </View>
      </Scroll>
      {interactive ? (
        <Switch
          testID="hydration-skeleton-waiting"
          label={t("chat.leadDigest.track.waiting")}
          checked={waiting()}
          onChange={(checked) => waiting.set(checked)}
        />
      ) : null}
    </View>
  );
}
