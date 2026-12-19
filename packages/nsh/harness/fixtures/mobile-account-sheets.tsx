import { batch, host, platform, signal, Text, View } from "nsh";

import { direction, locale, showLocale } from "../../src/lib/i18n";
import { MobileAccountSheets } from "../../src/ui/mobile-account-sheets";
import {
  mobileAccountSheetsIds as ids,
  mobileAccountSheetsStates as states,
} from "../../src/ui/mobile-account-sheets.states";
import type { MobileAccountSheetsState } from "../../src/ui/mobile-account-sheets.states";
import { probe } from "../probe";

type Prompt = { accountId: string; need: NonNullable<MobileAccountSheetsState["keys"]>; finish: (ready: boolean) => void };
type Ask = { blocked: boolean };

export function MobileAccountSheetsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const prompt = signal<Prompt | null>(null);
  const ask = signal<Ask | null>(null);
  let permission: MobileAccountSheetsState["permission"];

  const finish = (ready: boolean) => {
    probe(`keys:finish:${ready}`)();
    prompt.set(null);
  };
  const setNotificationsAsk = (next: Ask | null) => {
    probe(next === null ? "ask:clear" : `ask:blocked:${next.blocked}`)();
    ask.set(next);
  };
  const turnOnPhoneNotifications = async (): Promise<"on" | "blocked" | "error"> => {
    probe("ask:turn-on")();
    if (permission === "pending") return new Promise(() => {});
    return permission ?? "error";
  };
  const open = async (state: MobileAccountSheetsState) => {
    if (locale() !== state.locale && !(await showLocale(state.locale))) return;
    permission = state.permission;
    const need = state.keys;
    batch(() => {
      prompt.set(need ? { accountId: "fixture-account", need, finish } : null);
      ask.set(state.notifications ? { blocked: state.notifications === "blocked" } : null);
    });
  };

  return (
    <View testID="fixture" class="w-full max-w-[452px] gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: direction() }}>
      {states.map((state) => (
        <View
          testID={state.id}
          role="button"
          accessibilityLabel={state.label}
          class="h-8 w-full shrink-0 justify-center self-start rounded-md bg-muted/30 px-2"
          style={{ maxWidth: state.width }}
          onPress={() => void open(state)}
        >
          <Text class="text-[16px] leading-[24px]">{state.label}</Text>
        </View>
      ))}
      {!prompt() && !ask() ? <View testID={ids.closed} class="h-px w-px" /> : null}
      {ask()?.blocked ? <View testID={ids.blocked} class="h-px w-px" /> : null}
      <MobileAccountSheets
        keysSheet={{
          get prompt() { return prompt(); },
          cancelAccountKeysPrompt: () => prompt()?.finish(false),
          testID: ids.keys,
        }}
        notificationsAsk={{
          get ask() { return ask(); },
          setNotificationsAsk,
          declinePhoneNotificationsAsk: probe("ask:decline"),
          turnOnPhoneNotifications,
          testID: ids.notifications,
        }}
      />
    </View>
  );
}
