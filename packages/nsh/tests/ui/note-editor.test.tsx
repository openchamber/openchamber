import { expectReactBox } from "../helpers/react-box";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { highlightTree, tagHighlighter, tags } from "@lezer/highlight";
import { describe, expect, test } from "nsh/test";

import type { NoteMarkdownSyntax } from "../../src/ui/note-editor.marks";
import { createNoteSyntaxParser } from "../../src/ui/note-editor.syntax";
import { activeNoteLines, noteDecorations } from "../../src/ui/note-editor.marks";
import { NOTE_EDITOR_BODY, NOTE_EDITOR_LIMITED_ID, NOTE_EDITOR_LIVE_ID, NOTE_EDITOR_TYPED, noteEditorStates } from "../../src/ui/note-editor.states";
import interactions from "../../units/note-editor/interactions.json";
import reactDark from "../../units/note-editor/react.dark.layout.json";
import reactLight from "../../units/note-editor/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const parseNoteSyntax = (value: string) => createNoteSyntaxParser()(value);

const reactParser = markdown({ base: markdownLanguage }).language.parser;
const reactHighlight = tagHighlighter([
  { tag: [tags.heading, tags.strong], class: "font-semibold" },
  { tag: tags.emphasis, class: "italic" },
  { tag: tags.strikethrough, class: "line-through" },
  { tag: tags.link, class: "text-primary underline" },
  { tag: [tags.url, tags.processingInstruction, tags.quote], class: "text-muted-foreground" },
  { tag: tags.monospace, class: "mono" },
]);

function reactSyntax(value: string): NoteMarkdownSyntax {
  const tree = reactParser.parse(value);
  const nodes: NoteMarkdownSyntax["nodes"][number][] = [];
  const highlights: NoteMarkdownSyntax["highlights"][number][] = [];
  tree.iterate({ enter: ({ name, from, to, node }) => { nodes.push({ name, from, to, parent: node.parent?.name }); } });
  highlightTree(tree, reactHighlight, (from, to, classes) => {
    const styles = classes.split(" ");
    highlights.push({ from, to, class: styles.filter((style) => style !== "mono").join(" "), monospace: styles.includes("mono") });
  });
  return { value, nodes, highlights };
}

const SAMPLES = [
  "# Title\n\n## Sub\n### Third\n#### Fourth",
  "plain **bold** *italic* ~~gone~~ `code` [link](https://openchamber.dev) <https://auto.link>",
  "- one\n- two\n  - nested\n1. first\n2. second\n- [ ] task\n- [x] done",
  "> quoted **text**\n> more\n\n```ts\nconst a = 1;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |",
  "*<b>x</b>* **bold <i>tag</i>** [<u>link</u>](https://openchamber.dev)\n> <p>quoted</p>",
  "H~2~O and x^2^ :smile: <b>html</b> <!-- note -->\n\n<div>\nblock\n</div>",
];

