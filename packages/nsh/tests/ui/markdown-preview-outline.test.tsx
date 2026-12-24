import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { t } from "../../src/lib/i18n";
import {
  lateOutlineHeadings,
  markdownPreviewOutlineHeadings,
  markdownPreviewOutlineStates,
} from "../../src/ui/markdown-preview-outline.states";
import reactDark from "../../units/markdown-preview-outline/react.dark.layout.json";
import reactLight from "../../units/markdown-preview-outline/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "markdown-preview-outline";
const OPEN = `${UNIT}-open`;
const LATE = `${UNIT}-late`;
const SEARCH_NAME = t("filesView.preview.outline.placeholder");
const COMMAND = `id:${OPEN}-command-root`;
const SEARCH = `${COMMAND} >> label:${SEARCH_NAME} >> nth=0`;
const row = (state: string, index: number) => `id:${state}-command-${index}`;
const option = (text: string) => `${COMMAND} >> role:option[${text}]`;
const openFixture = () => openUnit(UNIT);

function box(app: App, selector: string) {
  const layout = app.layout(selector);
  if (!layout) throw new Error(`Missing outline layout for ${selector}`);
  return layout;
}

// React opens the outline with its first heading selected, so this is its fill for whichever row is selected.
const selectedFill = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${OPEN}-command-0`)?.background;

function expectHighlight(app: App, index: number) {
  const id = `${OPEN}-command-${index}`;
  expect(selectedFill).toBeTruthy();
  expectReactBox({ id, fill: app.viewStyle(row(OPEN, index))?.backgroundColor ?? null }, { id, fill: selectedFill });
  const otherIndex = (index + 1) % markdownPreviewOutlineHeadings.length;
  expect(app.viewStyle(row(OPEN, otherIndex))?.backgroundColor ?? null).toBe(null);
}

function expectSelection(app: App, index: number) {
  const heading = markdownPreviewOutlineHeadings[index];
  const calls = (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) =>
    call.startsWith(`${OPEN}:select:`) || call.startsWith(`${OPEN}:onOpenChange:`) || call === `${OPEN}:focusContainer`,
  );
  expect(calls).toEqual([
    `${OPEN}:select:${JSON.stringify([heading, index])}`,
    `${OPEN}:onOpenChange:false`,
    `${OPEN}:focusContainer`,
  ]);
  expectClosedAndRefocused(app);
}

function expectClosedAndRefocused(app: App, focusedBefore = 0) {
  expect(app.count(`id:${OPEN}`)).toBe(0);
  expect(probeCount(app, `${OPEN}:onOpenChange:false`)).toBe(1);
  expect(probeCount(app, `${OPEN}:focusContainer`)).toBe(1);
  expect(probeCount(app, `${OPEN}:previewFocused`)).toBe(focusedBefore + 1);
}

describe("MarkdownPreviewOutline", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`open states have React's height and fill, and the closed state has no panel (${scheme})`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id, props } of markdownPreviewOutlineStates) {
        expect(react.nodes.filter((node: { testID: string | null }) => node.testID === `${id}-frame`)).toHaveLength(1);
        expect(app.count(`id:${id}-frame`)).toBe(1);
        const panels = react.nodes.filter((node: { testID: string | null }) => node.testID === id);
        const count = props.open ? 1 : 0;
        expect(panels).toHaveLength(count);
        expect(app.count(`id:${id}`)).toBe(count);
        if (!props.open) continue;

        const [expected] = panels;
        expectReactBox({
          id,
          width: box(app, `id:${id}`).width,
          height: box(app, `id:${id}`).height,
          fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null,
        }, {
          id,
          width: expected.bounds.width,
          height: expected.bounds.height,
          fill: expected.background,
        });
      }
    });
  }

  test("shows React's headings and empty text", async () => {
    const app = await openFixture();
    const texts = app.texts();
    for (const { id, props } of markdownPreviewOutlineStates) {
      if (!props.open) continue;
      const expected = props.headings?.map((_, index) => `${id}-command-${index}-text`) ?? [`${id}-command-empty`];
      for (const testID of expected) {
        const reference = reactLight.nodes.find((node: { testID: string | null }) => node.testID === testID);
        expect(reference?.text?.length).toBeGreaterThan(0);
        expect(texts).toContain(reference?.text);
      }
    }
  });

  test("lists headings in document order with indentation relative to the shallowest level", async () => {
    const app = await openFixture();
    const rows = markdownPreviewOutlineHeadings.map((heading, index) => {
      const selector = row(OPEN, index);
      const label = `${selector}-text`;
      return {
        text: app.accessibility(option(heading.text))?.name,
        y: box(app, selector).y,
        indent: box(app, `${label} >> text:${heading.text}`).x - box(app, label).x,
      };
    });
    expect(rows.map(({ text }) => text)).toEqual(markdownPreviewOutlineHeadings.map(({ text }) => text));
    for (let index = 1; index < rows.length; index += 1) expect(rows[index].y).toBeGreaterThan(rows[index - 1].y);
    expect(rows.map(({ indent }) => indent)).toEqual([0, 12, 24, 0]);

    const rtl = markdownPreviewOutlineStates.find(({ direction }) => direction === "rtl");
    const nested = rtl?.props.headings?.[1];
    if (!rtl || !nested) throw new Error("Missing the nested RTL heading");
    const label = `${row(rtl.id, 1)}-text`;
    const nestedBox = box(app, label);
    const textBox = box(app, `${label} >> text:${nested.text}`);
    expect(nestedBox.x + nestedBox.width - (textBox.x + textBox.width)).toBe(12);
  });

  test("missing headings draw React's no-headings message", async () => {
    const app = await openFixture();
    const empty = `${UNIT}-empty`;
    expect(app.count(row(empty, 0))).toBe(0);
    expect(app.shows(`id:${empty}-command-empty`)).toBe(true);
    expect(app.texts()).toContain(t("filesView.preview.outline.noHeadings"));
  });

  test("a locale change translates the open search and empty message", async () => {
    const app = await openFixture();
    const switcher = `id:${UNIT}-rtl-locale`;
    await app.press(`${switcher}-en`);
    await app.waitFor(`${switcher}-he`);
    expect(app.value(`id:${UNIT}-rtl-command-root >> label:מעבר לכותרת… >> nth=0`)).toBe("");
    expect(app.texts()).toContain("אין כותרות במסמך זה");
  });

  test("late headings from the preview's window replace the empty message without reopening", async () => {
    const app = await openFixture();
    expect(app.shows(`id:${LATE}-command-empty`)).toBe(true);
    expect(app.count(row(LATE, 0))).toBe(0);
    await app.press(`id:${LATE}-arrive`);
    for (const [index, heading] of lateOutlineHeadings.entries()) {
      expect(app.shows(`${row(LATE, index)} >> text:${heading.text}`)).toBe(true);
    }
    expect(app.count(`id:${LATE}-command-empty`)).toBe(0);
    expect(probeCount(app, `${LATE}:onOpenChange:false`)).toBe(0);
  });

  test("filters by case-insensitive, trimmed heading text and keeps document indices", async () => {
    const app = await openFixture();
    await app.type(SEARCH, " SOURCE ");
    expect(app.value(SEARCH)).toBe(" SOURCE ");
    expect(app.shows(row(OPEN, 1))).toBe(true);
    for (const index of [0, 2, 3]) expect(app.count(row(OPEN, index))).toBe(0);
    await app.press(row(OPEN, 1));
    expectSelection(app, 1);
  });

  test("no matches shows its own message, and Escape closes with a query present", async () => {
    const app = await openFixture();
    await app.type(SEARCH, "zzzz");
    expect(app.shows(`id:${OPEN}-command-empty`)).toBe(true);
    expect(app.texts()).toContain(t("filesView.preview.outline.noMatches"));
    expect(app.count(`${COMMAND} >> role:option`)).toBe(0);
    await app.keyboard.press("return");
    expect(probeCount(app, `${OPEN}:onOpenChange:false`)).toBe(0);
    await app.keyboard.press("escape");
    expectClosedAndRefocused(app);
    await app.press(`id:${OPEN}-toggle`);
    expect(app.value(SEARCH)).toBe("");
  });

  test("a pointer choice scrolls to the heading and closes once", async () => {
    const app = await openFixture();
    await app.press(row(OPEN, 1));
    expectSelection(app, 1);
  });

  for (const [key, index] of [
    ["down", 1], ["up", 3], ["end", 3], ["ctrl+n", 1], ["ctrl+j", 1],
    ["ctrl+p", 3], ["ctrl+k", 3], ["alt+down", 1], ["alt+up", 3],
    ["cmd+down", 3], ["cmd+up", 0],
  ] as const) {
    test(`${key} moves the active option and Return selects it from the autofocused search`, async () => {
      const app = await openUnit(UNIT, {}, { state: OPEN });
      await app.keyboard.press(key);
      expectHighlight(app, index);
      await app.keyboard.press("return");
      expectSelection(app, index);
    });
  }

  test("Home returns to the first option and Down loops from the last", async () => {
    const app = await openUnit(UNIT, {}, { state: OPEN });
    await app.keyboard.press("end");
    await app.keyboard.press("down");
    expectHighlight(app, 0);
    await app.keyboard.press("end");
    await app.keyboard.press("home");
    await app.keyboard.press("return");
    expectSelection(app, 0);
  });

  test("hover highlights the row and leaves the search focused for Return", async () => {
    const app = await openUnit(UNIT, {}, { state: OPEN });
    await app.hover(row(OPEN, 3));
    expectHighlight(app, 3);
    await app.keyboard.press("return");
    expectSelection(app, 3);
  });

  test("Tab leaves the outline, and pressing the toggle uses only the host's toggle", async () => {
    const app = await openUnit(UNIT, { platform: "linux" }, { state: OPEN });
    await app.keyboard.press("tab");
    expect(probeCount(app, `${OPEN}:previewFocused`)).toBe(1);
    await app.keyboard.press("tab");
    expect(probeCount(app, `${OPEN}:toggleFocused`)).toBe(1);
    await app.keyboard.press("escape");
    expect(app.count(`id:${OPEN}`)).toBe(1);
    await app.press(`id:${OPEN}-toggle`);
    expect(app.count(`id:${OPEN}`)).toBe(0);
    expect(probeCount(app, `${OPEN}:onOpenChange:false`)).toBe(0);
    expect(probeCount(app, `${OPEN}:focusContainer`)).toBe(0);
    await app.press(`id:${OPEN}-toggle`);
    await app.keyboard.press("escape");
    expectClosedAndRefocused(app, 1);
  });

  test("outside pointer-down dismisses without refocusing the preview or swallowing the press", async () => {
    const app = await openFixture();
    await app.press(`id:${OPEN}-outside`);
    expect(app.count(`id:${OPEN}`)).toBe(0);
    expect(probeCount(app, `${OPEN}:onOpenChange:false`)).toBe(1);
    expect(probeCount(app, `${OPEN}:outsidePressed`)).toBe(1);
    expect(probeCount(app, `${OPEN}:focusContainer`)).toBe(0);
    await app.press(`id:${OPEN}-outside`);
    expect(probeCount(app, `${OPEN}:onOpenChange:false`)).toBe(1);
  });

  test("the search and every heading are named, enabled controls", async () => {
    const app = await openFixture();
    expect(app.value(SEARCH)).toBe("");
    expect(app.enabled(SEARCH)).toBe(true);
    expect(app.accessibility(`${COMMAND} >> role:listbox`)?.role).toBe("listbox");
    expect(app.count(`${COMMAND} >> role:option`)).toBe(markdownPreviewOutlineHeadings.length);
    for (const { text } of markdownPreviewOutlineHeadings) {
      expect(app.accessibility(option(text))).toMatchObject({ name: text, role: "option", disabled: false });
    }
  });
});
