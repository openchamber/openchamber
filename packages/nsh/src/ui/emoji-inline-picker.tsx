import { Emoji } from "openchamber-native";

import { matchEmojiTrigger } from "@/lib/emoji/shortcodes";
import type { EmojiEntry } from "@/lib/emoji/shortcodes";
import { EmojiAutocomplete } from "./emoji-autocomplete";
import type { EmojiTableLoad } from "./emoji-autocomplete";
import type { InlinePicker, InlinePickerRenderProps } from "./use-inline-picker";

export type EmojiShortcodeSources = {
  matchEmojiTrigger?: (value: string, caret: number) => string | null;
  searchResults?: (query: string) => readonly EmojiEntry[];
  emojiTable?: EmojiTableLoad;
};

const EMOJI_RESULT_LIMIT = 40;

export const createEmojiInlinePicker = (sources: EmojiShortcodeSources = {}): InlinePicker => ({
  id: "emoji",
  match: (value: string, caret: number) => {
    const query = sources.matchEmojiTrigger?.(value, caret) ?? null;
    return query === null ? null : { from: caret - query.length - 1, query };
  },
  typedOnly: true,
  width: 280,
  render: (picker: InlinePickerRenderProps) => (
    <EmojiAutocomplete
      ref={picker.ref}
      searchQuery={picker.query}
      results={sources.searchResults?.(picker.query)}
      emojiTable={sources.emojiTable}
      style={picker.style}
      onEmojiSelect={(emoji: string) => picker.write(`${emoji} `)}
      onClose={picker.close}
    />
  ),
});

export const emojiInlinePicker: InlinePicker = createEmojiInlinePicker({
  matchEmojiTrigger,
  searchResults: (query) => Emoji.search(query, EMOJI_RESULT_LIMIT).map((match) => ({ emoji: match.emoji, names: [match.name], tags: [] })),
  emojiTable: { loaded: true, failed: false },
});
