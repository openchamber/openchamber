import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { SnippetsPage } from "../../src/ui/snippets-page";
import type { SnippetsPageState, SnippetsPageStore } from "../../src/ui/snippets-page";
import { snippetsPageActions, snippetsPageState } from "../../src/ui/snippets-page.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function SnippetsPageFixture() {
  const state = snippetsPageState(String(host.params.state ?? host.params.unit ?? ""));
  const localized = signal(state.locale === "en");
  if (state.locale !== "en") void showLocale(state.locale).then((loaded) => localized.set(loaded));

  const listeners = new Set<Parameters<SnippetsPageStore["subscribe"]>[0]>();
  let current: SnippetsPageState = snippetsPageActions(state, () => current, (patch) => {
    const previous = current;
    current = { ...current, ...patch };
    listeners.forEach((listener) => listener(current, previous));
  }, (action, ...args) => probe(`${state.id}:${action}:${JSON.stringify(args)}`)());

  const store: SnippetsPageStore = {
    getState: () => current,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };

  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      {() => localized() ? (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
          <SnippetsPage testID={state.id} store={state.id === "snippets-page-empty" ? undefined : store} projectScopeAvailable={Boolean(state.directory)} />
        </View>
      ) : null}
      <Toaster />
    </View>
  );
}