const LONG_NOTE = `${[
  "# Release plan",
  "Ship the **desktop** build first, then the *mobile* one, and read [the checklist](https://openchamber.dev/checklist) before tagging.",
  "## Before the tag",
  "- update the `changelog`\n- check ~~old~~ new downloads\n  - macOS\n  - Windows",
  "> Nobody tags on **Friday**.\n> Ask in the channel first.",
  "```ts\nconst tag = \"**not bold**\";\npublish(tag);\n```",
  "### Who does what",
  "| part | owner |\n|---|---|\n| build | *Ann* |\n| notes | **Max** |",
  "The notes go out with the <https://openchamber.dev/blog> post, and <b>every</b> link in them is opened once by hand.",
  "1. build\n2. sign\n3. upload",
  "#### Afterwards",
  "Watch the `errors` page for an hour and *write down* what came in.",
].join("\n\n")}\n`;

const LONG_NOTE_EDITS: readonly (readonly [place: string, edits: readonly (readonly [before: string, after: string])[]])[] = [
  ["start", [["# Release", "## Spring release"], ["## Spring release", "Release"], ["Release plan\n\n", ""], ["Ship the", "# Ship\n\n> Ship the"]]],
  ["middle", [["Nobody tags", "Nobody *ever* tags"], ["```ts", "Run this:\n\n```ts"], ["publish(tag);\n```", "publish(tag);"], ["publish(tag);", "publish(tag);\n```"], ["> Ask in the channel first.\n", ""]]],
  ["end", [["what came in.", "what **came** in."], ["what **came** in.\n", "what **came** in.\n\n- done\n"], ["- done", "- **done**"], ["#### Afterwards", "Afterwards"], ["an hour", "an `hour`"], ["\n\n- **done**\n", "\n"], ["in.\n", "in."]]],
  ["start, middle and end in turn", [["# Release", "# Big release"], ["Nobody", "**Nobody**"], ["came in.\n", "came in.\n\nBye\n"], ["# Big release", "# Release"], ["- update the", "- [x] update the"]]],
];

type ReferenceNode = { testID: string; bounds: { height: number }; background: string | null; text: string | null };

function shown(value: string, active: ReadonlySet<number> = new Set()): string[] {
  const decorations = noteDecorations(parseNoteSyntax(value), active);
  return value.split("\n").map((text, line) => {
    const replacements = decorations
      .filter(({ label, range }) => label != null && range.start.line === line && range.end.line === line)
      .sort((left, right) => right.range.start.column - left.range.start.column);
    for (const { range, label } of replacements) {
      text = text.slice(0, range.start.column) + label + text.slice(range.end.column);
    }
    return text;
  });
}

const editor = (id: string) => `id:${id}-editor`;
const live = editor(NOTE_EDITOR_LIVE_ID);
const limited = editor(NOTE_EDITOR_LIMITED_ID);

describe("NoteEditor", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws every frame and editor at React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("note-editor", { colorScheme: scheme });
      for (const { id } of noteEditorStates) {
        for (const testID of [`${id}-frame`, id, `${id}-editor`]) {
          const expected = react.nodes.find((node: ReferenceNode) => node.testID === testID);
          const selector = `id:${testID}`;
          expect({ testID, reference: Boolean(expected), count: app.count(selector) }).toEqual({ testID, reference: true, count: 1 });
          expectReactBox({ testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            testID, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
    });
  }

  test("reads as formatted text, with hidden markers and bullets", async () => {
    const app = await openUnit("note-editor");
    const lines = shown(NOTE_EDITOR_BODY);
    expect(lines).toEqual(["Release", "• push the tag", "• check changelog"]);
    const body = reactLight.nodes.find((node: ReferenceNode) => node.testID === "note-editor-body-editor");
    expect(lines.join("")).toBe(body?.text);
    expect(app.texts().join("\n")).toContain("Release");
    expect(app.texts().join("\n")).not.toContain("**tag**");
  });

  test("Tab focuses the editor, ArrowDown shows the active line's markers, and Tab leaves it", async () => {
    const app = await openUnit("note-editor");
    await app.keyboard.press("tab");
    expect(app.texts().join("\n")).toContain("## Release");
    await app.keyboard.press("down");
    const cursor = { line: 1, column: 0 };
    expect(shown(NOTE_EDITOR_BODY, activeNoteLines(true, [{ anchor: cursor, head: cursor }]))).toEqual([
      "Release", "- push the **tag**", "• check changelog",
    ]);
    expect(app.texts().join("\n")).toContain("**tag**");
    expect(app.texts().join("\n")).not.toContain("## Release");
    await app.keyboard.press("tab");
    expect(probeCount(app, `${NOTE_EDITOR_LIVE_ID}:onBlur`)).toBe(1);
    expect(app.texts().join("\n")).not.toContain("**tag**");
    expect(probeCount(app, `${NOTE_EDITOR_LIVE_ID}:onChange`)).toBe(0);
  });

  test("parses and styles every Markdown form as React's markdownLanguage does", () => {
    for (const value of SAMPLES) {
      const lines = new Set(value.split("\n").map((_, line) => line));
      for (const active of [new Set<number>(), lines]) {
        expect({ value, decorations: noteDecorations(parseNoteSyntax(value), active) })
          .toEqual({ value, decorations: noteDecorations(reactSyntax(value), active) });
      }
    }
  });

  test("reparsing after each edit gives the same syntax as a fresh parse", () => {
    const parse = createNoteSyntaxParser();
    const edits = ["# Title", "# Title\n", "# Title\n- item", "# Title\n- **item**", "# Tit\n- **item**", "> # Tit\n- **item**\n```\ncode", "x"];
    for (const value of [...edits, ...SAMPLES, ...SAMPLES.slice().reverse()]) {
      expect(parse(value)).toEqual(parseNoteSyntax(value));
    }
  });

  for (const [place, edits] of LONG_NOTE_EDITS) {
    test(`reparsing a long note after edits at the ${place} gives the same syntax as a fresh parse`, () => {
      const parse = createNoteSyntaxParser();
      let value = LONG_NOTE;
      expect(parse(value)).toEqual(parseNoteSyntax(value));
      for (const [before, after] of edits) {
        expect(value).toContain(before);
        value = value.replace(before, after);
        expect(parse(value)).toEqual(parseNoteSyntax(value));
      }
    });
  }

  test("keeps fenced code literal and uses the parser's link ranges", () => {
    const value = "```\n**not bold**\n```\nsee [docs](https://openchamber.dev)";
    expect(shown(value)).toEqual(["```", "**not bold**", "```", "see docs"]);
  });

  test("passes the whole untouched Markdown including the new line to onChange", async () => {
    const app = await openUnit("note-editor");
    await app.press(live);
    await app.type(live, NOTE_EDITOR_TYPED);
    expect(app.storage()[`${NOTE_EDITOR_LIVE_ID}:value`]).toBe(`${NOTE_EDITOR_BODY}${NOTE_EDITOR_TYPED}`);
  });

  test("rejects an edit past maxLength without changing the note or disabling the editor", async () => {
    const app = await openUnit("note-editor");
    await app.type(limited, "x");
    expect(probeCount(app, `${NOTE_EDITOR_LIMITED_ID}:onChange`)).toBe(0);
    expect(app.enabled(limited)).toBe(true);
    await app.press(live);
    await app.type(live, "x");
    expect(probeCount(app, `${NOTE_EDITOR_LIVE_ID}:onChange`)).toBe(1);
    expect(app.storage()[`${NOTE_EDITOR_LIVE_ID}:value`]).toBe(`${NOTE_EDITOR_BODY}x`);
    expect(probeCount(app, `${NOTE_EDITOR_LIMITED_ID}:onBlur`)).toBe(1);
  });

  test("pointer focus and Enter insert a newline in the empty editor", async () => {
    const app = await openUnit("note-editor");
    await app.press(editor("note-editor-empty"));
    await app.keyboard.press("enter");
    expect(app.storage()["note-editor-empty:value"]).toBe("\n");
    expect(probeCount(app, "note-editor-empty:onChange")).toBe(1);
  });

  test("each editor is an enabled textbox named by ariaLabel", async () => {
    const app = await openUnit("note-editor");
    const contract = interactions.find(({ id }) => id === "note-editor-live-focused")?.control;
    expect(contract).toEqual({ role: "textbox", name: "Note text", disabled: false });
    // A field reports no role in a headless run. The browser gives it the textbox role, and naming the role here as well
    // wraps it in a second textbox without a name.
    for (const { id } of noteEditorStates) {
      expect(app.value(editor(id))).not.toBeNull();
      const named = `id:${id} >> label:${contract?.name}`;
      expect(app.count(named)).toBe(1);
      expect(app.accessibility(named)?.disabled).toBe(contract?.disabled);
      expect(app.accessibility(editor(id))?.role).toBeUndefined();
    }
  });
});
