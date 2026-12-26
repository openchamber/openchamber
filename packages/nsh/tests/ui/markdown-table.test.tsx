import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { markdownTableStates } from "../../src/ui/markdown-table.states";
import interactions from "../../units/markdown-table/interactions.json";
import reactDark from "../../units/markdown-table/react.dark.layout.json";
import reactLight from "../../units/markdown-table/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const BASE = "markdown-table-base";
const EXPORTS = "markdown-table-export-actions";
const CHAT = "markdown-table-chat";
const CSV = 'Item,Status\n"a|b, ""c""",https://example.com/a%20(b)|c';
const TSV = 'Item\tStatus\na|b, "c"\thttps://example.com/a%20(b)|c';
const MARKDOWN = '| Item | Status |\n| --- | --- |\n| a\\|b, "c" | [\\[Docs\\]](<https://example.com/a%20(b)%7Cc>) |';
const KEYS = new Map([["ArrowDown", "down"], ["Escape", "escape"], ["Tab", "tab"], ["Space", "space"]]);
const selector = (id: string) => `id:${id}`;

async function play(app: App, id: string) {
  const interaction = interactions.find((item) => item.id === `markdown-table-${id}`);
  if (!interaction) throw new Error(`Unknown table interaction: ${id}`);
  expect(app.shows(selector(interaction.from))).toBe(true);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    if ("key" in step && step.key) await app.keyboard.press(KEYS.get(step.key) ?? step.key);
    if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
  }
}

function expectButton(app: App, id: string, name: string) {
  expect(app.accessibility(selector(id))).toMatchObject({ role: "button", name, disabled: false });
}

