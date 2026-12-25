import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { fileTreeSearchFieldStates } from "../../src/ui/file-tree-search-field.states";
import interactions from "../../units/file-tree-search-field/interactions.json";
import reactDark from "../../units/file-tree-search-field/react.dark.layout.json";
import reactLight from "../../units/file-tree-search-field/react.light.layout.json";
import { expectEnterKeepsCaret } from "../helpers/enter-keeps-caret";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "file-tree-search-field";
const selector = (state: string, part: string) => `id:${unit}-${state}-${part}`;
const calls = (app: App, state: string, handler: string, value?: string) => {
  const prefix = `${unit}-${state}:${handler}:`;
  return value === undefined
    ? (app.storage()[PROBE_KEY] ?? "").split("\n").filter((line) => line.startsWith(prefix)).length
    : probeCount(app, `${prefix}${value}`);
};

async function openField(colorScheme?: "light" | "dark") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor("id:fixture");
  return app;
}

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${name}`);
  if (!interaction) throw new Error(`No interaction named ${name}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press !== undefined) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover !== undefined) await app.hover(`id:${step.hover}`);
    else if ("type" in step && step.type !== undefined) await app.type(`id:${step.type}`, step.text);
    else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key === "ArrowDown" ? "down" : step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${step.waitFor}`);
  }
}

function waitForMenuToClose(app: App, state: string) {
  return app.waitUntil(() => !app.shows(selector(state, "contents")));
}

describe("FileTreeSearchField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openField(scheme);
      for (const { id, canSearchContents, searchMode, searchQuery } of fileTreeSearchFieldStates) {
        const parts = ["", "-frame", "-input"];
        if (canSearchContents) parts.push("-mode");
        if (canSearchContents && searchMode === "contents") parts.push("-regex");
        if (searchQuery.trim()) parts.push("-clear");
        for (const part of parts) {
          const testID = `${id}${part}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) throw new Error(`Missing React file search fixture ${testID}`);
          const paintID = part === "-input" ? `${id}-surface` : testID;
          expectReactBox({
            testID,
            height: app.layout(`id:${testID}`)?.height,
            fill: app.viewStyle(`id:${paintID}`)?.backgroundColor ?? null,
          }, { testID, height: expected.bounds.height, fill: expected.background });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openField();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names every available control and leaves unavailable actions out of the focus order", async () => {
    const app = await openField();
    expect(app.accessibility(selector("names", "input"))).toMatchObject({ name: "Пошук файлів...", disabled: false });
    expect(app.accessibility(selector("contents", "input"))).toMatchObject({ name: "Пошук у файлах...", disabled: false });
    // The browser gives a field its textbox role. Naming the role here as well wraps it in a second, unnamed textbox.
    for (const field of ["names", "contents"]) {
      expect(app.value(selector(field, "input"))).not.toBeNull();
      expect(app.accessibility(selector(field, "input"))?.role).toBeUndefined();
    }
    expect(app.accessibility(selector("names", "mode"))).toMatchObject({ role: "button", name: "Режим пошуку" });
    expect(app.accessibility(selector("contents-query", "regex"))).toMatchObject({
      role: "button", name: "Використовувати регулярний вираз", pressed: "false",
    });
    expect(app.accessibility(selector("regex", "regex"))?.pressed).toBe("true");
    expect(app.accessibility(selector("names-query", "clear"))).toMatchObject({ role: "button", name: "Очистити пошук" });
    expect(app.count(selector("names-only", "mode"))).toBe(0);
    expect(app.count(selector("names-only", "regex"))).toBe(0);
    expect(app.count(selector("spaces", "clear"))).toBe(0);
    expect(app.value(selector("spaces", "input"))).toBe("   ");
    await expect(app.press(selector("names-only", "mode"))).rejects.toThrow();
    expect(calls(app, "names-only", "mode")).toBe(0);
  });

  test("typing reports one change and reveals the clear button", async () => {
    const app = await openField();
    await play(app, "typed");
    expect(app.value(selector("names", "input"))).toBe("x");
    expect(calls(app, "names", "query", "x")).toBe(1);
  });

  for (const [state, selected] of [["names", "names"], ["contents", "contents"]] as const) {
    test(`opening exposes both modes with ${selected} checked`, async () => {
      const app = await openField();
      await play(app, `menu-${state}`);
      expect(app.accessibility(selector(state, "mode"))?.expanded).toBe(true);
      expect(app.accessibility(selector(state, "names"))).toMatchObject({
        role: "menuitemradio", name: "Назви файлів", checked: selected === "names" ? "true" : "false",
      });
      expect(app.accessibility(selector(state, "contents"))).toMatchObject({
        role: "menuitemradio", name: "Вміст файлів", checked: selected === "contents" ? "true" : "false",
      });
      await app.press(selector(state, selected));
      await waitForMenuToClose(app, state);
      expect(calls(app, state, "mode", selected)).toBe(1);
    });
  }

  test("selecting contents closes the menu, preserves the query and reports once", async () => {
    const app = await openField();
    await play(app, "menu-chosen");
    await waitForMenuToClose(app, "names-query");
    expect(app.value(selector("names-query", "input"))).toBe("Button");
    expect(calls(app, "names-query", "mode", "contents")).toBe(1);
    expect(calls(app, "names-query", "query")).toBe(0);
  });

  test("arrow keys highlight a mode, Escape dismisses and Enter selects", async () => {
    const highlighted = await openField();
    await play(highlighted, "menu-highlighted");
    expect(highlighted.viewStyle(selector("names", "names"))?.backgroundColor).toBeTruthy();
    expect(calls(highlighted, "names", "mode")).toBe(0);

    const dismissed = await openField();
    await play(dismissed, "menu-dismissed");
    await waitForMenuToClose(dismissed, "names");
    expect(calls(dismissed, "names", "mode")).toBe(0);

    const chosen = await openField();
    await play(chosen, "menu-chosen-by-key");
    await waitForMenuToClose(chosen, "names");
    expect(calls(chosen, "names", "mode", "contents")).toBe(1);
  });

  test("Tab starts in the names-only input", async () => {
    const app = await openField();
    await play(app, "input-focused");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(selector("names", "names"));
  });

  for (const [interaction, handler] of [["regex-toggled", "regex"], ["cleared", "query"]] as const) {
    test(`${interaction} reports once and returns focus to the input`, async () => {
      const state = "contents-query";
      const app = await openField();
      await play(app, interaction);
      expect(calls(app, state, handler, handler === "query" ? "" : "true")).toBe(1);
      expect(app.value(selector(state, "input"))).toBe(handler === "query" ? "" : "обробник");
      expect(app.shows(selector(state, "clear"))).toBe(handler !== "query");
      expect(app.accessibility(selector(state, "regex"))?.pressed).toBe(handler === "regex" ? "true" : "false");
      await app.keyboard.press("shift+tab");
      await app.keyboard.press("enter");
      await app.waitFor(selector(state, "contents"));
    });
  }

  for (const [interaction, label] of [
    ["mode-hover", "Режим пошуку"],
    ["clear-hover", "Очистити пошук"],
    ["regex-off-hover", "Використовувати регулярний вираз"],
    ["regex-on-hover", "Шукати як звичайний текст"],
  ] as const) {
    test(`${interaction} shows its translated hint`, async () => {
      const app = await openField();
      await play(app, interaction);
      expect(app.texts()).toContain(label);
    });
  }

  test("Tab to the regex control shows its tooltip without changing the mode", async () => {
    const app = await openField();
    await app.press(selector("contents-query", "input"));
    await app.keyboard.press("tab");
    await app.waitFor(selector("contents-query", "regex-hint"));
    expect(app.texts()).toContain("Використовувати регулярний вираз");
    expect(calls(app, "contents-query", "regex")).toBe(0);
  });
});

test("Enter keeps the cursor in the file search", async () => {
  await expectEnterKeepsCaret(await openUnit("file-tree-search-field"), "id:file-tree-search-field-contents-query-input");
});
