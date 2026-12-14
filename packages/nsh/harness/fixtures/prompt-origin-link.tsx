import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { PromptOriginLink } from "../../src/ui/prompt-origin-link";
import { promptOriginLinkFixtureLocale, promptOriginLinkStates } from "../../src/ui/prompt-origin-link.states";
import { probe } from "../probe";

export function PromptOriginLinkFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const requestedLocale = promptOriginLinkFixtureLocale(String(host.params.locale ?? ""));
  void showLocale(requestedLocale);
  const openedSession = signal<string | null>(null);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-muted-foreground text-[12px] leading-[17px] antialiased">
      {locale() === requestedLocale ? promptOriginLinkStates.map(({ id, width, direction, origin, liveTitle }) => (
        <View
          testID={`${id}-frame`}
          class="flex-row items-center justify-end"
          style={{ width, direction }}
          focusable={false}
          onPress={id === "prompt-origin-link-base" ? probe("parent") : undefined}
        >
          <PromptOriginLink
            testID={id}
            origin={origin}
            liveTitle={liveTitle}
            openSessionLink={(sessionId, messageId) => {
              probe(`open:${sessionId}:${messageId}`)();
              openedSession.set(sessionId);
            }}
          />
        </View>
      )) : null}
      {openedSession() ? <View testID={`prompt-origin-link-opened-${openedSession()}`} class="size-1 bg-foreground" /> : null}
    </View>
  );
}
