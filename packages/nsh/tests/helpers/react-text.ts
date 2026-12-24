import { expect } from "nsh/test";
import type { App } from "nsh/test";

/** React's textContent joins descendant nodes. NSH returns the individual text runs in order.
 * Require complete consecutive runs: "Save" must not match a single "Save as…" label. */
export function expectReactText(runs: readonly string[], text: string) {
  for (let start = 0; start < runs.length; start++) {
    let length = 0;
    for (let at = start; at < runs.length && text.startsWith(runs[at], length); at++) {
      length += runs[at].length;
      if (length === text.length) return;
    }
  }
  expect(runs).toContain(text);
}

type TextOptions = {
  /** Test ids of the fields whose value React's textContent joins with the texts around them. */
  fields?: readonly string[];
  /** Says which runs React draws from its styles, such as list numbers, so its texts leave them out. */
  styled?: (run: string) => boolean;
};
type ReactNode = { testID: string | null; text?: string | null; bounds?: { width: number } };
type Named = { name?: string; description?: string; children?: readonly Named[] };

/** A page with a thousand texts asks for each of them hundreds of times. */
const drawnTexts = new Map<string, string>();

/** The browser drops the spaces at both ends of a box, so they are not on screen in React either.
 * U+FFFC is where NSH keeps the place of a view inside a text; the view's own texts follow as runs.
 * React's busy dots add one dot at a time; NSH always holds three and draws the waiting ones transparent. */
const shown = (text: string) => {
  let drawn = drawnTexts.get(text);
  if (drawn === undefined) drawnTexts.set(text, drawn = text.replaceAll("\uFFFC", "").replace(/\u00a0\.{1,3}$/, "\u00a0.").trim());
  return drawn;
};

/** A list marker is a text of its own here. The browser draws it outside textContent. */
const LIST_MARKER = "•";

/** Reads a run with views inside it, such as a sentence with links: each U+FFFC stands for the next run's text. */
function withInlineViews(runs: readonly string[], at: number, wanted: string, from: number) {
  const parts = runs[at].split("\uFFFC");
  const pieces: string[] = [];
  let length = from;
  for (const [index, part] of parts.entries()) {
    const text = index === 0 ? part.trimStart() : part;
    const inside = index === parts.length - 1 ? "" : runs[at + index + 1];
    if (inside === undefined) return null;
    for (const piece of [length + text.length > wanted.length ? text.trimEnd() : text, inside]) {
      if (!wanted.startsWith(piece, length)) return null;
      length += piece.length;
      if (piece) pieces.push(piece);
    }
  }
  return { pieces, length, next: at + parts.length };
}

/** Splits `text` into complete runs in screen order. A run may be passed over only when `skippable`
 * says React reports it under another test id. A `hidden` name stands for text React keeps for
 * screen readers alone. Returns the pieces, or null when some of the text is missing. */
export function reactTextPieces(
  runs: readonly string[],
  text: string,
  hidden: readonly string[] = [],
  skippable: (run: string) => boolean = () => false,
): string[] | null {
  const wanted = shown(text);
  const failed = new Set<string>();
  const walk = (at: number, length: number, names: readonly string[], started: boolean): string[] | null => {
    if (length === wanted.length) return [];
    const key = `${at}:${length}:${names.join()}:${started}`;
    if (failed.has(key)) return null;
    const run = at < runs.length ? shown(runs[at]) : "";
    if (run) {
      const gap = /^\s*/.exec(wanted.slice(length))?.[0].length ?? 0;
      if (wanted.startsWith(run, length + gap)) {
        const rest = walk(at + 1, length + gap + run.length, names, true);
        if (rest) return [run, ...rest];
      }
    }
    const joined = at < runs.length && runs[at].includes("\uFFFC") ? withInlineViews(runs, at, wanted, length) : null;
    if (joined) {
      const rest = walk(joined.next, joined.length, names, true);
      if (rest) return [...joined.pieces, ...rest];
    }
    for (const name of names) {
      if (!wanted.startsWith(name, length)) continue;
      const others = names.filter((other) => other !== name);
      const rest = walk(at, length + name.length, others, started);
      if (rest) return [name, ...rest];
    }
    if (at < runs.length && (!started || !run || skippable(run))) {
      const rest = walk(at + 1, length, names, started);
      if (rest) return rest;
    }
    failed.add(key);
    return null;
  };
  return walk(0, 0, hidden, false);
}

/** React's textContent keeps a heading as written while CSS draws it in capitals; NSH lists what is
 * drawn. Every named heading must be in React's texts, so a renamed one fails. */
export function inCapitals(nodes: readonly ReactNode[], headings: readonly string[]): ReactNode[] {
  for (const heading of headings) expect(nodes.some((node) => node.text?.includes(heading))).toBe(true);
  return nodes.map((node) => ({
    testID: node.testID,
    text: node.text && headings.reduce((text, heading) => text.replace(heading, heading.toUpperCase()), node.text),
  }));
}

/** React's textContent also keeps an effort as written, "High", while CSS draws it in small letters. `states` are the ids of the states that can show one. */
export function effortsInSmallLetters(nodes: readonly ReactNode[], states: readonly { id: string }[]): ReactNode[] {
  const efforts = nodes.filter((node) => node.text && states.some(({ id }) => node.testID === `${id}-variant-label`));
  expect(efforts.length).toBeGreaterThan(0);
  return nodes.map((node) => efforts.includes(node) ? { ...node, text: node.text?.toLowerCase() } : node);
}

/** Requires every text of a React layout on screen. React joins the texts a test id holds and
 * leaves out those under a nested test id; NSH lists each on its own and keeps an input's text in
 * its value. `hidden` lists the words React draws for screen readers alone, such as a cross's
 * "Close" or a dialog's unseen description: each counts only when a view carries it as its
 * accessible name or description. A React box 0 px wide shows no text. */
export function expectReactTexts(app: App, nodes: readonly ReactNode[], hidden: readonly string[] = ["Close"], options: TextOptions = {}) {
  const runs = app.texts();
  const lines = runs.flatMap((run) => run.split("\n"));
  const names: string[] = [];
  const collect = (node: Named | null) => {
    for (const said of [node?.name, node?.description]) {
      if (said && hidden.includes(said) && !names.includes(said)) names.push(said);
    }
    for (const child of node?.children ?? []) collect(child);
  };
  collect(app.accessibility());
  for (const field of options.fields ?? []) {
    const value = app.value(`id:${field}`);
    if (value && !names.includes(value)) names.push(value);
  }
  const texts = nodes.filter((node) => node.text && shown(node.text) && node.bounds?.width !== 0);
  expect(texts.length).toBeGreaterThan(0);
  // The test host stops a script that computes too long at a stretch, and a unit can hold a thousand texts.
  const holders = new Map<string, ReactNode[]>();
  const holding = (run: string) => {
    let found = holders.get(run);
    if (!found) holders.set(run, found = texts.filter((other) => other.text?.includes(run)));
    return found;
  };
  for (const node of texts) {
    const text = node.text ?? "";
    const elsewhere = (run: string) => run === LIST_MARKER || options.styled?.(run) === true || holding(run).some((other) => other !== node);
    if (reactTextPieces(runs, text, names, elsewhere) || reactTextPieces(lines, text, names, elsewhere)) continue;
    if (node.testID && app.count(`id:${node.testID}`) === 1 && app.value(`id:${node.testID}`) === text) continue;
    expect({ missing: text, testID: node.testID, runs, names }).toBe(null);
  }
}
