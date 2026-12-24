import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { AccessibilityNode, App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { t } from "../../src/lib/i18n";
import type { DocumentSymbol } from "../../src/ui/document-symbols-panel";
import { documentSymbolsPanelDocuments, documentSymbolsPanelStates } from "../../src/ui/document-symbols-panel.states";
import interactions from "../../units/document-symbols-panel/interactions.json";
import reactDark from "../../units/document-symbols-panel/react.dark.layout.json";
import reactLight from "../../units/document-symbols-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "document-symbols-panel";
const OPEN = `${UNIT}-open`;
const search = (label = t("filesView.symbols.placeholder")) => `id:${OPEN}-command-root >> label:${label} >> nth=0`;
const markdown = documentSymbolsPanelDocuments.markdown.symbols;
const row = (state: string, from: number) => `id:${state}-command-${from}`;
// React opens the panel with its first symbol selected, so this is its fill for whichever row is selected.
const selectedFill = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${OPEN}-command-${markdown[0].from}`)?.background;
const selectCalls = (app: App) => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(`${OPEN}:select:`));

async function play(app: App, state: string) {
  const interaction = interactions.find(({ id }) => id === `${OPEN}-${state}`);
  if (!interaction) throw new Error(`Missing interaction: ${state}`);
  const target = (id: string) => id === `${OPEN}-command-input`
    ? search(state === "translated" ? "Aller au symbole…" : undefined)
    : `id:${id}`;
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(target(step.press));
    else if ("hover" in step && step.hover) await app.hover(target(step.hover));
    else if ("focus" in step && step.focus) await app.type(target(step.focus), "");
    else if ("type" in step && step.type) await app.type(target(step.type), step.text);
    else if ("waitFor" in step && step.waitFor) await app.waitFor(target(step.waitFor));
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase().replace("arrow", "").replace("control+", "ctrl+").replace("meta+", "cmd+"));
  }
}

async function expectClosed(app: App, selection?: DocumentSymbol, refocus = true) {
  await app.waitUntil(() => !app.shows(`id:${OPEN}`) && probeCount(app, `${OPEN}:open:false`) === 1);
  if (refocus) await app.waitUntil(() => probeCount(app, `${OPEN}:editorFocused`) === 1);
  expect(probeCount(app, `${OPEN}:open:true`)).toBe(0);
  expect(probeCount(app, `${OPEN}:editorFocused`)).toBe(refocus ? 1 : 0);
  expect(selectCalls(app)).toEqual(selection ? [`${OPEN}:select:${JSON.stringify(selection)}`] : []);
}

// The id sits on the text itself, so there is no descendant text to look for.
const showsText = (app: App, id: string, text: string) => app.shows(`id:${id}`) && app.accessibility(`id:${id}`)?.name === text;

const flatten = (root: AccessibilityNode | null): AccessibilityNode[] => root ? [root, ...root.children.flatMap(flatten)] : [];

describe("DocumentSymbolsPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every open panel has React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id, props } of documentSymbolsPanelStates) {
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === `${id}-frame`)).toBe(true);
        expect(app.shows(`id:${id}-frame`)).toBe(true);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!props.open) {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        if (!expected) throw new Error(`React layout is missing open state ${id}`);
        // The headless host's letters are wider, so the empty message takes one more line than in React.
        const message = `${id}-command-empty`;
        const reactMessage = react.nodes.find((node: { testID: string | null }) => node.testID === message);
        const extra = reactMessage ? (app.layout(`id:${message}`)?.height ?? 0) - reactMessage.bounds.height : 0;
        expect([0, 18]).toContain(extra);
        expectReactBox({ id, height: (app.layout(`id:${id}`)?.height ?? 0) - extra, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
        const texts = react.nodes.filter((node: { testID: string | null; text: string | null }) => node.testID?.startsWith(`${id}-command-`) && node.text);
        expect(texts.length).toBeGreaterThan(0);
        for (const node of texts) {
          expect(showsText(app, node.testID ?? "", node.text ?? "")).toBe(true);
        }
      }
    });
  }

  test("outlines TypeScript, Python, Go, Rust and Markdown in source order with names, lines and depth", async () => {
    const app = await openUnit(UNIT);
    for (const { id, props, direction } of documentSymbolsPanelStates) {
      if (!props.open || !props.document) continue;
      const { symbols } = documentSymbolsPanelDocuments[props.document];
      if (symbols.length === 0) continue;
      const icons = symbols.map(({ from }) => {
        const layout = app.layout(`${row(id, from)}-icon`);
        if (!layout) throw new Error(`Missing symbol icon at ${id}:${from}`);
        return layout;
      });
      const x = icons[0].x;
      let previousY = -1;
      for (const [index, symbol] of symbols.entries()) {
        const symbolRow = row(id, symbol.from);
        expect(app.shows(`${symbolRow} >> text:${symbol.name}`)).toBe(true);
        expect(app.shows(`${symbolRow} >> text:${symbol.line}`)).toBe(true);
        const indent = symbol.depth * 12;
        expect(direction === "rtl" ? x - icons[index].x : icons[index].x - x).toBe(indent);
        expect(icons[index].y).toBeGreaterThan(previousY);
        previousY = icons[index].y;
      }
    }
    expect(app.shows("id:document-symbols-panel-code >> text:notAFunction")).toBe(false);
  });

  test("a missing editor and a file without a parser show the same empty message", async () => {
    const app = await openUnit(UNIT);
    for (const state of ["empty", "no-parser"]) {
      expect(showsText(app, `${UNIT}-${state}-command-empty`, t("filesView.symbols.noneInFile"))).toBe(true);
      expect(flatten(app.accessibility(`id:${UNIT}-${state}-command-root`)).filter(({ role }) => role === "option")).toEqual([]);
    }
  });

  test("filters by name, ignoring case and surrounding spaces", async () => {
    const app = await openUnit(UNIT);
    await play(app, "filtered");
    expect(app.value(search())).toBe(" PaRT ");
    expect(app.shows(row(OPEN, markdown[1].from))).toBe(true);
    for (const symbol of [markdown[0], markdown[2], markdown[3]]) expect(app.count(row(OPEN, symbol.from))).toBe(0);
  });

  test("typing a line number yields no matches; Enter has no selection to activate", async () => {
    const app = await openUnit(UNIT);
    await play(app, "no-matches");
    expect(showsText(app, `${OPEN}-command-empty`, t("filesView.symbols.noMatches"))).toBe(true);
    for (const symbol of markdown) expect(app.count(row(OPEN, symbol.from))).toBe(0);
    expect(app.shows(`id:${OPEN}`)).toBe(true);
    expect(selectCalls(app)).toEqual([]);
  });

  test("pressing an option passes the full symbol, closes with false and focuses the editor", async () => {
    const app = await openUnit(UNIT);
    await play(app, "row-press");
    await expectClosed(app, markdown[1]);
  });

  test("Down moves the active option and Enter chooses it", async () => {
    const app = await openUnit(UNIT);
    const first = row(OPEN, markdown[0].from);
    const second = row(OPEN, markdown[1].from);
    expectReactBox({ id: first, fill: app.viewStyle(first)?.backgroundColor ?? null }, { id: first, fill: selectedFill });
    await play(app, "arrow-down");
    expectReactBox({ id: second, fill: app.viewStyle(second)?.backgroundColor ?? null }, { id: second, fill: selectedFill });
    expect(app.viewStyle(first)?.backgroundColor ?? null).toBe(null);
    await app.keyboard.press("enter");
    await expectClosed(app, markdown[1]);
  });

  for (const [state, selected] of [
    ["arrow-up-loops", markdown[3]],
    ["control-navigation", markdown[3]],
    ["edges", markdown[0]],
    ["modified-arrows", markdown[1]],
  ] as const) {
    test(`${state} chooses the expected symbol`, async () => {
      const app = await openUnit(UNIT);
      await play(app, state);
      await expectClosed(app, selected);
    });
  }

  test("hover highlights an option without choosing it", async () => {
    const app = await openUnit(UNIT);
    const first = row(OPEN, markdown[0].from);
    const second = row(OPEN, markdown[1].from);
    expectReactBox({ id: first, fill: app.viewStyle(first)?.backgroundColor ?? null }, { id: first, fill: selectedFill });
    await play(app, "row-hover");
    expectReactBox({ id: second, fill: app.viewStyle(second)?.backgroundColor ?? null }, { id: second, fill: selectedFill });
    expect(app.viewStyle(first)?.backgroundColor ?? null).toBe(null);
    expect(selectCalls(app)).toEqual([]);
  });

  test("Tab leaves the search field without choosing or closing", async () => {
    const app = await openUnit(UNIT);
    await play(app, "tab");
    await app.keyboard.press("escape");
    expect(app.shows(`id:${OPEN}`)).toBe(true);
    expect(selectCalls(app)).toEqual([]);
  });

  test("Escape closes even with a query and restores editor focus", async () => {
    const app = await openUnit(UNIT);
    await play(app, "escape");
    await expectClosed(app);
  });

  test("outside dismissal closes without choosing or restoring editor focus", async () => {
    const app = await openUnit(UNIT);
    await play(app, "outside");
    await expectClosed(app, undefined, false);
  });

  test("the toggle bypasses outside dismissal; reopening clears the query and focuses the search", async () => {
    const app = await openUnit(UNIT);
    await play(app, "reopened");
    expect(probeCount(app, `${OPEN}:open:false`)).toBe(0);
    expect(app.value(search())).toBe("");
    expect(app.shows(row(OPEN, markdown[0].from))).toBe(true);
    await app.keyboard.press("enter");
    await expectClosed(app, markdown[0]);
  });

  test("the input and every symbol are named and enabled", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility(search())).toMatchObject({ name: t("filesView.symbols.placeholder"), disabled: false });
    expect(app.enabled(search())).toBe(true);
    const tree = flatten(app.accessibility(`id:${OPEN}-command-root`));
    expect(tree.some(({ role }) => role === "listbox")).toBe(true);
    expect(tree.filter(({ role }) => role === "option").map(({ name, disabled }) => ({ name, disabled })))
      .toEqual(markdown.map(({ name, line }) => ({ name: `${name} ${line}`, disabled: false })));
  });

  test("translates the search's accessible name and both empty messages through the active locale", async () => {
    const app = await openUnit(UNIT);
    await play(app, "translated");
    expect(app.accessibility(search("Aller au symbole…"))?.name).toBe("Aller au symbole…");
    expect(showsText(app, `${OPEN}-command-empty`, "Aucun symbole correspondant")).toBe(true);
    expect(showsText(app, `${UNIT}-empty-command-empty`, "Aucune fonction, classe ni titre trouvé dans ce fichier")).toBe(true);
  });
});
