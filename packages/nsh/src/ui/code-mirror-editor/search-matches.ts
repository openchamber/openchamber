import type { EditorPosition, EditorSearch, EditorSelection } from "nsh/base";

export type SearchMatch = { from: number; to: number };
export type StepDirection = "next" | "previous";

const MAX_SELECTED_MATCHES = 1000;
const WORD = /[\p{Alphabetic}\p{Number}_]/u;
const ESCAPES = new Map([["n", "\n"], ["r", "\r"], ["t", "\t"]]);

export const unquote = (text: string) => text.replace(/\\([nrt\\])/g, (_, char: string) => ESCAPES.get(char) ?? "\\");

function patternOf({ query, caseSensitive, regex }: EditorSearch): RegExp | null {
  if (!query) return null;
  try {
    return new RegExp(regex ? query : unquote(query).replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"), caseSensitive ? "gmu" : "gimu");
  } catch {
    return null;
  }
}

export const isValidSearch = (search: EditorSearch) => patternOf(search) !== null;

const before = (text: string, at: number) => Array.from(text.slice(Math.max(0, at - 2), at)).at(-1) ?? "";
const after = (text: string, at: number) => Array.from(text.slice(at, at + 2))[0] ?? "";
const splitsWord = (text: string, at: number) => WORD.test(before(text, at)) && WORD.test(after(text, at));

export function findMatches(text: string, search: EditorSearch): SearchMatch[] {
  const pattern = patternOf(search);
  if (!pattern) return [];
  const matches: SearchMatch[] = [];
  let end = -1;
  for (let found = pattern.exec(text); found; found = pattern.exec(text)) {
    const from = found.index;
    const to = from + found[0].length;
    if (from === to) pattern.lastIndex = to + (after(text, to).length || 1);
    if (from === to && from <= end) continue;
    if (search.wholeWord && from < to && (splitsWord(text, from) || splitsWord(text, to))) continue;
    matches.push({ from, to });
    end = to;
  }
  return matches;
}

export function currentMatch(matches: readonly SearchMatch[], anchor: number, head: number): number {
  const from = Math.min(anchor, head);
  const to = Math.max(anchor, head);
  const index = matches.findIndex((match) => (match.from === from && match.to === to) || (from < match.to && to > match.from) || match.from >= head);
  return Math.max(0, index);
}

export function stepMatch(matches: readonly SearchMatch[], anchor: number, head: number, direction: StepDirection): SearchMatch | undefined {
  if (direction === "next") {
    const end = Math.max(anchor, head);
    return matches.find((match) => match.from >= end) ?? matches[0];
  }
  const start = Math.min(anchor, head);
  return matches.findLast((match) => match.to <= start) ?? matches.at(-1);
}

export function lineStarts(text: string): number[] {
  const starts = [0];
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  return starts;
}

export const offsetOf = (starts: readonly number[], { line, column }: EditorPosition) => (starts[line] ?? starts[starts.length - 1]) + column;

function positionOf(starts: readonly number[], offset: number): EditorPosition {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (starts[middle] <= offset) low = middle;
    else high = middle - 1;
  }
  return { line: low, column: offset - starts[low] };
}

export const selectionOf = (starts: readonly number[], { from, to }: SearchMatch): EditorSelection => ({ anchor: positionOf(starts, from), head: positionOf(starts, to) });

export function selectionsOfMatches(starts: readonly number[], matches: readonly SearchMatch[]): EditorSelection[] | null {
  if (matches.length === 0 || matches.length > MAX_SELECTED_MATCHES) return null;
  const [first, ...rest] = matches.map((match) => selectionOf(starts, match));
  return [...rest, first];
}

export function engineReplacement({ query, regex }: EditorSearch, replacement: string): string {
  const text = unquote(replacement);
  if (!regex) return text;
  let groups = 0;
  try {
    groups = (new RegExp(`${query}|`, "u").exec("")?.length ?? 1) - 1;
  } catch {
    return text;
  }
  return text.replace(/\$(?:([$&])|(\d+))?/g, (_, sign: string | undefined, digits: string | undefined) => {
    if (sign === "&") return "${0}";
    if (!digits) return "$$";
    for (let length = digits.length; length > 0; length -= 1) {
      const group = Number(digits.slice(0, length));
      if (group > 0 && group <= groups) return `\${${group}}${digits.slice(length)}`;
    }
    return `$$${digits}`;
  });
}
