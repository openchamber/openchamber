import { cleanup, host, mount, signal, Text, View } from "nsh";

import { ComposerAutocompletePopups } from "../../src/ui/composer-autocomplete-popups";
import type { ComposerAutocompletePopupsProps } from "../../src/ui/composer-autocomplete-popups";
import { liveProps } from "../../src/ui/live-props";

// The composer's lists over a state object replaced whole on each letter, as the composer's is.
// "type" sends the open list and its query.
type Typed = { open: ComposerAutocompletePopupsProps["open"]; query: string };
const noop = () => {};
const loads = signal(0);
const refreshCommands = () => { loads.update((count) => count + 1); };

const state = ({ open, query }: Typed): ComposerAutocompletePopupsProps => ({
  testID: "popups", open, query, overlayPosition: { top: 400, left: 20, width: 360, place: "above", maxHeight: 256 },
  commandRef: noop, skillRef: noop, snippetRef: noop, mentionRef: noop, emojiRef: noop,
  onCommandSelect: () => {}, onSkillSelect: () => {}, onSnippetSelect: () => {}, onFileSelect: () => {}, onAgentSelect: () => {},
  onEmojiSelect: () => {}, onClose: () => {}, currentSessionId: "session",
  commandProps: { commandsWithMetadata: [], guestCommands: [], refreshCommands },
  mentionProps: { subagents: ["explore", "review", "write"].map((name) => ({ name, displayName: name })) },
});

function App() {
  const typed = signal<Typed>({ open: "command", query: "" });
  cleanup(host.on("type", (next: Typed) => { typed.set(next); }));
  return (
    <View class="flex-1">
      <View class="relative">
        <ComposerAutocompletePopups {...liveProps(() => state(typed()))} />
      </View>
      <Text>{`command loads ${loads()}`}</Text>
    </View>
  );
}

mount(App);
