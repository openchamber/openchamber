import { signal, Text, View } from "nsh";

import { createEmojiInlinePicker } from "../../src/ui/emoji-inline-picker";
import { EMOJI_RESULTS, emojiInlinePickerStates } from "../../src/ui/emoji-inline-picker.states";
import type { EmojiInlinePickerState } from "../../src/ui/emoji-inline-picker.states";
import { probe } from "../probe";

const picker = createEmojiInlinePicker({
  matchEmojiTrigger: (value, caret) => emojiInlinePickerStates.find((state) => state.value === value && state.caret === caret)?.match?.query ?? null,
  searchResults: (query) => EMOJI_RESULTS.get(query) ?? [],
  emojiTable: { loaded: true, failed: false },
});

function StateFrame(props: { state: EmojiInlinePickerState }) {
  const { state } = props;
  const match = picker.match(state.value, state.caret);
  const open = signal(match !== null);
  const written = signal("");
  return (
    <View testID={`${state.id}-frame`} class="relative h-[300px] justify-end" style={{ width: state.width, direction: state.direction }}>
      <View class="relative h-8 flex-row items-center gap-2 rounded-md border border-border px-2">
        <Text testID={`${state.id}-match`} class="text-[13.5px] leading-[20px] text-foreground">
          {`${state.value} ${match ? `${match.from}:${match.query}` : "none"}${written()}`}
        </Text>
        {open() && match ? picker.render({
          ref: () => {},
          query: match.query,
          style: state.maxHeight === undefined ? {} : { maxHeight: state.maxHeight },
          close: () => {
            probe(`close:${state.id}`)();
            open.set(false);
          },
          write: (text: string) => {
            probe(`write:${state.id}:${text}`)();
            written.set(` ${JSON.stringify(text)}`);
            open.set(false);
          },
        }) : null}
      </View>
    </View>
  );
}

export function EmojiInlinePickerFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {emojiInlinePickerStates.map((state) => <StateFrame state={state} />)}
    </View>
  );
}
