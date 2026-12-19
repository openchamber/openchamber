import { computed, signal, untracked } from "nsh";
import type { ViewRef } from "nsh";
import type { TextViewBlock, TextViewDocument, TextViewInline } from "nsh/base";

import type { PreviewHeading } from "./markdown-preview-outline";

export type MarkdownMark = { terms: string[]; current: number; quiet: boolean };
export type MarkdownMarkPlace = { view: ViewRef; top: number; height: number; kind: "match" | "heading" };

const ASCII = /^[\u0000-\u007f]*$/;
const encoder = new TextEncoder();
const utf8Length = (text: string) => encoder.encode(text).length;

function lowered(text: string): string | null {
  if (ASCII.test(text)) return text.toLowerCase();
  let out = "";
  for (const character of text) {
    const lower = character.toLowerCase();
    if ([...lower].length !== 1 || utf8Length(lower) !== utf8Length(character)) return null;
    out += lower;
  }
  return out;
}

function countInRun(text: string, term: string): number {
  const haystack = lowered(text);
  if (!haystack || !term) return 0;
  let count = 0;
  for (let at = haystack.indexOf(term); at !== -1; at = haystack.indexOf(term, at + term.length)) count += 1;
  return count;
}

type Visit = { run: (text: string) => void; heading?: (level: number, content: TextViewInline[]) => void };

function visitInlines(content: readonly TextViewInline[], visit: Visit): void {
  for (const inline of content) {
    if (inline.type === "text" || inline.type === "keyboard") visit.run(inline.text);
    else if (inline.type === "code") visit.run(inline.code);
    else if (inline.type !== "custom" && "content" in inline) visitInlines(inline.content, visit);
  }
}

function visitBlocks(blocks: readonly TextViewBlock[], visit: Visit): void {
  for (const block of blocks) {
    switch (block.type) {
      case "paragraph": visitInlines(block.content, visit); break;
      case "heading":
        visit.heading?.(block.level, block.content);
        visitInlines(block.content, visit);
        break;
      case "blockquote": visitBlocks(block.children, visit); break;
      case "list": for (const item of block.items) visitBlocks(item.children, visit); break;
      case "codeBlock":
        if (block.content?.length) visitInlines(block.content, visit);
        else visit.run(block.code);
        break;
      case "table": {
        for (const cells of [block.head, ...(block.rows ?? [])]) for (const cell of cells) visitInlines(cell.content, visit);
        break;
      }
      case "details":
        visitInlines(block.summary, visit);
        visitBlocks(block.children, visit);
        break;
    }
  }
}

const visitDocument = (document: TextViewDocument, visit: Visit) => {
  visitBlocks(document.blocks, visit);
  for (const note of document.footnotes ?? []) visitBlocks(note.children, visit);
};

export function countDocumentMatches(document: TextViewDocument, query: string): number {
  const term = query.trim().toLowerCase();
  if (!term) return 0;
  let total = 0;
  visitDocument(document, { run: (text) => { total += countInRun(text, term); } });
  return total;
}

const runsOf = (content: readonly TextViewInline[]): string[] => {
  const runs: string[] = [];
  visitInlines(content, { run: (text) => { runs.push(text); } });
  return runs;
};

export function documentHeadings(document: TextViewDocument): PreviewHeading[] {
  const headings: PreviewHeading[] = [];
  visitDocument(document, {
    run: () => undefined,
    heading: (level, content) => {
      const text = runsOf(content).join("").replace(/\s+/g, " ").trim();
      if (text) headings.push({ level, text });
    },
  });
  return headings;
}

export function headingMark(document: TextViewDocument, index: number): MarkdownMark | null {
  let seen = -1;
  let term: string | null = null;
  visitDocument(document, {
    run: () => undefined,
    heading: (_level, content) => {
      const runs = runsOf(content);
      if (!runs.join("").trim()) return;
      seen += 1;
      if (seen === index) term = runs.map((run) => lowered(run)?.trim()).find((run) => run) ?? null;
    },
  });
  if (term === null) return null;
  const wanted: string = term;
  let before = 0;
  let at = -1;
  let current: number | null = null;
  visitDocument(document, {
    heading: (_level, content) => {
      if (!runsOf(content).join("").trim()) return;
      at += 1;
      if (at === index) current = before;
    },
    run: (text) => { before += countInRun(text, wanted); },
  });
  return current === null ? null : { terms: [wanted], current, quiet: true };
}

export type MarkdownFind = ReturnType<typeof createMarkdownFind>;

export function createMarkdownFind(onPlace: (place: MarkdownMarkPlace) => void) {
  const readDocument = signal<(() => TextViewDocument) | null>(null);
  const match = signal<MarkdownMark | null>(null);
  const jump = signal<MarkdownMark | null>(null);
  const mark = computed(() => jump() ?? match());
  let placed: MarkdownMark | null = null;
  return {
    mark,
    attach(read: () => TextViewDocument) {
      readDocument.set(read);
      return () => { if (untracked(readDocument) === read) readDocument.set(null); };
    },
    count: (query: string) => {
      const read = untracked(readDocument);
      return read ? untracked(() => countDocumentMatches(read(), query)) : 0;
    },
    headings: () => {
      const read = readDocument();
      return read ? documentHeadings(read()) : [];
    },
    showMatch(next: { query: string; index: number; total: number } | null) {
      const term = next?.query.trim() ?? "";
      match.set(next && term && next.total > 0 ? { terms: [term], current: next.index, quiet: false } : null);
    },
    showHeading(index: number) {
      const read = untracked(readDocument);
      const next = read ? untracked(() => headingMark(read(), index)) : null;
      if (next) jump.set(next);
    },
    report(view: ViewRef, top: number, height: number) {
      const shown = untracked(mark);
      if (!shown || shown === placed) return;
      placed = shown;
      onPlace({ view, top, height, kind: shown.quiet ? "heading" : "match" });
      if (!shown.quiet) return;
      placed = untracked(match);
      jump.set(null);
    },
  };
}
