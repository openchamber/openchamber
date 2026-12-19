import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { revertedMessagesStripStates } from "../../src/ui/reverted-messages-strip.states";
import reactDark from "../../units/reverted-messages-strip/react.dark.layout.json";
import reactLight from "../../units/reverted-messages-strip/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "reverted-messages-strip";
const stateID = (state: string) => `${unit}-${state}`;
const selector = (part: string) => `id:${stateID(part)}`;
const openState = (state: string) => openUnit(unit, {}, { state: stateID(state) });

describe("RevertedMessagesStrip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of revertedMessagesStripStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("nothing is shown without a staged revert or while the prompt is taken back", async () => {
    const app = await openUnit(unit);
    for (const state of ["empty", "taken-back"]) expect(app.shows(selector(state))).toBe(false);
  });

  test("one reverted prompt has a Restore button and no disclosure", async () => {
    const app = await openState("single");
    expect(app.texts()).toContain("Try the other approach");
    expect(app.shows(selector("single-toggle"))).toBe(false);
    expect(app.accessibility(selector("single"))).toMatchObject({ role: "group", name: "Reverted" });
    expect(app.accessibility(selector("single-restore"))).toMatchObject({ role: "button", name: "Restore" });
  });

  test("a quote-only prompt shows the quote in its one row", async () => {
    const app = await openState("quote");
    expect(app.texts()).toContain("Quoted from an earlier message: the earlier answer");
    expect(app.texts()).not.toContain("No text content");
    expect(app.shows(selector("quote-toggle"))).toBe(false);
  });

  test("multiple prompts expand into previews without row actions", async () => {
    const app = await openState("multiple");
    const toggle = selector("multiple-toggle");
    expect(app.accessibility(toggle)).toMatchObject({ role: "button", name: "Reverted: 2", expanded: false });
    expect(app.accessibility(selector("multiple-restore"))).toMatchObject({ role: "button", name: "Restore all" });
    expect(app.texts()).not.toContain("First");
    await app.press(toggle);
    await app.waitFor(selector("multiple-row-message-2"));
    expect(app.texts()).toContain("First");
    expect(app.texts()).toContain("Second");
    expect(app.accessibility(toggle)?.expanded).toBe(true);
    for (const row of ["message-1", "message-2"]) {
      expect(app.accessibility(selector(`multiple-row-${row}`))?.role).not.toBe("button");
    }
    await app.press(toggle);
    expect(app.accessibility(toggle)?.expanded).toBe(false);
    expect(app.shows(selector("multiple-list"))).toBe(false);
    expect(probeCount(app, `${stateID("multiple")}:open`)).toBe(1);
    expect(probeCount(app, `${stateID("multiple")}:close`)).toBe(1);
  });

  test("an initially open disclosure closes on press", async () => {
    const app = await openState("expanded");
    expect(app.shows(selector("expanded-list"))).toBe(true);
    await app.press(selector("expanded-toggle"));
    expect(app.shows(selector("expanded-list"))).toBe(false);
    expect(probeCount(app, `${stateID("expanded")}:close`)).toBe(1);
  });

  test("Space and Enter activate the disclosure from the keyboard", async () => {
    const app = await openState("multiple");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await app.waitFor(selector("multiple-row-message-2"));
    await app.keyboard.press("enter");
    expect(app.shows(selector("multiple-list"))).toBe(false);
    expect(probeCount(app, `${stateID("multiple")}:open`)).toBe(1);
    expect(probeCount(app, `${stateID("multiple")}:close`)).toBe(1);
  });

  for (const [state, control] of [["multiple", "toggle"], ["single", "restore"]] as const) {
    test(`hover explains the ${control} action`, async () => {
      const app = await openState(state);
      await app.hover(selector(`${state}-${control}`));
      await app.waitFor(selector(`${state}-${control}-tip`));
      expect(app.texts()).toContain(control === "toggle" ? "Show reverted messages" : "Bring back the message and its file changes");
    });
  }

  test("Escape dismisses the focused disclosure's tooltip and keeps the strip closed", async () => {
    const app = await openState("multiple");
    const tooltip = selector("multiple-toggle-tip");
    await app.keyboard.press("tab");
    await app.waitFor(tooltip);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(tooltip));
    expect(app.accessibility(selector("multiple-toggle"))?.expanded).toBe(false);
  });

  for (const state of ["single", "multiple"]) {
    test(`restoring a ${state} strip calls clear once for its session`, async () => {
      const app = await openState(state);
      await app.press(selector(`${state}-restore`));
      await app.waitUntil(() => !app.shows(selector(state)));
      expect(probeCount(app, `${stateID(state)}:restore`)).toBe(1);
    });
  }

  test("the pending Restore button is disabled", async () => {
    const app = await openState("pending");
    const restore = selector("pending-restore");
    expect(app.accessibility(restore)).toMatchObject({ role: "button", name: "Restore", disabled: true });
    await expect(app.press(restore)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${stateID("pending")}:restore`)).toBe(0);
  });

  test("a restore in flight ignores a second press", async () => {
    const app = await openUnit(unit, {}, { state: stateID("single"), holdRestore: "true" });
    const restore = selector("single-restore");
    await app.press(restore);
    await app.waitUntil(() => !app.enabled(restore));
    await expect(app.press(restore)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${stateID("single")}:restore`)).toBe(1);
  });

  test("the expanded preview list caps its height and scrolls to the remaining prompt", async () => {
    const app = await openState("overflow");
    const list = selector("overflow-list");
    const lastRow = selector("overflow-row-message-6");
    const viewport = app.layout(list);
    expect(viewport?.height).toBe(160);
    if (!viewport) return;
    const bottom = viewport.y + viewport.height;
    expect(app.layout(lastRow)?.y).toBeGreaterThanOrEqual(bottom);
    await app.scroll(list, 32);
    await app.waitUntil(() => (app.layout(lastRow)?.y ?? bottom) < bottom);
  });

  test("a failed restore keeps the strip, shows the error, and allows retry", async () => {
    const app = await openState("failure");
    const restore = selector("failure-restore");
    await app.press(restore);
    await app.waitFor(selector("error-toast"));
    expect(app.texts()).toContain("Couldn't restore the reverted messages");
    expect(app.shows(selector("failure"))).toBe(true);
    expect(app.enabled(restore)).toBe(true);
    expect(probeCount(app, `${stateID("failure")}:restore`)).toBe(1);
    await app.press(restore);
    expect(probeCount(app, `${stateID("failure")}:restore`)).toBe(2);
  });
});
