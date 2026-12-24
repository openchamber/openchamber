import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { skillsPageStates } from "../../src/ui/skills-page.states";
import reactDark from "../../units/skills-page/react.dark.layout.json";
import reactLight from "../../units/skills-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (state: string) => `skills-page-${state}`;
const target = (state: string, part: string) => `id:${id(state)}-${part}`;
const focusEditor = (app: App, editor: string) => app.drag(editor, { x: 1, y: 0 });
const openState = (state: string) => {
  const entry = skillsPageStates.find((frame) => frame.id === id(state));
  if (!entry) throw new Error(`Unknown skills page state ${state}`);
  return openUnit("skills-page", { width: entry.width + 32, height: entry.height }, { state: entry.id });
};

describe("SkillsPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the installed skill sections match React, ${scheme}`, async () => {
      const app = await openUnit("skills-page", { colorScheme: scheme, width: 712, height: 800 });
      for (const part of ["basic", "instructions", "files"]) {
        const selector = target("installed", part);
        await app.waitFor(selector);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${id("installed")}-${part}`);
        if (!expected) throw new Error(`Missing React layout for ${part}`);
        expectReactBox({ id: expected?.testID, part, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id: expected?.testID, part, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openState("installed");
    await app.waitFor(target("installed", "instructions"));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text.trim());
  });

  test("refresh preserves the newest text while autosave drains and a late read never replaces a new draft", async () => {
    const state = "save-pending";
    const app = await openState(state);
    const editor = target(state, "editor");
    await app.waitFor(editor);
    const write = async (instructions: string) => {
      await app.clear(editor);
      await app.paste(editor, { text: `---\ndescription: one\n---\n\n${instructions}` });
      await app.keyboard.press("mod+enter");
    };
    const older = `${id(state)}:save:one:/repo:one:older`;
    const newer = `${id(state)}:save:one:/repo:one:newer`;
    await write("older");
    await app.waitUntil(() => probeCount(app, older) === 1);
    await write("newer");
    await app.press(target(state, "refresh"));
    expect(probeCount(app, newer)).toBe(0);
    await app.press(target(state, "finish-write"));
    await app.waitUntil(() => probeCount(app, newer) === 1);
    await app.press(target(state, "finish-write"));
    await app.press(target(state, "preview"));
    expect(app.texts()).toContain("newer");
    await app.press(target(state, "select-two"));
    await app.waitFor("text:second text");
    await app.press(target(state, "select-loading"));
    await app.waitFor(target(state, "loading"));
    await app.press(target(state, "select-draft"));
    await app.press(target(state, "finish-read"));
    await app.waitFor("text:Draft body");
  });

  test("a refreshed list preserves a typed draft name and a switched-back draft reloads from its own data", async () => {
    const app = await openState("draft");
    const input = target("draft", "name");
    expect(app.value(input)).toBe("new-skill");
    await app.clear(input);
    await app.type(input, "net helper");
    await app.press(target("draft", "refresh"));
    expect(app.value(input)).toBe("net-helper");
    await app.press(target("draft", "select-two"));
    await app.waitFor(target("draft", "editor"));
    await app.press(target("draft", "select-draft"));
    expect(app.value(input)).toBe("new-skill");
    expect(app.value(target("draft", "description"))).toBe("Підготувати документацію");
  });

  test("does not discard a selection before the list is authoritative", async () => {
    const app = await openState("early-selection");
    const cleared = `${id("early-selection")}:selected:null`;
    expect(probeCount(app, cleared)).toBe(0);
    await app.press(target("early-selection", "refresh"));
    await app.waitFor(target("early-selection", "editor"));
    expect(probeCount(app, cleared)).toBe(0);
    await app.press(target("early-selection", "gone"));
    await app.waitUntil(() => probeCount(app, cleared) === 1);
    expect(app.count(target("early-selection", "empty"))).toBe(1);
  });

  test("closing only writes a loaded, edited file and preserves uniformly CRLF files", async () => {
    for (const [state, expected] of [
      ["installed", "new two lines\r\nof text\r\n"], ["file-mixed", "new one\ntwo\nthree\n"], ["file-empty", "new "],
    ]) {
      const app = await openState(state);
      await app.press(target(state, "file-0"));
      await app.waitFor(target(state, "file-editor"));
      await app.press(target(state, "file-close"));
      const before = `${id(state)}:file:one:/repo:reference.txt:${JSON.stringify(expected.slice(4))}`;
      expect(probeCount(app, before)).toBe(0);
      expect(app.count(target(state, "file-dialog"))).toBe(0);
      await app.press(target(state, "file-0"));
      const editor = target(state, "file-editor");
      await focusEditor(app, editor);
      await app.keyboard.press("mod+home");
      await app.paste(editor, { text: "new " });
      await app.press(target(state, "file-close"));
      const after = `${id(state)}:file:one:/repo:reference.txt:${JSON.stringify(expected)}`;
      await app.waitUntil(() => probeCount(app, after) === 1);
      expect(app.count(target(state, "file-dialog"))).toBe(0);
    }
  });

  test("failed or interrupted file reads do not write editor contents", async () => {
    for (const state of ["file-failure", "file-pending"]) {
      const app = await openState(state);
      await app.press(target(state, "file-0"));
      if (state === "file-pending") {
        expect(app.accessibility(target(state, "file-close"))?.disabled).toBe(true);
        await app.keyboard.press("escape");
      }
      expect(app.count(target(state, "file-dialog"))).toBe(0);
      expect(probeCount(app, `${id(state)}:read:one:/repo:reference.txt`)).toBe(1);
      expect(probeCount(app, `${id(state)}:file:one:/repo:reference.txt:""`)).toBe(0);
    }
  });
});
