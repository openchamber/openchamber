export type Step = "next" | "previous" | "first" | "last" | "pageDown" | "pageUp";
export type Extent = { top: number; bottom: number };

const STEPS = new Map<string, Step>([
  ["ArrowDown", "next"], ["ArrowUp", "previous"], ["Home", "first"], ["End", "last"], ["PageDown", "pageDown"], ["PageUp", "pageUp"],
]);
const PAUSE_MS = 1000;
const CLOSE = 0.5;

export const stepOf = (key: string): Step | undefined => STEPS.get(key);
export function stepAmong(enabled: readonly number[], at: number, step: Step, page: number): number | undefined {
  const last = enabled.length - 1;
  if (last < 0) return undefined;
  const before = enabled.filter((place) => place < at).length;
  const after = enabled.filter((place) => place <= at).length;
  const placeOf = (): number => {
    switch (step) {
      case "first": return 0;
      case "last": return last;
      case "next": return at < 0 || after > last ? 0 : after;
      case "previous": return at < 0 || before === 0 ? last : before - 1;
      case "pageDown": return at < 0 ? 0 : Math.min(last, Math.max(0, after - 1) + page);
      case "pageUp": return at < 0 ? last : Math.max(0, Math.min(before, last) - page);
    }
  };
  return enabled[placeOf()];
}
export function pageAmong(places: readonly Extent[], height: number, isOff: (place: number) => boolean, at: number, down: boolean): number | undefined {
  const by = down ? 1 : -1;
  const first = at < 0 ? (down ? 0 : places.length - 1) : at + by;
  const start = places[first];
  if (!start) return undefined;
  const shown = ({ top, bottom }: Extent) => top >= -CLOSE && bottom <= height + CLOSE;
  const fits = ({ top, bottom }: Extent) => Math.max(bottom, start.bottom) - Math.min(top, start.top) <= height + CLOSE;
  const goesOn = shown(start) ? shown : fits;
  let target = first;
  for (let next = places[target + by]; next && goesOn(next); next = places[target + by]) target += by;
  for (; target !== first && isOff(target); target -= by);
  return isOff(target) ? undefined : target;
}

export type Typeahead = { push(character: string, now: number): string; typing(now: number): boolean; clear(): void };

export function createTypeahead(): Typeahead {
  let typed = "";
  let last = -Infinity;
  const typing = (now: number) => typed !== "" && now - last <= PAUSE_MS;
  return {
    typing,
    push(character, now) {
      if (!typing(now)) typed = "";
      if (character === " " && typed === "") return typed;
      last = now;
      return typed += character.toLowerCase();
    },
    clear() { typed = ""; },
  };
}
export function findTyped(texts: readonly (string | undefined)[], at: number, typed: string): number | undefined {
  const [first] = typed;
  if (!first) return undefined;
  const repeated = [...typed].every((character) => character === first);
  const start = at < 0 ? 0 : repeated ? at + 1 : at;
  for (let i = 0; i < texts.length; i++) {
    const place = (start + i) % texts.length;
    if (texts[place]?.trimStart().toLowerCase().startsWith(repeated ? first : typed)) return place;
  }
  return undefined;
}
