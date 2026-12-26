import { groupsOf, holeOf, splitVariants } from "../../src/web/page/classes.ts";
import { holesOf, textsOf, wordsOf } from "./words.ts";

export type Sheet = { filled: readonly string[]; drawn: readonly string[]; idle: readonly string[]; ignored: readonly string[] };
export type Stranger = { word: string; at: number };

export function strangersTo(sheet: Sheet): (source: string) => Stranger[] {
  const drawn = new Set(sheet.drawn);
  const idle = new Set([...sheet.idle, ...sheet.ignored]);
  const filled = new Set(sheet.filled);
  const merges = (word: string) => word.includes("@container") || groupsOf(splitVariants(word).at(-1)!.replace(/^!|!$/g, "")) !== undefined;
  return (source) => textsOf(source).flatMap((each) => {
    const { text, at, named } = each;
    const holes = holesOf(each).filter((word) => /(^|:)(text|leading)-\[[^\]]*\0px/.test(word) || !filled.has(holeOf(word)!.key));
    const open = holes.map((word) => ({ word: word.replaceAll("\0", "$"), at }));
    const words = wordsOf(text);
    const known = words.filter((word) => drawn.has(word) || idle.has(word));
    if (!named && (known.length < 2 || known.length * 2 < words.length)) return open;
    return [...open, ...words.filter((word) => !idle.has(word) && !(drawn.has(word) && merges(word))).map((word) => ({ word, at }))];
  });
}
