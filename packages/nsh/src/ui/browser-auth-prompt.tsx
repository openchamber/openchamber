import { effect, keymap, signal, Text, View } from "nsh";
import { Input as NativeInput } from "nsh/base";

import type { BrowserAuthRequest, BrowserCredentials, useBrowserAuthRequests } from "@/hooks/useBrowserAuthRequests";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Edge } from "./edge";
import { FIELD_SURFACE, FieldEdges, Input } from "./input/input";
import { WINDOW_CORNERS, WINDOW_RADIUS } from "./window-corners";

export type BrowserAuthPromptProps = {
  webview?: Parameters<typeof useBrowserAuthRequests>[0];
  request?: BrowserAuthRequest | null;
  answer?: (credentials: BrowserCredentials | null) => void;
  displayUrl?: string;
  testID?: string;
};

const FIELD_LABEL = "gap-1 text-[13.5px] leading-[20px] text-foreground";
const MODAL_SHADOW = "shadow-[0_2px_6px_-1px_rgba(0,0,0,0.053),0_12px_28px_-6px_rgba(0,0,0,0.107),0_32px_72px_-12px_rgba(0,0,0,0.16)] dark:shadow-[0_2px_6px_-1px_rgba(0,0,0,0.3),0_12px_28px_-6px_rgba(0,0,0,0.45),0_32px_72px_-12px_rgba(0,0,0,0.6)]";

function siteOf(url: string) {
  try {
    return new URL(url).host || url;
  } catch {
    return url;
  }
}

function SignInForm(props: {
  request: BrowserAuthRequest;
  onAnswer: (credentials: BrowserCredentials | null) => void;
  displayUrl?: string;
  testID?: string;
}) {
  const username = signal("");
  const password = signal("");
  const focused = signal(false);
  let answered = false;
  const answer = (credentials: BrowserCredentials | null) => {
    if (answered) return;
    answered = true;
    props.onAnswer(credentials);
  };
  const submit = () => answer({ username: username(), password: password() });
  const cancel = () => answer(null);
  effect(() => {
    if (focused()) return keymap.bind("escape", cancel, { when: "always", forFocus: true, overFocused: true });
  });

  const id = (part: string) => props.testID === undefined ? undefined : `${props.testID}-${part}`;
  const title = () => t("contextPanel.browser.auth.title", { site: siteOf(props.displayUrl ?? props.request.url) });
  const usernameLabel = () => t("contextPanel.browser.auth.username");
  const passwordLabel = () => t("contextPanel.browser.auth.password");

  return (
    <View
      testID={props.testID}
      class="absolute inset-0 z-10 items-center justify-center bg-surface-overlay/60 p-4 backdrop-blur-[4px]"
      focusable={false}
      onPress={() => {}}
    >
      <View
        testID={id("dialog")}
        role="dialog"
        accessibilityLabel={title()}
        onFocusIn={() => focused.set(true)}
        onFocusOut={() => focused.set(false)}
        class={`relative w-full max-w-sm shrink-0 gap-4 ${WINDOW_CORNERS} bg-background p-5 text-foreground ${MODAL_SHADOW}`}
      >
        <Edge radius={WINDOW_RADIUS} outside class="border-oc-elevation-ring corner-squircle" />
        <View class="gap-2">
          <Text testID={id("title")} role="header" accessibilityLevel={2} accessibilityLabel={title()} class="break-all text-start text-[14px] leading-[19.25px] font-semibold">
            {title()}
          </Text>
          {props.request.retry ? (
            <Text testID={id("retry")} role="alert" accessibilityLiveRegion="assertive" class="text-start text-[12.5px] leading-[18px] text-status-error">
              {t("contextPanel.browser.auth.retry")}
            </Text>
          ) : null}
        </View>
        <View testID={id("username-label")} class={FIELD_LABEL}>
          <Text class="text-start">{usernameLabel()}</Text>
          <Input testID={id("username")} autoFocus label={usernameLabel()} value={username()} onChange={username.set} onSubmit={submit} />
        </View>
        <View testID={id("password-label")} class={FIELD_LABEL}>
          <Text class="text-start">{passwordLabel()}</Text>
          <View testID={id("password")} class={`${FIELD_SURFACE} h-8 w-full min-w-0 flex-row items-center px-2.5`}>
            <FieldEdges radius={7} />
            <NativeInput
              masked
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect={false}
              role="textbox"
              accessibilityLabel={passwordLabel()}
              submitBehavior="submit"
              class="h-[21px] flex-1 bg-transparent text-[14px] text-foreground selection:bg-interactive-selection"
              value={password()}
              onChange={({ value }) => password.set(value)}
              onSubmit={submit}
            />
          </View>
        </View>
        <View class="flex-row justify-end gap-2">
          <Button
            testID={id("cancel")}
            size="sm"
            variant="outline"
            class="focus-visible:bg-btn-outline-bg-hover"
            onPress={cancel}
            label={t("dialog.common.actions.cancel")}
          />
          <Button
            testID={id("sign-in")}
            size="sm"
            class="focus-visible:bg-linear-to-b focus-visible:from-interactive-hover focus-visible:to-interactive-hover"
            onPress={submit}
            label={t("contextPanel.browser.auth.signIn")}
          />
        </View>
      </View>
    </View>
  );
}

export function BrowserAuthPrompt(props: BrowserAuthPromptProps) {
  return (
    <Each of={props.request ? [props.request] : []} key={(request) => request.requestId}>
      {(request) => (
        <SignInForm
          request={request()}
          displayUrl={props.displayUrl}
          onAnswer={(credentials) => {
            if (props.request?.requestId === request().requestId) props.answer?.(credentials);
          }}
          testID={props.testID}
        />
      )}
    </Each>
  );
}
