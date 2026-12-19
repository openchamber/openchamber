import { resolveAutocompleteTrigger, type AutocompleteKind, type TriggerContext } from "@/components/chat/composer/language/triggers";

export type TriggerKind = AutocompleteKind;

export type Trigger = {
  kind: TriggerKind;
  query: string;
  start: number;
  end: number;
};

export function resolveTrigger(value: string, cursor: number, context: Partial<TriggerContext> = {}): Trigger | null {
  if (cursor < 0 || cursor > value.length) return null;
  const found = resolveAutocompleteTrigger(value, cursor, { inputMode: "normal", ...context });
  if (!found) return null;
  if (found.kind === "command") return { ...found, start: 0, end: found.query.length + 1 };
  return { ...found, start: cursor - found.query.length - 1, end: cursor };
}

type Span = { start: number; end: number };

export type TextChange = { from: number; to: number; inserted: number };

export function textChange(before: string, after: string, caret = after.length): TextChange {
  const tailLimit = Math.min(before.length, after.length, Math.max(0, after.length - caret));
  let tail = 0;
  while (tail < tailLimit && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  let from = 0;
  const headLimit = Math.min(before.length, after.length) - tail;
  while (from < headLimit && before[from] === after[from]) from += 1;
  while (tail < before.length - from && tail < after.length - from && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail += 1;
  return { from, to: before.length - tail, inserted: after.length - tail - from };
}

export function createCompletedMentions() {
  let spans: Span[] = [];
  return {
    clear() {
      spans = [];
    },
    isCompleted: (start: number) => spans.some((span) => span.start <= start && start < span.end),
    add(start: number, end: number) {
      spans.push({ start, end });
    },
    change({ from, to, inserted }: TextChange) {
      const shift = inserted - (to - from);
      spans = spans.flatMap((span) => {
        if (from <= span.end && to > span.start) return [];
        return to <= span.start ? [{ start: span.start + shift, end: span.end + shift }] : [span];
      });
    },
  };
}

export type PastedId = { sessionId: string; from: number; to: number };

export function createPastedIds() {
  let expected: string | null = null;
  const ranges = new Set<PastedId>();
  return {
    expect(sessionId: string) {
      expected = sessionId;
    },
    clear() {
      expected = null;
      ranges.clear();
    },
    change(value: string, { from, to, inserted }: TextChange): PastedId | null {
      const shift = inserted - (to - from);
      for (const range of ranges) {
        if (to <= range.from) {
          range.from += shift;
          range.to += shift;
        } else if (from < range.to) ranges.delete(range);
      }
      const sessionId = expected;
      expected = null;
      if (!sessionId) return null;
      const offset = value.slice(from, from + inserted).indexOf(sessionId);
      if (offset < 0) return null;
      const landed = { sessionId, from: from + offset, to: from + offset + sessionId.length };
      ranges.add(landed);
      return landed;
    },
    settle: (range: PastedId) => ranges.delete(range),
  };
}
