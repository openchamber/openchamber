import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactTexts } from "../helpers/react-text";

import { fileMentionAutocompleteStates } from "../../src/ui/file-mention-autocomplete.states";
import reactDark from "../../units/file-mention-autocomplete/react.dark.layout.json";
import reactLight from "../../units/file-mention-autocomplete/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "file-mention-autocomplete";
const states = [...fileMentionAutocompleteStates];
const SETTLE_MS = 1000;

describe("FileMentionAutocomplete", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      await app.wait(SETTLE_MS);
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    await app.wait(SETTLE_MS);
    // React cuts the middle of a long path in the text itself, NSH while drawing it.
    expectReactTexts(app, reactLight.nodes.map((node: { testID: string | null; text: string | null }) => ({ ...node, text: node.text?.replace(/^…(?=\/chat\/message)/, "src/components") })));
  });

  test("without a query it lists six subagents, says more can be searched, then the open files", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const name of ["@build", "@docs", "@explore", "@general", "@plan", "@review"]) expect(texts).toContain(name);
    expect(app.count("id:file-mention-start >> text:@simplify")).toBe(0);
    expect(texts).toContain("Type to search more agents");
    expect(app.accessibility("id:file-mention-start-row-6-label")?.label).toBe("src/lib/path-utils.ts");
    expect(app.accessibility("id:file-mention-start-row-7-label")?.label).toBe("docs/screens/composer.png");
    expect(app.accessibility("id:file-mention-start-row-8-label")?.label).toBe("README.md");
    expect(texts).toContain("↑↓ navigate • Enter select • Esc close");
  });

  test("the first row is selected, the arrows move and wrap, and Enter picks the row", async () => {
    const app = await openUnit(UNIT);
    const fill = (index: number) => app.viewStyle(`id:file-mention-start-row-${index}`)?.backgroundColor ?? null;
    expect(fill(0)).not.toBeNull();
    expect(fill(1)).toBeNull();
    await app.keyboard.press("down");
    expect(fill(1)).not.toBeNull();
    expect(fill(0)).toBeNull();
    await app.keyboard.press("return");
    expect(probeCount(app, "file-mention-start:agent:docs")).toBe(1);
    await app.keyboard.press("up");
    await app.keyboard.press("up");
    expect(fill(8)).not.toBeNull();
    await app.keyboard.press("tab");
    expect(probeCount(app, "file-mention-start:file:README.md")).toBe(1);
  });

  test("Escape closes the list", async () => {
    const app = await openUnit(UNIT);
    await app.keyboard.press("escape");
    expect(probeCount(app, "file-mention-start:close")).toBe(1);
  });

  test("the mouse moves the selection, and a press picks its row once", async () => {
    const app = await openUnit(UNIT);
    await app.hover("id:file-mention-start-row-3");
    expect(app.viewStyle("id:file-mention-start-row-3")?.backgroundColor ?? null).not.toBeNull();
    expect(app.viewStyle("id:file-mention-start-row-0")?.backgroundColor ?? null).toBeNull();
    await app.press("id:file-mention-start-row-6");
    expect(probeCount(app, "file-mention-start:file:src/lib/path-utils.ts")).toBe(1);
    await app.press("id:file-mention-start-row-0");
    expect(probeCount(app, "file-mention-start:agent:build")).toBe(1);
    expect(app.accessibility("id:file-mention-start-row-0")?.role).toBe("button");
  });

  test("a search waits with one loading row, says when nothing matched, and lists folders and files once it answers", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:file-mention-loading-loading")).toBe(1);
    await app.wait(SETTLE_MS);
    expect(app.count("id:file-mention-loading-loading")).toBe(1);
    expect(app.texts()).toContain("No matches found");
    const labels = Array.from({ length: 16 }, (_, index) => app.accessibility(`id:file-mention-results-row-${index}-label`)?.label);
    expect(labels).toContain("src/components/chat");
    const input = labels.indexOf("src/components/chat/ChatInput.tsx");
    expect(input).toBeGreaterThan(-1);
    await app.press(`id:file-mention-results-row-${input}`);
    expect(probeCount(app, "file-mention-results:file:src/components/chat/ChatInput.tsx")).toBe(1);
  });

  test("a query lists every subagent it matches, with no search-more line, above the open files it matches", async () => {
    const app = await openUnit(UNIT);
    await app.wait(SETTLE_MS);
    const id = "file-mention-agents-query";
    await app.press(`id:${id}-row-0`);
    expect(probeCount(app, `${id}:agent:docs`)).toBe(1);
    expect(app.count(`id:${id}-more-agents`)).toBe(0);
    const labels = Array.from({ length: 6 }, (_, index) => app.accessibility(`id:${id}-row-${index}-label`)?.label);
    expect(labels).toContain("docs/screens/composer.png");
    expect(labels).not.toContain("src/lib/path-utils.ts");
  });

  test("each file kind has its icon, and a file with another extension gets the generic one", async () => {
    const app = await openUnit(UNIT);
    await app.wait(SETTLE_MS);
    const labels = Array.from({ length: 16 }, (_, index) => app.accessibility(`id:file-mention-results-row-${index}-label`)?.label);
    expect(labels).toContain("src/components/chat/chat.css");
    // "package.json" is in the answer too, but does not match "chat", so neither app lists it.
    expect(labels).toContain("docs/chat.md");
    expect(labels).not.toContain("package.json");
  });

  test("rows of the last answer stay while the next query searches, then give way to its answer", async () => {
    const app = await openUnit(UNIT, {}, { holdSearch: "true" });
    const id = "file-mention-typed";
    const label = (index: number) => app.accessibility(`id:${id}-row-${index}-label`)?.label;
    await app.waitUntil(() => Array.from({ length: 12 }, (_, index) => label(index)).includes("src/components/chat/ChatInput.tsx"));
    const before = Array.from({ length: 12 }, (_, index) => label(index));
    expect(before).toContain("src/components/chat/ChatInput.tsx");
    await app.type(`id:${id}-query`, "x");
    await app.waitUntil(() => probeCount(app, `${id}:pending`) > 0);
    expect(app.count(`id:${id}-loading`)).toBe(0);
    expect(Array.from({ length: 12 }, (_, index) => label(index))).toContain("src/components/chat/ChatInput.tsx");
    await app.press(`id:${id}-release`);
    await app.waitUntil(() => app.count(`id:${id}-empty`) === 1);
    expect(app.count(`id:${id}-row-0`)).toBe(0);
  });

  test("a query with a space lists sessions only, with their project and whether they are archived", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    expect(texts).toContain("Fix the bug in parser");
    expect(texts).toContain("Fix the bug in render");
    expect(texts).toContain("app · archived");
    expect(app.count("id:file-mention-sessions-row-2")).toBe(0);
    await app.press("id:file-mention-sessions-row-0");
    expect(probeCount(app, "file-mention-sessions:session:ses_parser")).toBe(1);
  });
});
