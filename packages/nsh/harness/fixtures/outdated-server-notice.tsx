import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { OutdatedServerNotice } from "../../src/ui/outdated-server-notice";
import type { OutdatedServerNoticeProps } from "../../src/ui/outdated-server-notice";
import { initialNoticeOffer, noticeLocale, outdatedServerNoticeColumns } from "../../src/ui/outdated-server-notice.states";
import { probe } from "../probe";

function NoticeFrame({ state }: { state: (typeof outdatedServerNoticeColumns)[number][number] }) {
  const webState = signal<"idle" | "updating">("idle");
  const check: NonNullable<OutdatedServerNoticeProps["checkConnectedServerForUpdates"]> = async (abort) => {
    probe(`${state.id}-check`)();
    if (state.result === "pending") {
      return new Promise((_, reject) => {
        if (abort.aborted) reject(abort.reason);
        else abort.addEventListener("abort", () => reject(abort.reason), { once: true });
      });
    }
    if ("error" in state.result) throw state.result.error === null ? null : new Error(state.result.error);
    return state.result.info;
  };
  return (
    <View testID={`${state.id}-frame`} class="text-center" style={{ width: state.width, direction: state.direction }}>
      <OutdatedServerNotice
        testID={state.id}
        version={state.version}
        initialOffer={initialNoticeOffer(state)}
        checkConnectedServerForUpdates={check}
        webUpdate={{
          webState: webState(),
          onWebUpdate: () => {
            probe(`${state.id}-install`)();
            webState.set("updating");
          },
          onOpenExternal: (url) => probe(`${state.id}-release:${url}`)(),
        }}
      />
    </View>
  );
}

export function OutdatedServerNoticeFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(noticeLocale);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === noticeLocale ? outdatedServerNoticeColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <NoticeFrame state={state} />)}
        </View>
      )) : null}
    </View>
  );
}
