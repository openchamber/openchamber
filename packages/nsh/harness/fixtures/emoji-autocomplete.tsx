import { signal, Text, View } from "nsh";

import { EmojiAutocomplete } from "../../src/ui/emoji-autocomplete";
import type { EmojiAutocompleteHandle } from "../../src/ui/emoji-autocomplete";
import { EMOJI_KEYS, emojiAutocompleteStates } from "../../src/ui/emoji-autocomplete.states";
import type { EmojiAutocompleteState } from "../../src/ui/emoji-autocomplete.states";
import { probe } from "../probe";

function StateFrame(props: { state: EmojiAutocompleteState }) {
  const { state } = props;
  const open = signal(true);
  const picked = signal("");
  let handle: EmojiAutocompleteHandle | undefined;
  return (
    <View testID={`${state.id}-frame`} class="relative h-[300px] justify-end" style={{ width: state.width, direction: state.direction }}>
      <View class="relative h-8 flex-row items-center gap-2 rounded-md border border-border px-2">
        <Text testID={`${state.id}-picked`} class="text-[13.5px] leading-[20px] text-foreground">{`:${state.searchQuery} ${picked()}`}</Text>
        {open() ? (
          <EmojiAutocomplete
            testID={state.id}
            ref={(next) => {
              handle = next;
            }}
            searchQuery={state.searchQuery}
            results={state.results}
            emojiTable={{ loaded: true, failed: false }}
            maxHeight={state.maxHeight}
            onEmojiSelect={(emoji) => {
              probe(`select:${state.id}:${emoji}`)();
              picked.set(emoji);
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
          {EMOJI_KEYS.map((key) => (
            <View testID={`${state.id}-key-${key}`} role="button" onPress={() => handle?.handleKeyDown(key)}>
              <Text class="text-[12px] leading-[16px] text-foreground">{key}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function EmojiAutocompleteFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {emojiAutocompleteStates.map((state) => <StateFrame state={state} />)}
    </View>
  );
}
