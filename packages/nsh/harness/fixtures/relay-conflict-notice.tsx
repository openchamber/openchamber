import { host, platform, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { RelayConflictNotice } from "../../src/ui/relay-conflict-notice";
import { fixtureClientAuth, RELAY_NOTICE_LOCALE, relayConflictNoticeStates } from "../../src/ui/relay-conflict-notice.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function RelayConflictNoticeFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(RELAY_NOTICE_LOCALE);
  const fixtures = relayConflictNoticeStates.map((state) => ({
    ...state,
    clientAuth: fixtureClientAuth(state, probe(`read:${state.id}`), probe(`reset:${state.id}`)),
  }));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {locale() === RELAY_NOTICE_LOCALE ? fixtures.map(({ id, width, direction, clientAuth }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <RelayConflictNotice testID={id} clientAuth={clientAuth} />
        </View>
      )) : null}
      <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": "relay-conflict-notice-feedback" }} />
    </View>
  );
}