describe("MarkdownTable", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, fill, and text in ${scheme}`, async () => {
      const app = await openUnit("markdown-table", { colorScheme: scheme });
      for (const { id } of markdownTableStates) {
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === `${id}-scroller`)).toBe(true);
      }
      const texts = app.texts();
      for (const node of react.nodes) {
        if (node.testID?.startsWith("markdown-table-") && node.bounds.height > 0) {
          const layout = app.layout(selector(node.testID));
          expect({ id: node.testID, measured: layout !== null }).toEqual({ id: node.testID, measured: true });
          expectReactBox({ id: node?.testID, height: layout?.height }, { id: node?.testID, height: node.bounds.height });
          expectReactBox({ id: node.testID, fill: app.viewStyle(selector(node.testID))?.backgroundColor ?? null }, {
            id: node.testID, fill: node.background,
          });
        }
        if (node.text) expect(texts).toContain(node.text);
      }
    });
  }

  test("preserves table, row and cell semantics and mirrors RTL columns", async () => {
    const app = await openUnit("markdown-table");
    expect(app.accessibility(selector(`${BASE}-table`))?.role).toBe("table");
    expect(app.accessibility(selector(`${BASE}-row-0`))?.role).toBe("row");
    expect(app.accessibility(selector(`${BASE}-cell-0-0`))).toMatchObject({ role: "columnheader", name: "Item" });
    expect(app.accessibility(selector(`${BASE}-cell-1-0`))).toMatchObject({ role: "cell", name: "Draft" });
    expect(app.layout("id:markdown-table-rtl-cell-0-0")?.x).toBeGreaterThan(app.layout("id:markdown-table-rtl-cell-0-1")?.x ?? Infinity);
    for (const purpose of ["copy", "image"]) {
      expect(app.count(`id:markdown-table-${purpose}-purpose-controls`)).toBe(0);
      expect(app.count(`id:markdown-table-${purpose}-purpose-cell-0-0-resize`)).toBe(0);
    }
    expect(app.count("id:markdown-table-empty-row-0")).toBe(0);
    expect(app.count("id:markdown-table-header-only-row-1")).toBe(0);
  });

  test("keeps the short column and gives available width to the long one", async () => {
    const app = await openUnit("markdown-table");
    expect(app.layout(`id:${CHAT}-cell-1-0`)?.width).toBe(80);
    expect(app.layout(`id:${CHAT}-cell-1-1`)?.width).toBe(158);
    expect(app.layout("id:markdown-table-narrow-cell-1-1")?.width).toBe(280);
    expect(app.layout(`id:${CHAT}-cell-1-1`)?.height).toBeGreaterThan(app.layout(`id:${BASE}-cell-1-1`)?.height ?? Infinity);
  });

  test("leaves a pending table at its streaming width until it settles", async () => {
    const app = await openUnit("markdown-table", {}, { settlePending: "true" });
    expect(app.layout("id:markdown-table-pending-cell-1-0")?.width).toBe(120);
    await app.press("id:markdown-table-pending-wrap");
    expect(app.layout("id:markdown-table-pending-cell-1-0")?.width).toBe(80);
    expect(app.layout("id:markdown-table-pending-cell-1-1")?.width).toBe(104);
    expect(app.accessibility("id:markdown-table-pending-cell-1-1")?.name).toBe("Ready");
  });

  for (const action of ["wrap-off", "wrap-keyboard"]) {
    test(`${action} updates wrap once, without replacing the table content`, async () => {
      const app = await openUnit("markdown-table");
      const before = app.viewStyle(`id:${BASE}-wrap`)?.backgroundColor;
      expectButton(app, `${BASE}-wrap`, "Disable cell wrap");
      expect(app.accessibility(`id:${BASE}-wrap`)?.pressed).toBe("true");
      await play(app, action);
      expectButton(app, `${BASE}-wrap`, "Enable cell wrap");
      expect(app.accessibility(`id:${BASE}-wrap`)?.pressed).toBe("false");
      expect(app.viewStyle(`id:${BASE}-wrap`)?.backgroundColor).not.toBe(before);
      expect(app.accessibility(`id:${BASE}-cell-1-0`)?.name).toBe("Draft");
      expect(probeCount(app, `${BASE}-wrap:false`)).toBe(1);
    });
  }

  test("only the top-level chat table expands and its toolbar stays put", async () => {
    const app = await openUnit("markdown-table");
    expect(app.count(`id:${CHAT}-nested-expand`)).toBe(0);
    expectButton(app, `${CHAT}-expand`, "Expand table to chat width");
    const controls = app.layout(`id:${CHAT}-controls`);
    const collapsed = app.layout(`id:${CHAT}-scroller`)?.width;
    await play(app, "chat-expanded");
    expectButton(app, `${CHAT}-expand`, "Fit table to message width");
    expect(app.accessibility(`id:${CHAT}-expand`)?.pressed).toBe("true");
    expect(app.layout(`id:${CHAT}-scroller`)?.width).toBe(448);
    expect(app.layout(`id:${CHAT}-controls`)).toEqual(controls);
    const fresh = await openUnit("markdown-table");
    await play(fresh, "chat-fit");
    expect(fresh.layout(`id:${CHAT}-scroller`)?.width).toBe(collapsed);
    expect(fresh.accessibility(`id:${CHAT}-expand`)?.pressed).toBe("false");
  });

  test("applies the saved width to both rows and persists a drag and reset", async () => {
    const app = await openUnit("markdown-table");
    const cell = "id:markdown-table-resizable-cell-0-0";
    const handle = `${cell}-resize`;
    expect(app.accessibility(handle)).toMatchObject({ role: "adjustable", name: "Resize column 1", value: "124" });
    expect(app.accessibility("id:markdown-table-resizable-cell-0-1-resize")?.name).toBe("Resize column 2");
    await app.drag(`${handle}-grip`, { x: 20 });
    expect(app.layout(cell)?.width).toBe(144);
    expect(app.layout("id:markdown-table-resizable-cell-1-0")?.width).toBe(144);
    expect(probeCount(app, 'markdown-table-resizable#ItemStatus:{"0":144}')).toBe(1);
    await app.press(handle);
    await app.press(handle);
    expect(app.layout(cell)?.width).toBe(80);
    expect(probeCount(app, "markdown-table-resizable#ItemStatus:{}")).toBe(1);
  });

  for (const [action, label, owner] of [
    ["wrap", "Disable cell wrap", BASE],
    ["copy", "Copy table", BASE],
    ["download", "Download table", BASE],
    ["chat", "Expand table to chat width", CHAT],
  ]) {
    test(`hover describes the ${action} control`, async () => {
      const app = await openUnit("markdown-table", { clock: {} });
      await play(app, `${action}-tooltip`);
      expect(app.count(`id:${owner}-${action === "chat" ? "expand" : action}-tooltip`)).toBe(1);
      expect(app.texts()).toContain(label);
    });
  }

  test("keyboard focus opens the wrap tooltip", async () => {
    const app = await openUnit("markdown-table", { platform: "linux", clock: {} });
    await play(app, "wrap-keyboard-tooltip");
    expect(app.texts()).toContain("Disable cell wrap");
  });

  for (const [action, title, formats] of [
    ["copy", "Copy table", [["csv", "CSV"], ["tsv", "TSV"], ["md", "Markdown"]]],
    ["download", "Download table", [["csv", "CSV"], ["md", "Markdown"]]],
  ] as const) {
    test(`${action} menu exposes the available formats and no disabled items`, async () => {
      const app = await openUnit("markdown-table");
      expectButton(app, `${EXPORTS}-${action}`, title);
      await play(app, `${action}-open`);
      for (const [format, name] of formats) {
        expect(app.accessibility(`id:${EXPORTS}-${action}-${format}`)).toMatchObject({ role: "menuitem", name, disabled: false });
      }
      if (action === "download") expect(app.count(`id:${EXPORTS}-${action}-tsv`)).toBe(0);
    });
  }

  test("Tab reaches the copy trigger, Down opens it, and Escape returns focus to it", async () => {
    const app = await openUnit("markdown-table", { clock: {} });
    await play(app, "copy-keyboard-dismiss");
    await app.waitUntil(() => !app.shows(`id:${BASE}-copy-csv`));
    await app.keyboard.press("enter");
    await app.waitFor(`id:${BASE}-copy-csv`);
  });

  for (const [name, text] of [["csv", CSV], ["tsv", TSV], ["markdown", MARKDOWN]]) {
    test(`copies ${name} once and clears the success feedback after two seconds`, async () => {
      const app = await openUnit("markdown-table", { clock: {} });
      await play(app, `copy-${name}`);
      expect(probeCount(app, `${EXPORTS}-copy:${JSON.stringify(text)}`)).toBe(1);
      expectButton(app, `${EXPORTS}-copy`, "Copied");
      await app.clock?.runFor(2000);
      expectButton(app, `${EXPORTS}-copy`, "Copy table");
    });
  }

  test("a failed clipboard write gives no success feedback", async () => {
    const app = await openUnit("markdown-table");
    await play(app, "copy-refused");
    expect(probeCount(app, `markdown-table-copy-failure-copy:${JSON.stringify("Item,Status\nRetry,Clipboard denied")}`)).toBe(1);
    expectButton(app, "markdown-table-copy-failure-copy", "Copy table");
  });

  for (const [name, ext, mimeType, text] of [
    ["csv", "csv", "text/csv;charset=utf-8", CSV],
    ["markdown", "md", "text/markdown;charset=utf-8", MARKDOWN],
  ]) {
    test(`downloads ${name} once with the filename, media type and data`, async () => {
      const app = await openUnit("markdown-table");
      await play(app, `download-${name}`);
      expect(probeCount(app, `${EXPORTS}-download:${JSON.stringify({ name: `table.${ext}`, mimeType, text })}`)).toBe(1);
    });
  }
});
