import { host, platform, signal, View } from "nsh";

import { restorePrWatches, takePrWatches, usePrWatchStore } from "@/sync/pr-watch";

import { showLocale, t } from "../../src/lib/i18n";
import { PullRequestWatchStrip } from "../../src/ui/pull-request-watch-strip";
import {
  pullRequestWatchStripStates,
  watchFixtureLocale,
  watchFixtureSessions,
  watchFixtureTerm,
  watchFixtureToastId,
} from "../../src/ui/pull-request-watch-strip.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function PullRequestWatchStripFixture() {
  usePrWatchStore.setState({ bySession: watchFixtureSessions() });
  const ready = signal(false);
  void showLocale(watchFixtureLocale).then((loaded) => ready.set(loaded));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  const stop = async (sessionId: string, url?: string) => {
    const state = pullRequestWatchStripStates.find(({ id }) => id === sessionId);
    if (!state) throw new Error("Unknown watch fixture session");
    probe(`${sessionId}:${url ?? "all"}`)();
    const taken = takePrWatches(sessionId, url);
    if (!state.stopFails) return;
    if (taken) restorePrWatches(taken);
    throw new Error("Stop request failed");
  };

  return (
    <If when={ready()}>
      <View testID="fixture" class="self-start items-start gap-3 bg-background px-4 pb-4 pt-12 text-foreground antialiased">
        {pullRequestWatchStripStates.map(({ id, width, direction, props }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <PullRequestWatchStrip
              {...props}
              testID={id}
              changeRequestTermOfUrl={watchFixtureTerm}
              stopPrWatch={host.params.disabled === "true" ? undefined : stop}
            />
          </View>
        ))}
        <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": watchFixtureToastId }} />
      </View>
    </If>
  );
}
