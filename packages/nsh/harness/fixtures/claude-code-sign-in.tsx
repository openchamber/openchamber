import { host, platform, Text, View } from "nsh";
import { hasClaudeConnection } from "@/components/sections/usage/claudeConnection";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { ClaudeCodeSignIn } from "../../src/ui/claude-code-sign-in";
import type { ClaudeCodeSignInLookup } from "../../src/ui/claude-code-sign-in";
import { claudeCodeSignInLocale, claudeCodeSignInStates } from "../../src/ui/claude-code-sign-in.states";
import type { ClaudeCodeSignInState } from "../../src/ui/claude-code-sign-in.states";
import { probe } from "../probe";

function lookupFor(state: ClaudeCodeSignInState): ClaudeCodeSignInLookup {
  if (state.read === "loading" || state.read === "failed") return { state: state.read };
  return {
    state: "ready",
    hasClaudeConnection: hasClaudeConnection(state.integrations),
    signInMethods: state.signInMethods,
  };
}

function NotConfigured({ id }: { id: string }) {
  return (
    <>
      <Text testID={`${id}-fallback-title`} class="text-start text-[13.5px] leading-[20px] font-medium text-status-warning">
        {t("settings.usage.page.state.providerNotConfiguredTitle")}
      </Text>
      <Text testID={`${id}-fallback-description`} class="mt-1 text-start text-[12.5px] leading-[18px] text-status-warning/80">
        {t("settings.usage.page.state.providerNotConfiguredDescription")}
      </Text>
    </>
  );
}

export function ClaudeCodeSignInFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(claudeCodeSignInLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <If when={locale() === claudeCodeSignInLocale}>
        {claudeCodeSignInStates.map((state) => (
          <View testID={state.id} style={{ width: state.width, direction: state.direction }}>
            <ClaudeCodeSignIn
              testID={state.id}
              lookup={lookupFor(state)}
              notConnected={state.fallback === "not-configured"
                ? <NotConfigured id={state.id} />
                : state.fallback === "null" ? null : undefined}
              onSignedIn={probe(`${state.id}:onSignedIn`)}
            />
          </View>
        ))}
      </If>
    </View>
  );
}
