const PLAIN = [..."abcdefghijklmnopqrstuvwxyz0123456789`-=[]\\;',./"];
const SHIFTED = [..."abcdefghijklmnopqrstuvwxyz".toUpperCase(), ...")!@#$%^&*(~_+{}|:\"<>?"];

export type TypingKey = { combo: string; character: string; shift: boolean };

export const TYPING_KEYS: readonly TypingKey[] = PLAIN.flatMap((key, index) => [
  { combo: key, character: key, shift: false },
  { combo: `shift+${key}`, character: SHIFTED[index] ?? key, shift: true },
]);
