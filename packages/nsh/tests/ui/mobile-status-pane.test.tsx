import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { DIRECTORY, MOBILE_STATUS, SESSION, TASK } from "../../src/ui/mobile-status-pane.states";
import reactDark from "../../units/mobile-status-pane/react.dark.layout.json";
import reactLight from "../../units/mobile-status-pane/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactText } from "../helpers/react-text";

const part = (name: string) => `id:${MOBILE_STATUS}-${name}`;
const open = (state: string) => openUnit(`${MOBILE_STATUS}-${state}`);
const read = `read:${SESSION}:${DIRECTORY}`;

describe("MobileStatusPane", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the Status frame and its task text match React, ${scheme}`, async () => {
      const app = await openUnit(MOBILE_STATUS, { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === MOBILE_STATUS);
      expect(expected).toBeDefined();
      const frame = app.layout(`id:${MOBILE_STATUS}`);
      expectReactBox({ id: expected?.testID, height: frame?.height, width: frame?.width, fill: app.viewStyle(`id:${MOBILE_STATUS}`)?.backgroundColor ?? null }, {
        id: expected?.testID, height: expected?.bounds.height, width: expected?.bounds.width, fill: expected?.background,
      });
      expect(expected?.text).toContain(TASK);
      expectReactText(app.texts(), expected?.text ?? "");
    });
  }

  test("an available but empty section differs from hiding all sections", async () => {
    const empty = await open("empty");
    const message = "Nothing to show for this session yet";
    await empty.waitFor(`text:${message}`);
    expect(empty.count(part("choose"))).toBe(0);
    await empty.host.send(`${MOBILE_STATUS}:restore`);
    expect(empty.texts()).toContain(TASK);
    expect(empty.texts()).not.toContain(message);
    const hidden = await open("hidden");
    expect(hidden.count(part("scroll"))).toBe(0);
    expect(hidden.texts()).not.toContain(TASK);
    const allHidden = await open("invisible-all-hidden");
    expect(allHidden.texts()).toContain("No sections selected");
    expect(allHidden.accessibility(part("choose"))?.label).toBe("Choose sections");
  });

  test("the scope keeps its todo demand even when the tool is off, releases it when hidden, then reads again on reopen", async () => {
    const app = await open("lifecycle");
    expect(probeCount(app, `demand:${SESSION}:${DIRECTORY}`)).toBe(1);
    expect(probeCount(app, read)).toBe(0);
    await app.press(part("refresh"));
    expect(probeCount(app, read)).toBe(1);
    expect(app.texts()).toContain(TASK);
    await app.press(part("toggle"));
    await app.press(part("refresh"));
    expect(probeCount(app, read)).toBe(1);
    await app.press(part("toggle"));
    expect(probeCount(app, read)).toBe(2);
    expect(app.texts()).toContain(TASK);
  });

  test("the keyboard opens the chooser, hidden Tasks load there and can be re-enabled, and Escape closes the chooser", async () => {
    const app = await open("all-hidden");
    expect(app.accessibility(part("choose"))?.role).toBe("button");
    expect(app.accessibility(part("choose"))?.disabled).toBe(false);
    expect(probeCount(app, read)).toBe(0);
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, "sections:true")).toBe(1);
    expect(probeCount(app, read)).toBe(1);
    const tasks = `${part("dialog")} >> label:Tasks`;
    await app.waitFor(tasks);
    expect(app.accessibility(tasks)).toMatchObject({ role: "checkbox", checked: "false" });
    await app.press(tasks);
    expect(app.accessibility(tasks)).toMatchObject({ role: "checkbox", checked: "true" });
    await app.keyboard.press("escape");
    expect(probeCount(app, "sections:false")).toBe(1);
    expect(app.texts()).toContain(TASK);
    await app.waitUntil(() => app.count(part("dialog")) === 0);
  });
});
