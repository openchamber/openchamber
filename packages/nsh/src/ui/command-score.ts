const SCORE_CONTINUE_MATCH = 1;
const SCORE_SPACE_WORD_JUMP = 0.9;
const SCORE_NON_SPACE_WORD_JUMP = 0.8;
const SCORE_CHARACTER_JUMP = 0.17;
const SCORE_TRANSPOSITION = 0.1;
const PENALTY_SKIPPED = 0.999;
const PENALTY_CASE_MISMATCH = 0.9999;
const PENALTY_NOT_COMPLETE = 0.99;

const IS_GAP = /[\\/_+.#"@[({&]/;
const COUNT_GAPS = /[\\/_+.#"@[({&]/g;
const IS_SPACE = /[\s-]/;
const COUNT_SPACE = /[\s-]/g;

function score(
  value: string,
  abbreviation: string,
  lowerValue: string,
  lowerAbbreviation: string,
  valueIndex: number,
  abbreviationIndex: number,
  memo: Record<string, number>,
): number {
  if (abbreviationIndex === abbreviation.length) {
    return valueIndex === value.length ? SCORE_CONTINUE_MATCH : PENALTY_NOT_COMPLETE;
  }
  const key = `${valueIndex},${abbreviationIndex}`;
  if (memo[key] !== undefined) return memo[key];

  const letter = lowerAbbreviation.charAt(abbreviationIndex);
  let index = lowerValue.indexOf(letter, valueIndex);
  let highest = 0;
  while (index >= 0) {
    let current = score(value, abbreviation, lowerValue, lowerAbbreviation, index + 1, abbreviationIndex + 1, memo);
    if (current > highest) {
      if (index === valueIndex) {
        current *= SCORE_CONTINUE_MATCH;
      } else if (IS_GAP.test(value.charAt(index - 1))) {
        current *= SCORE_NON_SPACE_WORD_JUMP;
        const gaps = value.slice(valueIndex, index - 1).match(COUNT_GAPS);
        if (gaps && valueIndex > 0) current *= PENALTY_SKIPPED ** gaps.length;
      } else if (IS_SPACE.test(value.charAt(index - 1))) {
        current *= SCORE_SPACE_WORD_JUMP;
        const spaces = value.slice(valueIndex, index - 1).match(COUNT_SPACE);
        if (spaces && valueIndex > 0) current *= PENALTY_SKIPPED ** spaces.length;
      } else {
        current *= SCORE_CHARACTER_JUMP;
        if (valueIndex > 0) current *= PENALTY_SKIPPED ** (index - valueIndex);
      }
      if (value.charAt(index) !== abbreviation.charAt(abbreviationIndex)) current *= PENALTY_CASE_MISMATCH;
    }
    if (
      (current < SCORE_TRANSPOSITION &&
        lowerValue.charAt(index - 1) === lowerAbbreviation.charAt(abbreviationIndex + 1)) ||
      (lowerAbbreviation.charAt(abbreviationIndex + 1) === lowerAbbreviation.charAt(abbreviationIndex) &&
        lowerValue.charAt(index - 1) !== lowerAbbreviation.charAt(abbreviationIndex))
    ) {
      const transposed = score(value, abbreviation, lowerValue, lowerAbbreviation, index + 1, abbreviationIndex + 2, memo);
      if (transposed * SCORE_TRANSPOSITION > current) current = transposed * SCORE_TRANSPOSITION;
    }
    if (current > highest) highest = current;
    index = lowerValue.indexOf(letter, index + 1);
  }
  memo[key] = highest;
  return highest;
}

function formatInput(text: string): string {
  return text.toLowerCase().replace(COUNT_SPACE, " ");
}

export function commandScore(value: string, abbreviation: string, aliases?: string[]): number {
  const full = aliases && aliases.length > 0 ? `${value} ${aliases.join(" ")}` : value;
  return score(full, abbreviation, formatInput(full), formatInput(abbreviation), 0, 0, {});
}

export type Scored<T> = { item: T; score: number };

export function filterAndSort<T extends { label: string; keywords?: string[]; group?: string }>(
  items: T[],
  query: string,
): T[] {
  const search = query.trim();
  if (!search) return items;
  const scored = items
    .map((item) => ({ item, score: commandScore(item.label, search, item.keywords) }))
    .filter((entry) => entry.score > 0);
  const groups: string[] = [];
  const best = new Map<string, number>();
  for (const entry of scored) {
    const group = entry.item.group ?? "";
    if (!best.has(group)) groups.push(group);
    best.set(group, Math.max(best.get(group) ?? 0, entry.score));
  }
  const order = [...groups].sort((a, b) => (best.get(b) ?? 0) - (best.get(a) ?? 0));
  return order.flatMap((group) =>
    scored
      .filter((entry) => (entry.item.group ?? "") === group)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.item),
  );
}
