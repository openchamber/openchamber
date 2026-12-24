import { batch, host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { AccountConsentPrompt } from "../../src/ui/account-consent-prompt";
import { accountConsentPromptState } from "../../src/ui/account-consent-prompt.states";
import { probe } from "../probe";

export function AccountConsentPromptFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = accountConsentPromptState(String(host.params.state ?? host.params.unit ?? ""));
  const current = signal(state.props.current ?? null);
  const answering = signal(state.props.answering ?? null);
  const failed = signal(state.props.failed ?? false);
  if (locale() !== state.locale) void showLocale(state.locale);

  const answer = async (id: string, allow: boolean) => {
    probe(`answer:${id}:${allow}`)();
    batch(() => {
      failed.set(false);
      if (state.afterAnswer === "close") {
        current.set(null);
      } else {
        answering.set(allow);
      }
    });
  };

  return (
    <View testID="fixture" class="flex-1 w-full bg-background text-foreground" style={{ direction: state.direction }}>
      <View testID={`${state.id}-frame`} class="bg-background flex-1 w-full">
        {locale() === state.locale ? (
          <AccountConsentPrompt testID={state.id} current={current()} answering={answering()} failed={failed()} answer={answer} bottomSheet={state.bottomSheet ?? false} />
        ) : null}
      </View>
    </View>
  );
}
