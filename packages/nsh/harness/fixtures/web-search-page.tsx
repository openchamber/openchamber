import { effect, host, signal, untracked, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { WebSearchPage } from "../../src/ui/web-search-page";
import type { WebSearchHost, WebSearchPageProps } from "../../src/ui/web-search-page";
import { FIXTURE_SEARCH_URL, FIXTURE_WEB_SEARCH_KEY, storedFixtureCredential, WEB_SEARCH_ID, webSearchFixtureSnapshot, webSearchStates } from "../../src/ui/web-search-page.states";
import type { WebSearchFixtureState } from "../../src/ui/web-search-page.states";
import { probe } from "../probe";

const refreshes = signal(0);

function Scene(props: { fixture: WebSearchFixtureState }) {
  const fixture = props.fixture;
  const scope = fixture.id;
  const snapshot = signal(webSearchFixtureSnapshot(fixture, scope));
  const state = signal<WebSearchPageProps["state"]>({ kind: "idle" });
  let attempts = 0;
  const show = () => state.set({ kind: "ready", snapshot: snapshot() });
  effect(() => {
    if (refreshes() === 0) return;
    untracked(() => {
      const current = snapshot();
      const access = current.access && Object.fromEntries(Object.entries(current.access).map(([id, entry]) =>
        [id, { ...entry, connect: entry.connect && { ...entry.connect, fields: entry.connect.fields.map((field) => ({ ...field })) } }]));
      snapshot.set({ ...current, access, providers: current.providers.map((entry) => ({ ...entry })), connectable: current.connectable.map((entry) => ({ ...entry })) });
      show();
    });
  });
  const runtime: WebSearchHost = {
    load: async () => {
      attempts += 1;
      probe(`${scope}:read`)();
      if (fixture.load === "pending") state.set({ kind: "loading", scope });
      else if (attempts === 1 && fixture.load) state.set({ kind: "failed", scope, needsUpdate: fixture.load === "needs-update" });
      else show();
    },
    setSelection: async (selection) => {
      probe(`${scope}:selection:${selection.kind === "provider" ? selection.id : selection.kind}`)();
      snapshot.set({ ...snapshot(), selection });
      show();
      return true;
    },
    saveKey: async (provider, { key, answer }) => {
      const valid = provider === "form" ? key === "" && answer.url === FIXTURE_SEARCH_URL && answer.region === "europe" : key === FIXTURE_WEB_SEARCH_KEY;
      probe(`${scope}:credential:${provider}:${valid ? "matches" : "wrong"}`)();
      if (!valid) return false;
      snapshot.set(storedFixtureCredential(snapshot(), provider, true));
      show();
      return true;
    },
    removeKey: async (provider) => {
      probe(`${scope}:remove:${provider}`)();
      snapshot.set(storedFixtureCredential(snapshot(), provider, false));
      show();
      return true;
    },
  };
  return <View testID={`${WEB_SEARCH_ID}-frame`} style={{ width: fixture.width ?? 720, height: 570, direction: fixture.rtl ? "rtl" : "ltr" }}>
    <WebSearchPage testID={WEB_SEARCH_ID} scope={scope} state={state()} host={runtime} enterpriseMode={fixture.enterprise} machineLock={fixture.machineLock} />
  </View>;
}

export function WebSearchPageFixture() {
  const selected = signal(webSearchStates.find((state) => state.id === host.params.state) ?? webSearchStates[0]);
  return <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
    <View class="flex-row flex-wrap gap-1">
      {webSearchStates.map((state) => <Button testID={`${WEB_SEARCH_ID}-state-${state.id}`} label={state.id} size="xs" onPress={() => selected.set(state)} />)}
      <Button testID={`${WEB_SEARCH_ID}-refresh`} label="refresh" size="xs" onPress={() => refreshes.update((count) => count + 1)} />
      <Button testID={`${WEB_SEARCH_ID}-arabic`} label="العربية" size="xs" onPress={() => void showLocale("ar")} />
    </View>
    {() => { const fixture = selected(); return <Scene fixture={fixture} />; }}
  </View>;
}
