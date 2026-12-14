import type { EmojiEntry } from "@/lib/emoji/shortcodes";

export type EmojiInlinePickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  value: string;
  caret: number;
  match: { from: number; query: string } | null;
  maxHeight?: number;
};

const entries = (pairs: ReadonlyArray<readonly [string, string]>): EmojiEntry[] => pairs.map(([emoji, name]) => ({ emoji, names: [name], tags: [] }));

export const EMOJI_RESULTS = new Map<string, readonly EmojiEntry[]>([
  ["smile", entries([["😃", "smiley"], ["😄", "smile"], ["😺", "smiley_cat"], ["😸", "smile_cat"], ["😅", "sweat_smile"], ["😀", "grinning"]])],
  ["party", entries([["🥳", "partying_face"], ["🎂", "birthday"], ["🎈", "balloon"], ["🎉", "tada"], ["🪩", "mirror_ball"]])],
  ["heart", entries([["😍", "heart_eyes"], ["😻", "heart_eyes_cat"], ["💗", "heartpulse"], ["💓", "heartbeat"], ["💟", "heart_decoration"], ["❤️‍🔥", "heart_on_fire"], ["❤️", "heart"], ["🫶", "heart_hands"], ["♥️", "hearts"], ["🥰", "smiling_face_with_three_hearts"], ["😘", "kissing_heart"], ["💝", "gift_heart"], ["💖", "sparkling_heart"], ["💞", "revolving_hearts"], ["💕", "two_hearts"], ["❣️", "heavy_heart_exclamation"], ["💔", "broken_heart"], ["❤️‍🩹", "mending_heart"], ["🩷", "pink_heart"], ["🧡", "orange_heart"], ["💛", "yellow_heart"], ["💚", "green_heart"], ["💙", "blue_heart"], ["🩵", "light_blue_heart"], ["💜", "purple_heart"], ["🤎", "brown_heart"], ["🖤", "black_heart"], ["🩶", "grey_heart"], ["🤍", "white_heart"], ["🫀", "anatomical_heart"], ["💑", "couple_with_heart"], ["👩‍❤️‍👨", "couple_with_heart_woman_man"], ["👨‍❤️‍👨", "couple_with_heart_man_man"], ["👩‍❤️‍👩", "couple_with_heart_woman_woman"], ["💘", "cupid"]])],
]);

export const emojiInlinePickerStates: readonly EmojiInlinePickerState[] = [
  { id: "emoji-inline-picker-smile", width: 320, direction: "ltr", value: "Thanks :smile", caret: 13, match: { from: 7, query: "smile" } },
  { id: "emoji-inline-picker-start", width: 320, direction: "ltr", value: ":party", caret: 6, match: { from: 0, query: "party" } },
  { id: "emoji-inline-picker-styled", width: 320, direction: "ltr", value: "I :heart", caret: 8, match: { from: 2, query: "heart" }, maxHeight: 120 },
  { id: "emoji-inline-picker-time", width: 320, direction: "ltr", value: "at 12:30", caret: 8, match: null },
  { id: "emoji-inline-picker-url", width: 320, direction: "ltr", value: "http://example.com", caret: 18, match: null },
  { id: "emoji-inline-picker-one-letter", width: 320, direction: "ltr", value: "hi :s", caret: 5, match: null },
  { id: "emoji-inline-picker-rtl", width: 320, direction: "rtl", value: "شكرا :party", caret: 11, match: { from: 5, query: "party" } },
];
