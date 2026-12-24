import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ReceivedPagesTab } from "../../src/ui/received-pages-tab";
import { first, RECEIVED_UNIT, receivedState } from "../../src/ui/received-pages-tab.states";
import { probe } from "../probe";

export function ReceivedPagesTabFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = receivedState(String(host.params.unit ?? ""));
  const pages = signal(state.pages);
  const error = signal(state.error ?? null);
  const shown = signal(true);
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  const retry = () => { error.set(null); pages.set([first]); };
  return () => ready() ? (
    <View testID="fixture" class="bg-background" style={{ width: state.width ?? 400, height: 400, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      {state.revisit ? <Button testID="received-toggle" label="Toggle Pages" onPress={() => shown.set(!shown())} /> : null}
      <View class="min-h-0 flex-1">
        {shown() ? (
          <ReceivedPagesTab
            testID={RECEIVED_UNIT}
            pages={pages()}
            openReceivedPage={(id, title) => probe(`received:${id}:${title}`)()}
            openSession={(session) => probe(`session:${session}`)()}
            listProps={{ receivedPages: pages(), waitingShown: Boolean(state.waiting?.length), waitingPages: state.waiting ?? [], receivedPagesError: error(), receivedPagesTurnedOff: state.turnedOff, reloadReceivedPages: retry, testID: `${RECEIVED_UNIT}-list` }}
          />
        ) : null}
      </View>
    </View>
  ) : null;
}
