import { host, platform, signal, View } from "nsh";

import type { AccountKeysNeed, AccountKeysPrompt } from "@/lib/account/accountKeysPrompt";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { AccountKeysDialog } from "../../src/ui/account-keys-dialog";
import {
  accountKeysDialogStates,
  accountKeysFixtureAccountId,
  accountKeysFixtureOpenKey,
} from "../../src/ui/account-keys-dialog.states";
import { Button } from "../../src/ui/button";
import { probe } from "../probe";

export function AccountKeysDialogFixture() {
  const state = accountKeysDialogStates.find(({ id }) => id === host.params.unit) ?? accountKeysDialogStates[0];
  const makePrompt = (need: AccountKeysNeed): AccountKeysPrompt => ({
    accountId: accountKeysFixtureAccountId,
    need,
    finish: (ready) => {
      probe(`finish:${accountKeysFixtureAccountId}:${need}:${ready}`)();
      prompt.set(null);
    },
  });
  const prompt = signal<AccountKeysPrompt | null>(state.need ? makePrompt(state.need) : null);
  const open = () => {
    probe("open:enrolment")();
    prompt.set(makePrompt("enrolment"));
  };
  const cancel = () => {
    probe("cancel")();
    prompt()?.finish(false);
  };

  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (state.locale !== locale()) void showLocale(state.locale);

  return (
    <View
      testID="fixture"
      class="self-start bg-background text-foreground"
      style={{ width: state.width, height: state.height, direction: state.direction }}
    >
      {locale() === state.locale ? (
        <>
          {state.need === null ? (
            <View class="items-start p-4" accessibilityElementsHidden={prompt() !== null}>
              <Button testID={`${state.id}-open`} variant="outline" label={t(accountKeysFixtureOpenKey)} onPress={open} />
            </View>
          ) : null}
          <AccountKeysDialog testID={state.id} prompt={prompt()} cancelAccountKeysPrompt={cancel} />
        </>
      ) : null}
    </View>
  );
}
