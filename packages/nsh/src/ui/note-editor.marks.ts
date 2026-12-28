import { token } from "nsh";
import type { EditorDecoration, EditorPosition, EditorSelection } from "nsh/base";

type SyntaxRange = { from: number; to: number };
type SyntaxNode = SyntaxRange & { name: string; parent?: string };

export type NoteMarkdownSyntax = {
  value: string;
  nodes: readonly SyntaxNode[];
  highlights: readonly (SyntaxRange & { class: string; monospace?: boolean })[];
};

export const NOTE_FONT_SIZE = 14;
const CODE_FONT_SIZE = NOTE_FONT_SIZE * 0.9;
const HIDDEN_MARKS = new Set(["HeaderMark", "EmphasisMark", "CodeMark", "StrikethroughMark", "LinkMark", "URL", "QuoteMark"]);
const HEADINGS = [
  { scale: 1.5, lineClass: "pt-[0.525rem]" },
  { scale: 1.3, lineClass: "pt-[0.34125rem]" },
  { scale: 1.15, lineClass: "pt-[0.20125rem]" },
  { scale: 1, lineClass: null },
];

export function activeNoteLines(focused: boolean, selections: readonly EditorSelection[]): Set<number> {
  const lines = new Set<number>();
  if (!focused) return lines;
  for (const { anchor, head } of selections) {
    const first = Math.min(anchor.line, head.line);
    const last = Math.max(anchor.line, head.line);
    for (let line = first; line <= last; line += 1) lines.add(line);
  }
  return lines;
}

export function noteDecorations(syntax: NoteMarkdownSyntax, active: ReadonlySet<number>): EditorDecoration[] {
  const { value, nodes, highlights } = syntax;
  const starts = [0];
  for (let index = value.indexOf("\n"); index !== -1; index = value.indexOf("\n", index + 1)) {
    starts.push(index + 1);
  }
  const position = (offset: number): EditorPosition => {
    let low = 0;
    let high = starts.length;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (starts[middle] <= offset) low = middle;
      else high = middle;
    }
    return { line: low, column: offset - starts[low] };
  };
  const range = (from: number, to: number) => ({ start: position(from), end: position(to) });
  const lineDecorations = new Map<number, EditorDecoration>();
  const decorateLine = (line: number, decoration: Omit<EditorDecoration, "range">) => {
    lineDecorations.set(line, {
      range: range(starts[line], (starts[line + 1] ?? value.length + 1) - 1),
      ...decoration,
    });
  };
  const marks = highlights.map(({ from, to, class: className, monospace }) => {
    const decoration: EditorDecoration = { range: range(from, to), class: className };
    if (monospace) {
      decoration.fontFamily = token("font-mono");
      decoration.fontSize = CODE_FONT_SIZE;
    }
    return decoration;
  });
  let fencedEnd = 0;
  for (const { name, parent, from, to } of nodes) {
    if (from < fencedEnd) continue;
    const { line } = position(from);
    if (name.startsWith("ATXHeading")) {
      const heading = HEADINGS[Math.min(Number(name.slice(-1)), 4) - 1];
      decorateLine(line, { class: "font-semibold", fontSize: NOTE_FONT_SIZE * heading.scale, lineClass: heading.lineClass });
    } else if (name === "FencedCode" || name === "Blockquote") {
      const fenced = name === "FencedCode";
      if (fenced) fencedEnd = to;
      const decoration = fenced
        ? { lineClass: "bg-surface-muted px-[0.70875rem]", fontFamily: token("font-mono"), fontSize: CODE_FONT_SIZE }
        : { class: "text-muted-foreground", lineClass: "border-s-2 border-interactive-border ps-[0.65625rem]" };
      for (let blockLine = line; blockLine <= position(to).line; blockLine += 1) {
        decorateLine(blockLine, decoration);
      }
    } else if (name === "InlineCode") {
      marks.push({
        range: range(from, to),
        class: "rounded-md bg-markdown-inline-code-bg/50 px-[0.30625rem] text-markdown-inline-code/90",
      });
    } else if (!active.has(line)) {
      if (name === "ListMark" && /^[-*+]$/.test(value.slice(from, to))) {
        marks.push({ range: range(from, to), label: "•", labelClass: "pe-[0.0875rem] text-muted-foreground" });
      } else if (HIDDEN_MARKS.has(name) && (name !== "URL" || parent === "Link")) {
        const trailingSpace = (name === "HeaderMark" || name === "QuoteMark") && value[to] === " ";
        marks.push({ range: range(from, to + Number(trailingSpace)), label: "" });
      }
    }
  }
  return [...lineDecorations.values(), ...marks];
}

export function normalizeNoteValue(value: string) {
  return value.replace(/\r\n?/g, "\n");
}
