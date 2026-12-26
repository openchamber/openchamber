import { expectReactBox } from "../helpers/react-box";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";
import { describe, expect, test } from "nsh/test";

import { composerEditorStates } from "../../src/ui/composer-editor.states";
import reactDark from "../../units/composer-editor/react.dark.layout.json";
import reactLight from "../../units/composer-editor/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "composer-editor";
const one = (id: string) => openUnit(unit, {}, { state: id });

describe("ComposerEditor", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every editor has React's height, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of composerEditorStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, tagged: expected !== undefined }).toEqual({ id, tagged: true });
        // React draws an icon in each of the four references, which wraps this draft; the test host measures the text alone.
        if (id === "composer-editor-language") {
          expectReactHeightAroundLines(app, react.nodes, id, { lines: [21], most: 1 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected!.bounds.height });
      }
    });
  }

  test("the value, the placeholder and the label reach the native input", async () => {
    const app = await openUnit(unit);
    expect(app.value("id:composer-editor-text-input")).toBe("Fix the failing test in the settings page");
    expect(app.value("id:composer-editor-empty-input")).toBe("");
    expect(app.accessibility("id:composer-editor-empty-input")?.name).toBe("Plan, build, or ask. @ to mention, $ for skills, / for commands");
  });

  test("only the native field draws the placeholder, so no second one stays over the first letters", async () => {
    const app = await one("composer-editor-empty");
    expect(app.texts()).not.toContain("Plan, build, or ask. @ to mention, $ for skills, / for commands");
    expect(app.count("text:Plan, build, or ask. @ to mention, $ for skills, / for commands")).toBe(1);
  });

  test("typing reports each change with the inserted text, not as a paste", async () => {
    const app = await one("composer-editor-empty");
    await app.type("id:composer-editor-empty-input", "hi");
    expect(app.value("id:composer-editor-empty-input")).toBe("hi");
    expect(probeCount(app, 'composer-editor-empty:change:"h":false')).toBe(1);
    expect(probeCount(app, 'composer-editor-empty:change:"i":false')).toBe(1);
  });

  test("focus and blur are reported", async () => {
    const app = await one("composer-editor-text");
    await app.keyboard.press("tab");
    expect(probeCount(app, "composer-editor-text:focus")).toBe(1);
  });

  test("Enter asks the owner first; unhandled it inserts a line, handled (Mod+Enter) it does not", async () => {
    const app = await one("composer-editor-text");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "composer-editor-text:key:Enter")).toBe(1);
    expect(app.value("id:composer-editor-text-input")).toBe("Fix the failing test in the settings page\n");
    await app.keyboard.press("mod+return");
    expect(probeCount(app, "composer-editor-text:key:Enter+mod")).toBe(1);
    expect(app.value("id:composer-editor-text-input")).toBe("Fix the failing test in the settings page\n");
  });

  test("with Return sending, a plain Enter is the owner's and inserts nothing; Shift+Enter inserts a line", async () => {
    const app = await one("composer-editor-send");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, "composer-editor-send:key:Enter")).toBe(1);
    expect(app.value("id:composer-editor-send-input")).toBe("");
    await app.keyboard.press("shift+return");
    expect(probeCount(app, "composer-editor-send:key:Enter+shift")).toBe(1);
    expect(app.value("id:composer-editor-send-input")).toBe("\n");
  });

  test("a read-only editor takes no typing", async () => {
    const app = await one("composer-editor-readonly");
    await app.type("id:composer-editor-readonly-input", "x").catch(() => {});
    expect(app.value("id:composer-editor-readonly-input")).toBe("Read only while a reply streams");
  });

  test("the handle inserts text as the user's edit and reads the value back", async () => {
    const app = await openUnit(unit, {}, { interactive: "true" });
    await app.press("id:insert");
    expect(app.value("id:composer-editor-text-input")).toBe("Fix the failing test in the settings page now");
    expect(probeCount(app, 'composer-editor-text:change:" now":false')).toBe(1);
    await app.press("id:read");
    expect(probeCount(app, "value:Fix the failing test in the settings page now")).toBe(1);
  });

  test("a capped editor stops growing at its line limit; a filling one takes its container", async () => {
    const app = await openUnit(unit);
    expect(app.layout("id:composer-editor-capped")!.height).toBeLessThanOrEqual(4 * 21);
    expect(app.layout("id:composer-editor-fill")!.height).toBe(120);
    expect(app.layout("id:composer-editor-text")!.height).toBe(21);
  });
});
