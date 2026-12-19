import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { doneHintFixtureStates, sessionDoneHintRowStates } from "../../src/ui/session-done-hint-row.states";
import interactions from "../../units/session-done-hint-row/interactions.json";
import reactDark from "../../units/session-done-hint-row/react.dark.layout.json";
import reactLight from "../../units/session-done-hint-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "session-done-hint-row";
const base = `${unit}-base`;
const action = `id:${base}-action`;
const tooltip = `id:${base}-tooltip`;
const actionLabel = "تعليم كمنجزة";
const tooltipLabel = "وضع علامة كمكتمل وإغلاق علامة التبويب";

async function expectCompleted(app: App) {
  await app.waitUntil(() => probeCount(app, `leave:${base}`) === 1 && !app.shows(`id:${base}`));
  expect(probeCount(app, `settle:${base}`)).toBe(1);
  expect(probeCount(app, `confirm:${base}`)).toBe(1);
  expect(probeCount(app, `write:${base}`)).toBe(1);
}

describe("SessionDoneHintRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const node of react.nodes) {
        expectReactBox({
          id: node.testID,
          height: app.layout(`id:${node.testID}`)?.height,
          fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null,
        }, {
          id: node.testID,
          height: node.bounds.height,
          fill: node.background,
        });
      }
      for (const { id } of doneHintFixtureStates()) {
        const shown = react.nodes.some((node: { testID: string | null }) => node.testID === id);
        expect(shown).toBe(["base", "narrow", "rtl", "pending"].some((name) => id === `${unit}-${name}`));
        expect({ id, shown: app.shows(`id:${id}`) }).toEqual({ id, shown });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.accessibility(action)?.name === actionLabel);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("offers one named button per visible row and disables the pending action", async () => {
    const app = await openUnit(unit);
    await app.waitUntil(() => app.accessibility(action)?.name === actionLabel);
    for (const name of ["base", "narrow", "rtl", "pending"]) {
      const node = app.accessibility(`id:${unit}-${name}-action`);
      expect(node).toMatchObject({ role: "button", name: actionLabel });
      expect(node?.disabled ?? false).toBe(name === "pending");
    }
    const pending = `${unit}-pending`;
    await expect(app.press(`id:${pending}-action`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `settle:${pending}`)).toBe(0);
    expect(probeCount(app, `write:${pending}`)).toBe(0);
    expect(probeCount(app, `leave:${pending}`)).toBe(0);
  });

  test("hides the suggestion until an idle session has a current, open done hint", async () => {
    const app = await openUnit(unit);
    for (const name of ["busy", "no-session-record", "no-session-id", "stale", "done"]) {
      expect(app.shows(`id:${unit}-${name}`)).toBe(false);
    }
  });

  for (const { id, settings } of sessionDoneHintRowStates) {
    if (!settings) continue;
    test(`respects the setting in ${id}`, async () => {
      const app = await openUnit(unit, {}, { state: id });
      expect(app.shows(`id:${id}`)).toBe(false);
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit);
      await app.waitUntil(() => app.accessibility(action)?.name === actionLabel);
      for (const step of interaction.steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("press" in step) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      switch (interaction.id) {
        case `${unit}-hover`:
        case `${unit}-focus`:
          expect(app.shows(tooltip)).toBe(true);
          expect(app.texts()).toContain(tooltipLabel);
          expect(probeCount(app, `settle:${base}`)).toBe(0);
          break;
        case `${unit}-dismiss-tooltip`:
          await app.waitUntil(() => !app.shows(tooltip));
          expect(probeCount(app, `settle:${base}`)).toBe(0);
          break;
        default:
          await expectCompleted(app);
      }
    });
  }

  test("Space activates the keyboard-focused action once", async () => {
    const app = await openUnit(unit);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    await expectCompleted(app);
  });

  test("keeps the action disabled while the write is pending", async () => {
    const app = await openUnit(unit, {}, { result: "hold" });
    await app.press(action);
    await app.waitUntil(() => probeCount(app, `write:${base}`) === 1);
    await expect(app.press(action)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `settle:${base}`)).toBe(1);
    expect(probeCount(app, `write:${base}`)).toBe(1);
    expect(probeCount(app, `leave:${base}`)).toBe(0);
  });

  test("leaves the row actionable if settling running children is cancelled", async () => {
    const app = await openUnit(unit, {}, { result: "cancel" });
    await app.press(action);
    await app.waitUntil(() => app.enabled(action) && probeCount(app, `settle:${base}`) === 1);
    expect(probeCount(app, `write:${base}`)).toBe(0);
    expect(probeCount(app, `leave:${base}`)).toBe(0);
  });

  test("reports a failed write and lets the user retry without closing the tab", async () => {
    const app = await openUnit(unit, {}, { result: "error" });
    await app.waitUntil(() => app.accessibility(action)?.name === actionLabel);
    await app.press(action);
    await app.waitFor("text:تعذّر تحديث الجلسة");
    expect(app.enabled(action)).toBe(true);
    expect(probeCount(app, `settle:${base}`)).toBe(1);
    expect(probeCount(app, `write:${base}`)).toBe(1);
    expect(probeCount(app, `leave:${base}`)).toBe(0);
  });

  test("does not close a tab after the host abandons a stale write", async () => {
    const app = await openUnit(unit, {}, { result: "stale" });
    await app.press(action);
    await app.waitUntil(() => app.enabled(action) && probeCount(app, `write:${base}`) === 1);
    expect(probeCount(app, `leave:${base}`)).toBe(0);
  });

  test("does not start a write if the folder changes during child confirmation", async () => {
    const app = await openUnit(unit, {}, { result: "changed-folder" });
    await app.press(action);
    await app.waitUntil(() => app.enabled(action) && probeCount(app, `confirm:${base}`) === 1);
    expect(probeCount(app, `write:${base}`)).toBe(0);
    expect(probeCount(app, `leave:${base}`)).toBe(0);
  });

  test("on touch, the action is larger and a long press explains it without marking done", async () => {
    const app = await openUnit(unit, { platform: "ios", width: 390, height: 844, clock: {} });
    expect(app.layout(`id:${base}`)?.height).toBe(40);
    expect(app.layout(action)?.height).toBe(36);
    await app.longPress(`id:${base}-trigger`);
    await app.waitFor(tooltip);
    expect(probeCount(app, `settle:${base}`)).toBe(0);
    await app.clock?.runFor(1900);
    expect(app.shows(tooltip)).toBe(false);
  });
});
