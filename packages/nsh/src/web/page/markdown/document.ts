import type { TextViewBlock, TextViewCustomNode, TextViewInline, TextViewTable, TextViewTableCell } from "nsh/base";

export type Inline = TextViewInline;
export type Runs = readonly number[];
type Read = { lines?: readonly Runs[]; level?: 1 | 2 | 3 | 4 | 5 | 6 };
export type Block = TextViewBlock & Read;
export type BlockOf<T extends Block["type"]> = Extract<TextViewBlock, { type: T }> & Read;
export type InlineOf<T extends Inline["type"]> = Extract<Inline, { type: T }>;
export type Cell = TextViewTableCell;
export type Footnote = { label: string; index: number; children: Block[] };
export type Change = { streaming: boolean; from: number; blocks: Block[]; footnotes?: Footnote[] };

export const same = <T extends Block | Inline>(a: T, b: T): boolean => JSON.stringify(a) === JSON.stringify(b);

export const ownLine = (inline: Inline | undefined): boolean => inline?.type === "math" && "display" in inline && inline.display === true;

export function endsInFormula(inlines: readonly Inline[], side: "start" | "end"): boolean {
  const edge = side === "start" ? inlines[0] : inlines.at(-1);
  if (edge?.type === "text" && !edge.text.trim()) return endsInFormula(side === "start" ? inlines.slice(1) : inlines.slice(0, -1), side);
  return edge !== undefined && edge.type !== "custom" && "content" in edge ? endsInFormula(edge.content, side) : ownLine(edge);
}

type Custom = InlineOf<"custom"> | BlockOf<"custom">;

export function liveCustom(now: () => Custom): TextViewCustomNode {
  return {
    get name() { return now().name; },
    get text() { return now().text; },
    get attributes() { return now().attributes; },
    get content() { return now().content; },
    get children() {
      const node = now();
      return "children" in node ? node.children : undefined;
    },
  };
}

export function liveTable(now: () => BlockOf<"table">): TextViewTable {
  return {
    get align() { return now().align; },
    get head() { return now().head; },
    get rows() { return now().rows; },
  };
}

export function inlineText(inlines: readonly Inline[], own: boolean): string {
  let out = "";
  for (const inline of inlines) {
    if (inline.type === "text" || inline.type === "keyboard") out += inline.text;
    else if (inline.type === "custom") out += inline.content?.length ? inlineText(inline.content, own) : inline.text ?? "";
    else if ("content" in inline) out += inlineText(inline.content, own);
    else if (own) out += " ";
    else if (inline.type === "code") out += inline.code;
    else if (inline.type === "math") out += inline.tex;
  }
  return out;
}

export function blocksText(blocks: readonly Block[]): string {
  let out = "";
  for (const block of blocks) {
    out += " ";
    if (block.type === "paragraph" || block.type === "heading") out += inlineText(block.content, true);
    else if (block.type === "custom") out += inlineText(block.content ?? [], true) + blocksText(block.children ?? []);
  }
  return out;
}

export const rowsOf = (table: TextViewTable): Cell[][] => [...(table.head.length ? [table.head] : []), ...table.rows ?? []];

function eachInline(inlines: readonly Inline[], see: (code: string) => void): void {
  for (const inline of inlines) {
    if (inline.type === "code") see(inline.code);
    else if (inline.type !== "link" && "content" in inline) eachInline(inline.content ?? [], see);
  }
}

export function eachCode(blocks: readonly Block[], inline: (code: string) => void, block: (code: string) => void): void {
  for (const at of blocks) {
    if (at.type === "paragraph" || at.type === "heading") eachInline(at.content, inline);
    else if (at.type === "codeBlock") block(at.code);
    else if (at.type === "blockquote") eachCode(at.children, inline, block);
    else if (at.type === "list") for (const item of at.items) eachCode(item.children, inline, block);
    else if (at.type === "table") for (const row of rowsOf(at)) for (const cell of row) {
      eachInline(cell.content, inline);
      eachCode(cell.children ?? [], inline, block);
    }
    else if (at.type === "details") {
      eachInline(at.summary, inline);
      eachCode(at.children, inline, block);
    } else if (at.type === "custom") {
      eachInline(at.content ?? [], inline);
      eachCode(at.children ?? [], inline, block);
    }
  }
}
