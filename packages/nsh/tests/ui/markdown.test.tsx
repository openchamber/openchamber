import { describe, expect, test } from "nsh/test";

import { markdownStates } from "../../src/ui/markdown.states";
import reactDark from "../../units/markdown/react.dark.layout.json";
import reactLight from "../../units/markdown/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
  states?: { hover?: { color: string } };
};

const REPORT = "https://example.com/report";
const NOTES = "#notes";
const LINK = "id:markdown-links-0-link-0";
const SUMMARY = "id:markdown-disclosure-0-summary";
const DISCLOSURE_BODY = "id:markdown-disclosure-0-0";
const LINE = 23;
const WHITE_SPACE = /\s+/g;
const normalize = (text: string) => text.replace(WHITE_SPACE, " ").trim();

describe("MarkdownContent", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has the React height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown", { colorScheme: scheme });
      for (const { id } of markdownStates) {
        const expected = react.nodes.find((node: ReferenceNode) => node.testID === id);
        const height = app.layout(`id:${id}`)?.height;
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        if (id === "markdown-long") {
          expect({ wraps: (height ?? 0) > LINE, room: (height ?? 0) % LINE }).toEqual({ wraps: true, room: expected.bounds.height % LINE });
          continue;
        }
        expectReactBox({ id, height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });

    test(`a hovered link has the React text color, ${scheme}`, async () => {
      const app = await openUnit("markdown", { colorScheme: scheme });
      const expected = react.nodes.find((node: ReferenceNode) => node.testID === "markdown-links-0-link-0");
      const color = expected?.states?.hover?.color;
      if (!color) throw new Error("Missing React link hover color");
      await app.hover(LINK);
      expect(app.spanStyle(`${LINK} >> text:Read the report`).color).toBe(color);
      expect(probeCount(app, REPORT)).toBe(0);
    });
  }

  test("shows the reference texts", async () => {
    const app = await openUnit("markdown");
    const texts = app.texts().map(normalize);
    const expected = reactLight.nodes.filter((node: ReferenceNode) => normalize(node.text ?? ""));
    expect(expected.length).toBeGreaterThan(0);
    for (const node of expected) {
      const source = node.text ?? "";
      if (node.testID.endsWith("-code")) {
        const code = source.replace(WHITE_SPACE, "");
        expect(texts.some((visible) => visible.replace(WHITE_SPACE, "").includes(code))).toBe(true);
      } else {
        const text = node.testID === "markdown-footnotes-1" ? "Published report." : normalize(source);
        expect(texts.some((visible) => visible.includes(text)) || texts.join(" ").includes(text)).toBe(true);
      }
    }
  });

  test("GFM preserves single tildes in paths and strikes only double-tilde text", async () => {
    const app = await openUnit("markdown");
    expect(app.accessibility("id:markdown-table-0-0-0")?.role).toBe("columnheader");
    expect(app.accessibility("id:markdown-table-0-1-0")?.role).toBe("cell");
    expect(app.texts()).toContain("~/a/~ b");
    expect(app.texts()).toContain("Removed");
    expect(app.spanStyle("id:markdown-table-0-1-0 >> text:~/a/~ b").lineThrough).toBe(false);
    expect(app.spanStyle("id:markdown-table-0-1-1 >> text:Removed").lineThrough).toBe(true);
    expect(app.texts()).toContain("~literal~\n~/a");
  });

  test("a link has the visible name and reports its destination once per click", async () => {
    const app = await openUnit("markdown");
    expect(app.accessibility(LINK)).toMatchObject({ role: "link", name: "Read the report" });
    expect(app.accessibility("id:markdown-links-1-link-0")).toMatchObject({ role: "link", name: "Go to the notes" });
    await app.press(LINK);
    expect(probeCount(app, REPORT)).toBe(1);
    expect(probeCount(app, NOTES)).toBe(0);
  });

  test("Tab reaches both links, Space leaves them alone, and Enter activates each one", async () => {
    const app = await openUnit("markdown");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, REPORT)).toBe(0);
    await app.keyboard.press("return");
    expect(probeCount(app, REPORT)).toBe(1);
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, NOTES)).toBe(1);
    expect(probeCount(app, REPORT)).toBe(1);
  });

  test("task markers expose their checked values and are disabled", async () => {
    const app = await openUnit("markdown");
    const checked = "id:markdown-task-list-0-0-task";
    const unchecked = "id:markdown-task-list-0-1-task";
    expect(app.accessibility(checked)).toMatchObject({ role: "checkbox", checked: "true", disabled: true });
    expect(app.accessibility(unchecked)).toMatchObject({ role: "checkbox", checked: "false", disabled: true });
    await expect(app.press(checked)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(app.accessibility(checked)?.checked).toBe("true");
  });

  test("a disclosure starts at its source state and a press toggles its contents", async () => {
    const app = await openUnit("markdown");
    expect(app.accessibility(SUMMARY)).toMatchObject({ role: "button", name: "Review notes", expanded: false });
    expect(app.accessibility("id:markdown-disclosure-open-0-summary")?.expanded).toBe(true);
    expect(app.shows(DISCLOSURE_BODY)).toBe(false);
    await app.press(SUMMARY);
    await app.waitFor(DISCLOSURE_BODY);
    expect(app.accessibility(SUMMARY)?.expanded).toBe(true);
    expect(app.texts()).toContain("Additional context.");
  });

  test("Enter opens the keyboard-focused disclosure and Space closes it", async () => {
    const app = await openUnit("markdown");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitFor(DISCLOSURE_BODY);
    await app.keyboard.press("space");
    expect(app.shows(DISCLOSURE_BODY)).toBe(false);
    expect(app.accessibility(SUMMARY)?.expanded).toBe(false);
  });

  test("a footnote points to its source and keeps the published note visible", async () => {
    const app = await openUnit("markdown");
    const reference = "id:markdown-footnotes-0-1-link-0";
    expect(app.accessibility(reference)).toMatchObject({ role: "link", name: "1" });
    expect(app.texts().some((text) => text.includes("Published report."))).toBe(true);
    await app.press(reference);
    expect(probeCount(app, "#user-content-fn-report")).toBe(1);
  });

  test("a long code block scrolls vertically to reach the rest of the source", async () => {
    const app = await openUnit("markdown");
    const body = "id:markdown-code-scroll-0-body";
    const code = "id:markdown-code-scroll-0-code";
    const start = app.layout(code)?.y;
    expect(start).toBeDefined();
    expect(app.layout(body)?.height).toBe(400);
    await app.scroll(body, 200);
    await app.waitUntil(() => (app.layout(code)?.y ?? Infinity) < (start ?? 0));
  });
});
