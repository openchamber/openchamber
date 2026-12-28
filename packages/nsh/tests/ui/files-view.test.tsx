import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { ARCHIVE, FILE, FILES_UNIT, READ_ERROR } from "../../src/ui/files-view.states";
import reactDark from "../../units/files-view/react.dark.layout.json";
import reactLight from "../../units/files-view/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:${FILES_UNIT}-${part}`;
const open = (state?: string) => openUnit(state ? `${FILES_UNIT}-${state}` : FILES_UNIT);

describe("FilesView", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the desktop empty pane has React's height and background, ${scheme}`, async () => {
      const app = await openUnit(FILES_UNIT, { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === FILES_UNIT);
      expect(expected).toBeDefined();
      expectReactBox({ id: expected?.testID, height: app.layout(`id:${FILES_UNIT}`)?.height, fill: app.viewStyle(`id:${FILES_UNIT}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected?.bounds.height, fill: expected?.background });
      const texts = react.nodes.filter((node: { text: string | null }) => node.text);
      expect(texts.length).toBeGreaterThan(0);
      for (const node of texts) expect(app.texts()).toContain(node.text);
    });
  }

  test("desktop only shows the viewer, adding an editor and the toolbar for a selected file", async () => {
    const empty = await open();
    expect(empty.count(id("tree"))).toBe(0);
    expect(empty.count(id("toolbar"))).toBe(0);
    const selected = await open("selected");
    expect(selected.count(id("tree"))).toBe(0);
    expect(selected.count(id("toolbar"))).toBe(1);
    expect(selected.count(id("source"))).toBe(1);
  });

  test("a press on a line number opens a comment for that line and a second press closes it", async () => {
    const app = await open("selected");
    await app.press(`${id("source")} >> text:1`);
    await app.waitFor("id:files-new-comment-input");
    expect(app.texts()).toContain("Line 1");
    await app.press(`${id("source")} >> text:1`);
    await app.waitUntil(() => app.count("id:files-new-comment-input") === 0);
  });

  test("a press outside closes an empty line comment and keeps one with text", async () => {
    const app = await open("selected");
    await app.press(`${id("source")} >> text:1`);
    await app.waitFor("id:files-new-comment-input");
    await app.wait(150);
    await app.press("text:Second line to edit.");
    await app.waitUntil(() => app.count("id:files-new-comment-input") === 0);
    await app.press(`${id("source")} >> text:1`);
    await app.waitFor("id:files-new-comment-input");
    await app.type("id:files-new-comment-input-text-field", "why");
    await app.wait(150);
    await app.press("text:Second line to edit.");
    await app.wait(150);
    expect(app.count("id:files-new-comment-input")).toBe(1);
  });

  test("a comment keeps every line typed while its block grows", async () => {
    const app = await open("selected");
    await app.press(`${id("source")} >> text:1`);
    await app.waitFor("id:files-new-comment-input");
    await app.wait(150);
    const typed = ["one", "two", "three", "four"];
    for (const [index, line] of typed.entries()) {
      if (index) await app.keyboard.press("shift+enter");
      await app.type("id:files-new-comment-input-text-field", line);
      await app.wait(50);
    }
    expect(app.value("id:files-new-comment-input-text-field")).toBe(typed.join("\n"));
  });

  test("a pending or failed read does not leave a stale editor visible", async () => {
    const pending = await open("loading");
    expect(pending.count(id("source"))).toBe(0);
    const failed = await open("error");
    expect(failed.count(id("source"))).toBe(0);
    expect(failed.texts()).toContain(READ_ERROR);
  });

  test("hiding and showing the panel reads an open archive once, a changed file is read again", async () => {
    const app = await openUnit(FILES_UNIT, {}, { archive: "true" });
    const reads = () => probeCount(app, `read:${ARCHIVE.path}`);
    await app.waitUntil(() => reads() > 0);
    await app.press("id:files-toggle");
    await app.press("id:files-toggle");
    await app.wait(100);
    expect(reads()).toBe(1);
    await app.press("id:files-changed");
    await app.waitUntil(() => reads() > 1);
    expect(reads()).toBe(2);
  });

  test("in the phone tree, selecting a file opens its own viewer", async () => {
    const app = await open("mobile-tree");
    expect(app.count(id("tree"))).toBe(1);
    expect(app.count(id("source"))).toBe(0);
    await app.type(id("tree-search"), "README");
    expect(app.accessibility(id("tree-result-0"))?.role).toBe("button");
    // Typing leaves the focus outside the tree here: the field, its clear button, four tree actions, then the result.
    for (let index = 0; index < 7; index++) await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, `open:${FILE.path}`)).toBe(1);
    expect(app.count(id("source"))).toBe(1);
    expect(app.count(id("tree"))).toBe(0);
  });

  test("phone tree retry displays the returned listing", async () => {
    const app = await open("mobile-tree-error");
    expect(app.count(id("tree-error"))).toBe(1);
    expect(app.accessibility(id("tree-retry"))?.role).toBe("button");
    await app.press(id("tree-retry"));
    expect(probeCount(app, "refresh")).toBe(1);
    expect(app.count(id("tree-error"))).toBe(0);
    expect(app.texts()).toContain(FILE.name);
  });
});
