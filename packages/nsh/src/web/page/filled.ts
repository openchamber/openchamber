import { type Hole, holeOf } from "./classes";
import utilities from "./utilities.generated.json";

const places = new Map(Object.entries(utilities.filled));
const fixed = new Set(utilities.fixed);
const whole = new Set<string>();

const written = (value: string) => value.replace(/(?<!\\)_/g, " ").replace(/\\_/g, "_").replace(/var\(--(?!p-)([\w-]+)\)/g, "var(--p-$1,var(--$1))");

export type Filled = { text: string; holes: readonly Hole[] };

export function filled(text: string): Filled {
  if (whole.has(text)) return { text, holes: [] };
  const holes: Hole[] = [];
  const names = text.split(" ").map((word) => {
    const hole = fixed.has(word) ? undefined : holeOf(word);
    const place = hole && places.get(hole.key);
    if (!hole || !place) return word;
    holes.push({ key: place, value: written(hole.value) });
    return hole.key;
  });
  if (holes.length) return { text: names.join(" "), holes };
  whole.add(text);
  return { text, holes };
}
