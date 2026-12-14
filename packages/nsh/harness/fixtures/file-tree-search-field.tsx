import { host, platform, signal, View } from "nsh";
import { showLocale } from "../../src/lib/i18n";
import { FileTreeSearchField } from "../../src/ui/file-tree-search-field";
import type { FileTreeSearchFieldProps } from "../../src/ui/file-tree-search-field";
import { fileTreeSearchFieldLocale, fileTreeSearchFieldStates } from "../../src/ui/file-tree-search-field.states";
import { probe } from "../probe";

function FieldCase({ state }: { state: (typeof fileTreeSearchFieldStates)[number] }) {
  const mode = signal(state.searchMode);
  const regex = signal(state.regexSearch);
  const query = signal(state.searchQuery);
  const inputRef: FileTreeSearchFieldProps["inputRef"] = { current: null };
  return (
    <View testID={`${state.id}-frame`} class="h-7 flex-row" style={{ width: state.width, direction: state.direction }}>
      <FileTreeSearchField
        testID={state.id}
        canSearchContents={state.canSearchContents}
        contentSearchActive={state.canSearchContents && mode() === "contents"}
        searchMode={mode()}
        regexSearch={regex()}
        searchQuery={query()}
        inputRef={inputRef}
        onSearchModeChange={(next) => {
          probe(`${state.id}:mode:${next}`)();
          mode.set(next);
        }}
        onToggleRegex={() => {
          const next = !regex();
          probe(`${state.id}:regex:${next}`)();
          regex.set(next);
        }}
        onSearchQueryChange={(next) => {
          probe(`${state.id}:query:${next}`)();
          query.set(next);
        }}
      />
    </View>
  );
}

export function FileTreeSearchFieldFixture() {
  const ready = signal(false);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(fileTreeSearchFieldLocale).then((loaded) => ready.set(loaded));
  return (
    <View testID={ready() ? "fixture" : undefined} class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? fileTreeSearchFieldStates.map((state) => <FieldCase state={state} />) : null}
    </View>
  );
}
