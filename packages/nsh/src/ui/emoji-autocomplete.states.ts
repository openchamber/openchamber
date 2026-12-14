import type { EmojiEntry } from "@/lib/emoji/shortcodes";

export type EmojiAutocompleteState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  searchQuery: string;
  results: readonly EmojiEntry[];
  maxHeight?: number;
  keys?: boolean;
};

const entries = (pairs: ReadonlyArray<readonly [string, string]>): EmojiEntry[] => pairs.map(([emoji, name]) => ({ emoji, names: [name], tags: [] }));

const SMILE = entries([["😃", "smiley"], ["😄", "smile"], ["😺", "smiley_cat"], ["😸", "smile_cat"], ["😅", "sweat_smile"], ["😀", "grinning"]]);
const PARTY = entries([["🥳", "partying_face"], ["🎂", "birthday"], ["🎈", "balloon"], ["🎉", "tada"], ["🪩", "mirror_ball"]]);
const ROCKET = entries([["🚀", "rocket"]]);
const HEART = entries([["😍", "heart_eyes"], ["😻", "heart_eyes_cat"], ["💗", "heartpulse"], ["💓", "heartbeat"], ["💟", "heart_decoration"], ["❤️‍🔥", "heart_on_fire"], ["❤️", "heart"], ["🫶", "heart_hands"], ["♥️", "hearts"], ["🥰", "smiling_face_with_three_hearts"], ["😘", "kissing_heart"], ["💝", "gift_heart"], ["💖", "sparkling_heart"], ["💞", "revolving_hearts"], ["💕", "two_hearts"], ["❣️", "heavy_heart_exclamation"], ["💔", "broken_heart"], ["❤️‍🩹", "mending_heart"], ["🩷", "pink_heart"], ["🧡", "orange_heart"], ["💛", "yellow_heart"], ["💚", "green_heart"], ["💙", "blue_heart"], ["🩵", "light_blue_heart"], ["💜", "purple_heart"], ["🤎", "brown_heart"], ["🖤", "black_heart"], ["🩶", "grey_heart"], ["🤍", "white_heart"], ["🫀", "anatomical_heart"], ["💑", "couple_with_heart"], ["👩‍❤️‍👨", "couple_with_heart_woman_man"], ["👨‍❤️‍👨", "couple_with_heart_man_man"], ["👩‍❤️‍👩", "couple_with_heart_woman_woman"], ["💘", "cupid"]]);

export const EMOJI_KEYS = ["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"] as const;

export const emojiAutocompleteStates: readonly EmojiAutocompleteState[] = [
  { id: "emoji-autocomplete-smile", width: 320, direction: "ltr", searchQuery: "smile", results: SMILE, keys: true },
  { id: "emoji-autocomplete-one", width: 320, direction: "ltr", searchQuery: "rocket", results: ROCKET },
  { id: "emoji-autocomplete-long", width: 320, direction: "ltr", searchQuery: "heart", results: HEART, keys: true },
  { id: "emoji-autocomplete-max-height", width: 320, direction: "ltr", searchQuery: "heart", results: HEART, maxHeight: 120 },
  { id: "emoji-autocomplete-empty", width: 320, direction: "ltr", searchQuery: "zzzzq", results: [] },
  { id: "emoji-autocomplete-narrow", width: 160, direction: "ltr", searchQuery: "party", results: PARTY },
  { id: "emoji-autocomplete-rtl", width: 320, direction: "rtl", searchQuery: "party", results: PARTY },
];
