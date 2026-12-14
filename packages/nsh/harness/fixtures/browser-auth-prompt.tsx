import { cleanup, host, platform, signal, View } from "nsh";

import { applyLocale, loadLocale } from "../../src/lib/i18n";
import { BrowserAuthPrompt, type BrowserAuthPromptProps } from "../../src/ui/browser-auth-prompt";
import { authFixtureHeight, authFixtureLocale, browserAuthPromptStates, type BrowserAuthPromptState } from "../../src/ui/browser-auth-prompt.states";
import { probe } from "../probe";

function Frame({ state }: { state: BrowserAuthPromptState }) {
  const { id, width, direction, props } = state;
  const request = signal(props.request ?? null);
  const answered = probe(`${id}:answer`);
  const cancelled = probe(`${id}:cancelled`);
  const typed = probe(`${id}:submitted-typed-values`);
  const empty = probe(`${id}:submitted-empty`);

  if (id === "browser-auth-prompt-base") {
    cleanup(host.on("browser-auth-prompt:navigate", () => request.set(null)));
    cleanup(host.on("browser-auth-prompt:replace", () => request.set({
      requestId: "replacement",
      webContentsId: 9,
      url: "http://localhost:4749/",
      retry: false,
    })));
  }

  const answer: NonNullable<BrowserAuthPromptProps["answer"]> = (credentials) => {
    answered();
    if (credentials === null) cancelled();
    else if (credentials.username === "lab" && credentials.password === "example") typed();
    else if (credentials.username === "" && credentials.password === "") empty();
    request.set(null);
  };

  return (
    <View testID={`${id}-frame`} class="relative shrink-0" style={{ width, height: authFixtureHeight, direction }}>
      <BrowserAuthPrompt testID={id} request={request()} displayUrl={props.displayUrl} answer={answer} />
    </View>
  );
}

export function BrowserAuthPromptFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  const locale = host.params.locale === "en" ? "en" : authFixtureLocale;
  const selected = browserAuthPromptStates.find(({ id }) => id === host.params.state);
  const states = selected ? [selected] : browserAuthPromptStates;
  void loadLocale(locale).then(() => {
    applyLocale(locale);
    ready.set(true);
  });

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      {ready() ? states.map((state) => <Frame state={state} />) : null}
    </View>
  );
}
