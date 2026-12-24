import { describe, expect, test } from "nsh/test";

import { glassPopupMotionStates } from "../../src/ui/glass-popup-motion.states";
import interactions from "../../units/glass-popup-motion/interactions.json";
import reactDark from "../../units/glass-popup-motion/react.dark.layout.json";
import reactLight from "../../units/glass-popup-motion/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

const unit = "glass-popup-motion";
const standard = `${unit}-closed`;
const brief = `${unit}-brief`;

describe("GlassPopupMotion", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      const drawn = react.nodes.filter((node: ReferenceNode) => !isEmptyInBoth(app, node.testID, node));
      expectHeightsAndFills(app, { nodes: drawn });
      for (const { id, open } of glassPopupMotionStates) {
        expect(app.count(`id:${id}`)).toBe(open && drawn.some((node: ReferenceNode) => node.testID === id) ? 1 : 0);
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const closing = interaction.from === brief;
      expect(app.shows(`id:${interaction.from}`)).toBe(!closing);
      expect(app.accessibility(`id:${interaction.from}-toggle`)?.expanded).toBe(!closing);
      expect(probeCount(app, `${interaction.from}:${closing ? "close" : "toggle"}`)).toBe(1);
    });
  }

  test("the fixture controls have names and the disabled action cannot fire", async () => {
    const app = await openUnit(unit);
    for (const [id, expanded] of [[standard, false], [brief, true]] as const) {
      expect(app.accessibility(`id:${id}-toggle`)).toMatchObject({ role: "button", name: "Search prompt history", expanded });
    }
    await app.press(`id:${standard}-toggle`);
    for (const id of [standard, brief]) {
      expect(app.accessibility(`id:${id}-close`)).toMatchObject({ role: "button", name: "Close" });
      expect(app.accessibility(`id:${id}-disabled`)).toMatchObject({ role: "button", name: "Cancel", disabled: true });
      await expect(app.press(`id:${id}-disabled`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${id}:disabled`)).toBe(0);
    }
  });

  for (const reducedMotion of [false, true]) {
    test(`exit holds each popup for its own fade, reduced motion: ${reducedMotion}`, async () => {
      const app = await openUnit(unit, { clock: {}, reducedMotion });
      const clock = app.clock;
      if (!clock || !headless(app)) return;
      clock.pause();
      await app.press(`id:${standard}-toggle`);
      await clock.runFor(160);
      await app.press(`id:${brief}-toggle`);
      expect(app.count(`id:${brief}`)).toBe(1);
      await clock.runFor(90);
      expect(app.count(`id:${brief}`)).toBe(0);

      await app.press(`id:${standard}-toggle`);
      await clock.runFor(70);
      expect(app.count(`id:${standard}`)).toBe(1);
      clock.resume();
      await app.waitFor(`id:${standard}-exited`);
      expect(app.count(`id:${standard}`)).toBe(0);
    });
  }

  test("reopening during exit keeps the popup mounted and pressable", async () => {
    const app = await openUnit(unit, { clock: {} });
    const clock = app.clock;
    if (!clock || !headless(app)) return;
    clock.pause();
    await clock.runFor(160);
    await app.press(`id:${brief}-toggle`);
    expect(app.count(`id:${brief}`)).toBe(1);
    await app.press(`id:${brief}-toggle`);
    await clock.runFor(160);
    expect(app.count(`id:${brief}`)).toBe(1);
    expect(app.count(`id:${brief}-exited`)).toBe(0);
    clock.resume();
    await app.press(`id:${brief}-close`);
    await app.waitFor(`id:${brief}-exited`);
    expect(probeCount(app, `${brief}:toggle`)).toBe(2);
    expect(probeCount(app, `${brief}:close`)).toBe(1);
  });
});
