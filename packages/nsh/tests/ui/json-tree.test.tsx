import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { LITERAL } from "../../harness/fixtures/json-tree";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit } from "../helpers/open-unit";
import reactDark from "../../units/json-tree/react.dark.layout.json";
import reactLight from "../../units/json-tree/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

function calls(app: App, prefix: string): string[] {
  const recorded = app.storage()[PROBE_KEY] ?? "";
  return recorded
    .split("\n")
    .filter((call) => call.startsWith(prefix))
    .map((call) => call.slice(prefix.length));
}

const textOf = (app: App, id: string) => app.accessibility(`id:${id}`)?.name ?? null;

describe("JsonTreeView parsing", () => {
  test("accepts JSONC comments and trailing commas while preserving strings", async () => {
    const app = await openUnit("json-tree-behavior");
    await app.press("label:Literal JSONC");
    expect(app.texts().join("\n")).toMatch(LITERAL);
    expect(app.texts()).not.toContain("Invalid JSON");
  });

  test("reparses unchanged content when switching to default strict JSON", async () => {
    const app = await openUnit("json-tree-behavior");
    await app.press("label:Fix the JSON");
    expect(app.shows("id:json-editable-expand")).toBe(true);
    await app.press("label:Strict JSON");
    expect(app.shows("id:json-editable-card")).toBe(true);
    expect(app.shows("id:json-editable-expand")).toBe(false);
  });

  test("reports malformed JSONC and recovers after correcting the content", async () => {
    const app = await openUnit("json-tree-behavior");
    expect(app.shows("id:json-editable-card")).toBe(true);
    expect(app.texts()).toContain("Invalid JSON");
    await app.press("label:Fix the JSON");
    expect(app.texts()).toContain('"enabled"');
    expect(app.texts()).toContain("true");
    expect(app.texts()).not.toContain("Invalid JSON");
  });

  test("empty content shows the card with the empty message", async () => {
    const app = await openUnit("json-tree");
    expect(textOf(app, "json-empty-title")).toBe("Invalid JSON");
    expect(textOf(app, "json-empty-message")).toBe("Empty JSON content");
  });
});

describe("JsonTreeViewer", () => {
  test("containers from the expanded depth on start collapsed with a preview", async () => {
    const app = await openUnit("json-tree");
    expect(textOf(app, "json-sample-value-18")).toBe('{ "target": ..., "minify": ... }');
    expect(textOf(app, "json-sample-value-20")).toBe("[1, 2, 3]");
    expect(textOf(app, "json-sample-value-21")).toBe("[5 items]");
    expect(textOf(app, "json-sample-value-19")).toBe("{}");
    expect(textOf(app, "json-sample-value-5")).toBe('"A desktop and web interface for OpenCode agents, sessions..."');
    expect(app.accessibility("id:json-sample-toggle-18")).toMatchObject({ role: "button", expanded: false });
    expect(app.accessibility("id:json-sample-toggle-16")?.expanded).toBe(true);
  });

  test("a toggle expands and collapses its container", async () => {
    const app = await openUnit("json-tree");
    await app.press("id:json-sample-toggle-18");
    expect(textOf(app, "json-sample-value-18")).toBe("{");
    expect(textOf(app, "json-sample-key-19")).toBe('"target"');
    expect(textOf(app, "json-sample-value-21")).toBe("}");
    await app.press("id:json-sample-toggle-18");
    expect(textOf(app, "json-sample-key-19")).toBe('"empty"');
  });

  test("Expand All opens every container and Collapse All closes them to the root", async () => {
    const app = await openUnit("json-tree");
    await app.press("id:json-sample-expand");
    expect(app.texts()).toContain('"minify"');
    expect(app.accessibility("id:json-sample-toggle-0")?.expanded).toBe(true);
    await app.press("id:json-sample-collapse");
    expect(app.count("id:json-sample-row-0")).toBe(1);
    expect(app.count("id:json-sample-row-1")).toBe(0);
    expect(textOf(app, "json-sample-value-0")).toContain('"name": ...');
  });

  test("a right click reports the row's path", async () => {
    const app = await openUnit("json-tree");
    await app.rightClick("id:json-sample-row-13");
    await app.rightClick("id:json-sample-row-17");
    expect(calls(app, "copy:json-sample:")).toEqual(["root.ports[0]", "root.scripts.dev"]);
  });

  test("a large tree renders only the rows near the viewport and scrolls to the rest", async () => {
    const app = await openUnit("json-tree-behavior");
    expect(app.count("id:json-big-row-5")).toBe(1);
    expect(app.count("id:json-big-row-1000")).toBe(0);
    let rendered = 0;
    for (let index = 0; index < 1203; index += 1) rendered += app.count(`id:json-big-row-${index}`);
    expect(rendered).toBeLessThan(200);
    for (let step = 0; step < 20 && app.count("id:json-big-row-1000") === 0; step += 1) {
      await app.scroll("id:json-big-body", 3000);
    }
    expect(app.count("id:json-big-row-1000")).toBe(1);
  });

  test("the tree stays left to right inside a right-to-left layout, its toolbar does not", async () => {
    const app = await openUnit("json-tree-behavior");
    const box = (id: string) => {
      const layout = app.layout(`id:${id}`);
      if (!layout) throw new Error(`no ${id}`);
      return layout;
    };
    expect(box("json-rtl-expand").x).toBeGreaterThan(box("json-rtl-collapse").x);
    expect(box("json-rtl-key-1").x).toBeLessThan(box("json-rtl-value-1").x);
    expect(box("json-rtl-toggle-6").x).toBeLessThan(box("json-rtl-key-6").x);
    expect(box("json-rtl-row-1").x).toBe(box("json-rtl-row-0").x);
    expect(box("json-rtl-key-1").x - box("json-rtl-row-1").x).toBeLessThan(60);
  });
});

for (const scheme of ["light", "dark"] as const) {
  test(`every part has the React height and fill (${scheme})`, async () => {
    const app = await openUnit("json-tree", { colorScheme: scheme });
    for (const node of reference[scheme].nodes) {
      const layout = app.layout(`id:${node.testID}`);
      expectReactBox({ id: node.testID, height: layout?.height }, { id: node.testID, height: node.bounds.height });
      if (node.text !== null) continue;
      const style = app.viewStyle(`id:${node.testID}`);
      expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
    }
  });

  test(`hover takes the React fills (${scheme})`, async () => {
    const app = await openUnit("json-tree", { colorScheme: scheme });
    for (const id of ["json-sample-expand", "json-sample-toggle-6"]) {
      await app.hover(`id:${id}`);
      const node = reference[scheme].nodes.find((entry) => entry.testID === id);
      expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node?.states.hover.background ?? null });
    }
  });
}
