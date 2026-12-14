import type { EmojiEntry } from "@/lib/emoji/shortcodes";
import { EmojiAutocomplete } from "./emoji-autocomplete";
import type { EmojiTableLoad } from "./emoji-autocomplete";
import type { InlinePicker, InlinePickerRenderProps } from "./use-inline-picker";

export type EmojiShortcodeSources = {
  matchEmojiTrigger?: (value: string, caret: number) => string | null;
  searchResults?: (query: string) => readonly EmojiEntry[];
  emojiTable?: EmojiTableLoad;
};

export const createEmojiInlinePicker = (sources: EmojiShortcodeSources = {}): InlinePicker => ({
  id: "emoji",
  match: (value: string, caret: number) => {
    const query = sources.matchEmojiTrigger?.(value, caret) ?? null;
    return query === null ? null : { from: caret - query.length - 1, query };
  },
  typedOnly: true,
  width: 280,
  render: ({ ref, query, style, close, write }: InlinePickerRenderProps) => (
    <EmojiAutocomplete
      ref={ref}
      searchQuery={query}
      results={sources.searchResults?.(query)}
      emojiTable={sources.emojiTable}
      maxHeight={style?.maxHeight}
      onEmojiSelect={(emoji: string) => write(`${emoji} `)}
      onClose={close}
    />
  ),
});

export const emojiInlinePicker: InlinePicker = createEmojiInlinePicker();
