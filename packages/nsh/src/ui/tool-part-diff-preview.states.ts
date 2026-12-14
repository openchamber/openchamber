import type { ToolPartDiffPreviewProps, ToolPatchDiff } from "./tool-part-diff-preview";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: ToolPartDiffPreviewProps;
};

type Layout = NonNullable<ToolPatchDiff["layouts"]["unified"]>;
type Row = Layout["rows"][number];
type Cell = Extract<Row, { kind: "line" }>["cells"][number];

const row = (...cells: Cell[]): Row => ({ kind: "line", cells });
const line = (kind: NonNullable<Cell>["kind"], number: number, text: string): Cell => ({ kind, number, text });

function state(
  name: string,
  diff: string,
  diffViewMode: ToolPartDiffPreviewProps["diffViewMode"],
  layout?: Layout,
  width = 352,
  direction: State["direction"] = "ltr",
): State {
  return {
    id: `tool-part-diff-preview-${name}`,
    width,
    direction,
    props: { diff, diffViewMode, patchDiff: layout && { patch: diff, layouts: { [diffViewMode]: layout } } },
  };
}

const settings = [
  "--- a/options.txt",
  "+++ b/options.txt",
  "@@ -1,2 +1,3 @@",
  " [preview]",
  "-color = grey",
  "+color = blue",
  "+count = 12",
  "",
].join("\n");

const context = line("context", 1, "[preview]");
const deleted: Cell = { kind: "deletion", number: 2, runs: [{ text: "color = " }, { text: "grey", emphasis: true }] };
const added: Cell = { kind: "addition", number: 2, runs: [{ text: "color = " }, { text: "blue", emphasis: true }] };
const extra = line("addition", 3, "count = 12");
const unified = ["unified"] as const;
const split = ["before", "after"] as const;

const translated = "Eine ausführliche Vorschau der Änderungen am Nachrichtenverlauf";
const narrow = [
  "diff --git a/locale.txt b/locale.txt",
  "new file mode 100644",
  "--- /dev/null",
  "+++ b/locale.txt",
  "@@ -0,0 +1 @@",
  `+${translated}`,
  "",
].join("\n");

const rtl = [
  "--- a/locale.txt",
  "+++ b/locale.txt",
  "@@ -1 +1,2 @@",
  " preview",
  "+تم تحديث المعاينة",
  "",
].join("\n");

const gaps = [
  "--- a/items.txt",
  "+++ b/items.txt",
  "@@ -1 +1 @@",
  "-item = first",
  "+item = initial",
  "@@ -12 +12 @@",
  " final item",
  "",
].join("\n");

const eof = "No newline at end of file";
const removal = [
  "diff --git a/removed.txt b/removed.txt",
  "deleted file mode 100644",
  "--- a/removed.txt",
  "+++ /dev/null",
  "@@ -1 +0,0 @@",
  "-obsolete",
  `\\ ${eof}`,
  "",
].join("\n");

const typescript = [
  "--- a/index.ts",
  "+++ b/index.ts",
  "@@ -1 +1,2 @@",
  " ",
  "+return 42;",
  "",
].join("\n");

const metadata = [
  "diff --git a/before.txt b/after.txt",
  "similarity index 100%",
  "rename from before.txt",
  "rename to after.txt",
  "",
].join("\n");

export const toolPartDiffPreviewStates: readonly (readonly State[])[] = [
  [
    state("unified", settings, "unified", { columns: unified, rows: [row(context), row(deleted), row(added), row(extra)] }),
    state("split", settings, "side-by-side", { columns: split, rows: [row(context, context), row(deleted, added), row(null, extra)] }),
    state("rtl", rtl, "side-by-side", {
      columns: split,
      rows: [row(line("context", 1, "preview"), line("context", 1, "preview")), row(null, line("addition", 2, "تم تحديث المعاينة"))],
    }, 352, "rtl"),
    state("metadata-only", metadata, "unified", { columns: unified, rows: [] }),
  ],
  [
    state("narrow", narrow, "side-by-side", { columns: ["after"], rows: [row(line("addition", 1, translated))] }, 164),
    state("gaps", gaps, "unified", {
      columns: unified,
      rows: [
        row({ kind: "deletion", number: 1, runs: [{ text: "item = " }, { text: "first", emphasis: true }] }),
        row({ kind: "addition", number: 1, runs: [{ text: "item = " }, { text: "initial", emphasis: true }] }),
        { kind: "separator", label: "10 unmodified lines" },
        row(line("context", 12, "final item")),
      ],
    }),
    state("deleted", removal, "side-by-side", {
      columns: ["before"],
      rows: [row(line("deletion", 1, "obsolete")), row({ kind: "deletion", text: eof })],
    }),
    state("syntax", typescript, "unified", {
      columns: unified,
      rows: [
        row(line("context", 1, "")),
        row({ kind: "addition", number: 2, runs: [
          { text: "return", color: "var(--syntax-keyword-return)" },
          { text: " " },
          { text: "42", color: "var(--syntax-number)" },
          { text: ";", color: "var(--syntax-punctuation)" },
        ] }),
      ],
    }),
  ],
  [
    state("malformed", "Unexpected patch output for options.txt", "unified"),
    state("empty", "", "unified"),
    state("multi-file", `${removal}${narrow}`, "side-by-side", undefined, 440),
  ],
];
