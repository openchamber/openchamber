import { host, platform, signal, View } from "nsh";
import type { AccountKeysPrompt } from "@/lib/account/accountKeysPrompt";

import { showLocale } from "../../src/lib/i18n";
import { MobileAccountKeysSheet } from "../../src/ui/mobile-account-keys-sheet";
import { mobileAccountKeysSheetState } from "../../src/ui/mobile-account-keys-sheet.states";
import { probe } from "../probe";

export function MobileAccountKeysSheetFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = mobileAccountKeysSheetState(String(host.params.state ?? host.params.unit ?? ""));
  const ready = signal(state.locale === "en");
  if (state.locale !== "en") {
    void showLocale(state.locale).then((loaded) => ready.set(loaded));
  }
  const finished = (value: boolean) => {
    probe(`finish:${value}`)();
    prompt.set(null);
  };
  const prompt = signal<AccountKeysPrompt | null>(state.props.prompt && { ...state.props.prompt, finish: finished });

  return (
    <View testID="fixture" class="h-full w-full bg-background text-foreground antialiased" style={{ direction: state.direction }}>
      <View testID={state.id} class="h-full w-full" style={{ maxWidth: state.width }}>
        {ready() ? (
          <MobileAccountKeysSheet
            prompt={prompt()}
            cancelAccountKeysPrompt={() => {
              const active = prompt();
              if (!active) return;
              probe("cancel")();
              active.finish(false);
            }}
          />
        ) : null}
      </View>
    </View>
  );
}
