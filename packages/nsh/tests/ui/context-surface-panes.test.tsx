import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { FILE, ROOT, SPACE, TARGET, UNIT } from "../../src/ui/context-surface-panes.states";
import reactDark from "../../units/context-surface-panes/react.dark.layout.json";
import reactLight from "../../units/context-surface-panes/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = (part: string) => `id:${UNIT}-${part}`;
const open = (state: string) => openUnit(`${UNIT}-${state}`);
const terminalPrompt = "Select a session to open the terminal.";

describe("ContextSurfacePanes", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the empty editor is centered in the same zone as React, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const part of ["zone", "editor-empty"]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${UNIT}-${part}`);
        expect(expected).toBeDefined();
        const bounds = app.layout(id(part));
        expectReactBox({ id: expected?.testID, width: bounds?.width, height: bounds?.height, fill: app.viewStyle(id(part))?.backgroundColor ?? null }, {
          id: expected?.testID, width: expected?.bounds.width, height: expected?.bounds.height, fill: expected?.background,
        });
      }
      expect(app.texts()).toContain("No file open");
      expect(app.texts()).toContain("Pick a file from the tree to start editing.");
    });
  }

  test("a terminal is still associated with its stored target after switching to Git and back", async () => {
    const app = await open("terminal");
    expect(app.texts()).toContain(terminalPrompt);
    expect(probeCount(app, `terminal:${TARGET}`)).toBe(1);
    expect(probeCount(app, `terminal:${ROOT}`)).toBe(0);
    await app.press(id("second"));
    expect(app.texts()).not.toContain(terminalPrompt);
    await app.press(id("first"));
    expect(app.texts()).toContain(terminalPrompt);
    expect(probeCount(app, `terminal:${TARGET}`)).toBe(1);
  });

  test("a targeted terminal opens even if the panel directory went away", async () => {
    const targeted = await open("terminal-target-gone");
    expect(targeted.texts()).toContain(terminalPrompt);
    expect(probeCount(targeted, `terminal:${TARGET}`)).toBe(1);
    const local = await open("terminal-local-gone");
    expect(local.texts()).not.toContain(terminalPrompt);
    expect(probeCount(local, "terminal:null")).toBe(0);
  });

  test("an editor file is selected in the prepared space without opening it outside that root", async () => {
    const local = await open("editor");
    expect(probeCount(local, `file:${ROOT}:${FILE}:true`)).toBe(1);
    const draft = await open("draft-ready");
    expect(probeCount(draft, `file:${SPACE}:${FILE}:false`)).toBe(1);
    expect(probeCount(draft, `file:${ROOT}:${FILE}:true`)).toBe(0);
  });

  test("chat only marks a valid exposed session in its target directory", async () => {
    const active = await open("chat");
    expect(probeCount(active, `chat:${TARGET}:ses_fixture`)).toBe(1);
    const covered = await open("chat-covered");
    expect(covered.count(id("chat"))).toBe(0);
    expect(probeCount(covered, `chat:${TARGET}:ses_fixture`)).toBe(0);
    const invalid = await open("chat-invalid");
    expect(invalid.count(id("chat"))).toBe(0);
  });

  test("the docked extension retains its box while hidden and regains visibility when shown", async () => {
    const app = await open("plugin");
    const pane = id("plugin-plugin");
    const before = app.layout(pane);
    expect(before).not.toBeNull();
    await app.press(id("second"));
    expect(app.layout(pane)).toEqual(before);
    expect(app.viewStyle(pane)?.effectiveOpacity).toBe(0);
    await app.press(id("first"));
    expect(app.layout(pane)).toEqual(before);
    expect(app.viewStyle(pane)?.effectiveOpacity).toBe(1);
    const surface = await open("plugin-surface");
    await surface.press(id("second"));
    expect(surface.count(pane)).toBe(0);
  });

  test("switching browser tabs publishes the visible tab with its directory", async () => {
    const app = await open("browser");
    expect(probeCount(app, `browser:${ROOT}:browser`)).toBe(1);
    await app.press(id("second"));
    expect(probeCount(app, `browser:${ROOT}:browser-alt`)).toBe(1);
    await app.press(id("first"));
    expect(probeCount(app, `browser:${ROOT}:browser`)).toBe(2);
  });
});
