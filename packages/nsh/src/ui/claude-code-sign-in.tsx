import { Text, View } from "nsh";
import type { JSX } from "nsh";
import type { SignInMethod } from "@/components/sections/providers/providerAuth";

import { t } from "../lib/i18n";
import { ProviderOAuthMethods } from "./provider-o-auth-methods";

export type ClaudeCodeSignInLookup =
  | { state: "loading" | "failed" }
  | { state: "ready"; hasClaudeConnection: boolean; signInMethods: SignInMethod[] };

export type ClaudeCodeSignInProps = {
  onSignedIn: () => void | Promise<void>;
  notConnected?: JSX.Element;
  lookup?: ClaudeCodeSignInLookup;
  testID?: string;
};

const SIGN_IN_COMMAND = "claude auth login";

export function ClaudeCodeSignIn(props: ClaudeCodeSignInProps) {
  const methods = () => {
    const lookup = props.lookup;
    return lookup?.state === "ready" ? lookup.signInMethods : [];
  };
  const showNotConnected = () =>
    props.lookup?.state === "ready" && !props.lookup.hasClaudeConnection && props.notConnected !== undefined;

  return (
    <If when={props.lookup !== undefined && props.lookup.state !== "loading"} else={props.lookup === undefined ? props.notConnected : undefined}>
      <If when={!showNotConnected()} else={props.notConnected}>
        <Text
          testID={props.testID && `${props.testID}-title`}
          class="text-start text-[13.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] font-medium text-status-warning"
        >
          {t("settings.usage.page.state.claudeSignedOutTitle")}
        </Text>
        <If
          when={methods().length > 0}
          else={
            <View class="mt-1 gap-1.5">
              <Text
                testID={props.testID && `${props.testID}-hint`}
                class="text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-status-warning/80"
              >
                {t("settings.usage.page.state.claudeSignInCommand")}
              </Text>
              <Text
                testID={props.testID && `${props.testID}-command`}
                class="select-text whitespace-pre-wrap break-all rounded-[4px] bg-muted/50 px-2 py-1.5 text-start font-mono text-[12px] leading-[16px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[18.667px] text-foreground"
                style={{ writingDirection: "ltr" }}
              >
                {SIGN_IN_COMMAND}
              </Text>
            </View>
          }
        >
          <ProviderOAuthMethods
            integrationId="claude-code"
            methods={methods()}
            onConnected={props.onSignedIn}
            class="mt-3"
          />
        </If>
      </If>
    </If>
  );
}
