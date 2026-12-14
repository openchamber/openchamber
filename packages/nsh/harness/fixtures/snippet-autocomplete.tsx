import { signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import { SnippetAutocomplete } from "../../src/ui/snippet-autocomplete";
import type { SnippetAutocompleteHandle } from "../../src/ui/snippet-autocomplete";
import { SNIPPET_KEYS, SNIPPETS, snippetAutocompleteStatesOf } from "../../src/ui/snippet-autocomplete.states";
import type { SnippetAutocompleteFixtureKind, SnippetAutocompleteState } from "../../src/ui/snippet-autocomplete.states";
import { probe } from "../probe";

function StateFrame(props: { state: SnippetAutocompleteState }) {
  const { state } = props;
  const open = signal(true);
  const outcome = signal("");
  let handle: SnippetAutocompleteHandle | undefined;
  return (
    <View testID={`${state.id}-frame`} class="relative h-[320px] justify-end" style={{ width: state.width, direction: state.direction }}>
      <View class="relative h-8 flex-row items-center gap-2 rounded-md border border-border px-2">
        <Text testID={`${state.id}-outcome`} class="text-[13.5px] leading-[20px] text-foreground">{`#${state.searchQuery}${outcome()}`}</Text>
        {open() ? (
          <SnippetAutocomplete
            testID={state.id}
            ref={(next) => { handle = next; }}
            searchQuery={state.searchQuery}
            draftText={state.draftText}
            maxHeight={state.maxHeight}
            snippets={SNIPPETS}
            loadSnippets={probe(`load:${state.id}`)}
            openQuickCreate={(request) => {
              probe(`quick-create:${state.id}:${request.name ?? ""}:${request.content}`)();
              request.onSaved?.(request.name ?? "");
            }}
            onDraftSaved={(name) => probe(`draft-saved:${state.id}:${name}`)()}
            onSnippetSelect={(snippet, trigger) => {
              probe(`select:${state.id}:${snippet.name}:${trigger}`)();
              outcome.set(` → ${trigger}`);
              open.set(false);
            }}
            onClose={() => {
              probe(`close:${state.id}`)();
              open.set(false);
            }}
          />
        ) : null}
      </View>
      {state.keys ? (
        <View class="mt-1 flex-row gap-2">
          {SNIPPET_KEYS.map((key) => (
            <View testID={`${state.id}-key-${key}`} role="button" onPress={() => handle?.handleKeyDown(key)}>
              <Text class="text-[12px] leading-[16px] text-foreground">{key}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Fixture(props: { kind: SnippetAutocompleteFixtureKind }) {
  useUIStore.setState({ isMobile: props.kind === "mobile" });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {snippetAutocompleteStatesOf[props.kind].map((state) => <StateFrame state={state} />)}
    </View>
  );
}

export const SnippetAutocompleteFixture = () => <Fixture kind="desktop" />;
export const SnippetAutocompleteMobileFixture = () => <Fixture kind="mobile" />;
