import type { MarkdownTableProps } from "./markdown-table";

type Node = NonNullable<MarkdownTableProps["node"]>;
type Child = Node["children"][number];
const text = (value: string): Child => ({ type: "text", value });
const el = (tagName: string, children: Child[], properties: Node["properties"] = {}): Node =>
  ({ type: "element", tagName, properties, children });
const row = (tag: "td" | "th", ...values: Child[]) => el("tr", values.map((value) => el(tag, [value])));
const table = (head?: Node, body?: Node) => el("table", [
  ...(head ? [el("thead", [head])] : []),
  ...(body ? [el("tbody", [body])] : []),
]);

const headings = row("th", text("Item"), text("Status"));
const basic = table(headings, row("td", text("Draft"), text("Ready")));
const exports = table(headings, row("td", text('a|b, "c"'), el("a", [text("[Docs]")], { href: "https://example.com/a (b)|c" })));
const refused = table(headings, row("td", text("Retry"), text("Clipboard denied")));
const wide = table(
  row("th", text("Name"), text("Description")),
  row("td", text("Draft"), text("A longer description that wraps when the file preview is narrow.")),
);
const arabic = table(row("th", text("الملف"), text("الحالة")), row("td", text("المسودة"), text("وصف طويل يظهر على أكثر من سطر عندما يكون عرض معاينة الملف ضيقًا.")));

export type MarkdownTableState = {
  id: string;
  width: number;
  node: Node;
  natural?: number[];
  dir?: "rtl";
  purpose?: "copy" | "image";
  settled?: boolean;
  resize?: boolean;
  chat?: boolean;
  nested?: boolean;
  saved?: number;
  clipboard?: "success" | "failure";
};

export const markdownTableStates: readonly MarkdownTableState[] = [
  { id: "markdown-table-base", width: 256, node: basic, natural: [80, 104] },
  { id: "markdown-table-export-actions", width: 256, node: exports, natural: [104, 104], clipboard: "success" },
  { id: "markdown-table-copy-failure", width: 256, node: refused, natural: [104, 155], clipboard: "failure" },
  { id: "markdown-table-narrow", width: 150, node: wide, natural: [80, 480] },
  { id: "markdown-table-rtl", width: 256, node: arabic, natural: [96, 360], dir: "rtl" },
  { id: "markdown-table-pending", width: 270, node: basic, settled: false },
  { id: "markdown-table-header-only", width: 256, node: table(row("th", text("Type"), text("Value"))), natural: [68, 72] },
  { id: "markdown-table-empty", width: 256, node: table(), natural: [] },
  { id: "markdown-table-copy-purpose", width: 256, node: basic, natural: [80, 104], purpose: "copy", resize: true },
  { id: "markdown-table-image-purpose", width: 256, node: basic, natural: [80, 104], purpose: "image" },
  { id: "markdown-table-resizable", width: 256, node: basic, natural: [80, 104], resize: true, saved: 124 },
  { id: "markdown-table-chat", width: 240, node: wide, natural: [80, 480], chat: true },
  { id: "markdown-table-chat-nested", width: 240, node: wide, natural: [80, 480], chat: true, nested: true },
];

export const CHAT_WIDTH = 450;

export const markdownTableColumns = [
  markdownTableStates.slice(0, 3).concat(markdownTableStates.slice(5, 6), markdownTableStates.slice(7, 8)),
  markdownTableStates.slice(3, 5).concat(markdownTableStates.slice(6, 7), markdownTableStates.slice(10, 11)),
  markdownTableStates.slice(8, 10).concat(markdownTableStates.slice(11)),
];
