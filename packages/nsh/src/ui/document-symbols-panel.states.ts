import type { DocumentSymbol, DocumentSymbolKind } from "./document-symbols-panel";

type SymbolEntry = [name: string, kind: DocumentSymbolKind, line: number, depth: number];
type SymbolDocument = {
  language?: "markdown" | "typescript" | "python" | "go" | "rust";
  text: string;
  symbols: DocumentSymbol[];
};

function documentWithSymbols(language: SymbolDocument["language"], text: string, entries: SymbolEntry[]): SymbolDocument {
  const lines = text.split("\n");
  return {
    language,
    text,
    symbols: entries.map(([name, kind, line, depth]) => {
      const start = lines.slice(0, line - 1).reduce((offset, sourceLine) => offset + sourceLine.length + 1, 0);
      return { name, kind, line, depth, from: start + (kind === "heading" ? 0 : lines[line - 1].indexOf(name)) };
    }),
  };
}

export const documentSymbolsPanelDocuments = {
  markdown: documentWithSymbols("markdown", [
    "# Title",
    "text",
    "## Part one ##",
    "Setext",
    "---",
    "",
    "### Requirements for a long heading that runs past the width of the symbols panel",
  ].join("\n"), [
    ["Title", "heading", 1, 0],
    ["Part one", "heading", 3, 1],
    ["Setext", "heading", 4, 1],
    ["Requirements for a long heading that runs past the width of the symbols panel", "heading", 7, 2],
  ]),
  typescript: documentWithSymbols("typescript", [
    "export function foo() {}",
    "export const bar = async () => 2;",
    "const notAFunction = 3;",
    "class Baz {",
    "  method() {}",
    "  static helper = () => 1;",
    "}",
    "interface Shape { a: string }",
    "type Alias = string;",
    "enum Color { Red }",
  ].join("\n"), [
    ["foo", "function", 1, 0],
    ["bar", "function", 2, 0],
    ["Baz", "class", 4, 0],
    ["method", "method", 5, 1],
    ["helper", "method", 6, 1],
    ["Shape", "class", 8, 0],
    ["Alias", "type", 9, 0],
    ["Color", "type", 10, 0],
  ]),
  python: documentWithSymbols("python", "def foo():\n  pass\nclass Bar:\n  def m(self):\n    pass", [
    ["foo", "function", 1, 0],
    ["Bar", "class", 3, 0],
    ["m", "function", 4, 1],
  ]),
  go: documentWithSymbols("go", "package main\nfunc Foo() {}\nfunc (s *S) M() {}\ntype S struct {}", [
    ["Foo", "function", 2, 0],
    ["M", "method", 3, 0],
    ["S", "type", 4, 0],
  ]),
  rust: documentWithSymbols("rust", "fn foo() {}\nstruct S {}\nimpl S {\n  fn m(&self) {}\n}\nmod inner {}", [
    ["foo", "function", 1, 0],
    ["S", "class", 2, 0],
    ["S", "class", 3, 0],
    ["m", "function", 4, 1],
    ["inner", "module", 6, 0],
  ]),
  rtl: documentWithSymbols("markdown", "# دليل الاستخدام\n\n## التثبيت", [
    ["دليل الاستخدام", "heading", 1, 0],
    ["التثبيت", "heading", 3, 1],
  ]),
  plain: documentWithSymbols(undefined, "plain text", []),
};

export type DocumentSymbolsPanelDocument = keyof typeof documentSymbolsPanelDocuments;

export type DocumentSymbolsPanelState = {
  id: string;
  width: number;
  height: number;
  direction?: "rtl";
  interactive?: boolean;
  props: { open: boolean; document: DocumentSymbolsPanelDocument | null };
};

export const documentSymbolsPanelRows: readonly (readonly DocumentSymbolsPanelState[])[] = [
  [
    { id: "document-symbols-panel-open", width: 360, height: 282, interactive: true, props: { open: true, document: "markdown" } },
    { id: "document-symbols-panel-code", width: 520, height: 282, props: { open: true, document: "typescript" } },
    { id: "document-symbols-panel-narrow", width: 220, height: 282, props: { open: true, document: "markdown" } },
  ],
  [
    { id: "document-symbols-panel-python", width: 360, height: 182, props: { open: true, document: "python" } },
    { id: "document-symbols-panel-go", width: 360, height: 182, props: { open: true, document: "go" } },
    { id: "document-symbols-panel-rust", width: 360, height: 182, props: { open: true, document: "rust" } },
  ],
  [
    { id: "document-symbols-panel-empty", width: 360, height: 124, props: { open: true, document: null } },
    { id: "document-symbols-panel-no-parser", width: 360, height: 124, props: { open: true, document: "plain" } },
    { id: "document-symbols-panel-rtl", width: 360, height: 124, direction: "rtl", props: { open: true, document: "rtl" } },
  ],
  [
    { id: "document-symbols-panel-closed", width: 360, height: 40, props: { open: false, document: "markdown" } },
  ],
];

export const documentSymbolsPanelStates = documentSymbolsPanelRows.flat();
