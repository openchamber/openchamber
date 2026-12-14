import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { SnippetsSidebar } from "../../src/ui/snippets-sidebar";
import type { SnippetsSidebarHost } from "../../src/ui/snippets-sidebar";
import { SNIPPETS_ID, snippetsFor, snippetsStates } from "../../src/ui/snippets-sidebar.states";
import type { SnippetsFixture } from "../../src/ui/snippets-sidebar.states";
import { probe } from "../probe";

function Frame(props: { fixture: SnippetsFixture }) {
  const state = props.fixture;
  const snippets = signal(snippetsFor(state));
  const selected = signal<string | null>(state.dirty ? "cleanup" : null);
  const dirty = signal(state.dirty === true);
  const runtime: SnippetsSidebarHost = {
    loadSnippets: async () => true,
    setSelectedSnippet: (name) => { selected.set(name); probe(`selected:${name}`)(); },
    setSnippetDraft: (draft) => { dirty.set(false); probe(draft ? `draft:${draft.name}:${draft.scope}` : "draft:cleared")(); },
    deleteSnippet: async (name) => {
      probe(`delete:${name}`)();
      if (state.failDelete) return false;
      snippets.set(snippets().filter((snippet) => snippet.name !== name));
      return true;
    },
  };
  return <View testID={`${SNIPPETS_ID}-frame`} style={{ width: state.width ?? 280, height: 440, direction: state.rtl ? "rtl" : "ltr" }}>
    <SnippetsSidebar testID={SNIPPETS_ID} snippets={snippets()} selectedSnippetName={selected()} hasUnsavedChanges={dirty()} host={runtime}
      finePointer={state.fine === true} hoverCapable={state.fine === true} onItemSelect={probe("item-selected")} />
  </View>;
}

export function SnippetsSidebarFixture() {
  const state = signal(snippetsStates.find((fixture) => fixture.name === host.params.state) ?? snippetsStates[0]);
  return <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
    <View class="flex-row flex-wrap gap-1">
      {snippetsStates.map((entry) => <Button testID={`${SNIPPETS_ID}-state-${entry.name}`} label={entry.name} size="xs" onPress={() => state.set(entry)} />)}
      <Button testID={`${SNIPPETS_ID}-arabic`} label="العربية" size="xs" onPress={() => void showLocale("ar")} />
    </View>
    {() => { const fixture = state(); return <Frame fixture={fixture} />; }}
  </View>;
}
