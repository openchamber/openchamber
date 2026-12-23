import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { copyMessageLinkButtonStates } from "../../src/ui/copy-message-link-button.states";
import theme from "../../theme/themes/openchamber.theme.json";
import interactionSteps from "../../units/copy-message-link-button/interactions.json";
import reactDark from "../../units/copy-message-link-button/react.dark.layout.json";
import reactLight from "../../units/copy-message-link-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "copy-message-link-button";
const base = `${unit}-base`;
const label = "Копіювати посилання";

type Step = { hover?: string; press?: string; key?: string; waitFor?: string };
const interactions: readonly { id: string; from: string; steps: readonly Step[] }[] = interactionSteps;

describe("CopyMessageLinkButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every frame has a button with React's height and fill (${scheme})`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitUntil(() => app.accessibility(`id:${base}`)?.name === label);
      for (const { id } of copyMessageLinkButtonStates) {
        for (const part of [id, `${id}-icon`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) throw new Error(`Missing React layout for ${part}`);
          const selector = `id:${part}`;
          expect(app.count(selector)).toBe(1);
          expectReactBox({ id: expected?.testID, part, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: expected?.testID, part, height: expected.bounds.height, fill: expected.background,
          });
        }
        expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: label, disabled: false });
        expect(app.shows(`id:${id}-tooltip`)).toBe(false);
      }
      for (const node of react.nodes) if (node.text) expect(app.texts()).toContain(node.text);
    });
  }

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, { clock: {} });
      await app.waitUntil(() => app.accessibility(`id:${from}`)?.name === label);
      const resting = reactLight.nodes.find((node: { testID: string | null }) => node.testID === from);
      if (!resting) throw new Error(`Missing React layout for ${from}`);

      for (const step of steps) {
        if (step.hover) await app.hover(`id:${step.hover}`);
        if (step.press) await app.press(`id:${step.press}`);
        if (step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          expect(app.texts()).toContain(label);
        }
      }

      const activated = steps.some((step) => step.press || step.key === "Enter" || step.key === "Space");
      const dismissed = activated || steps.some((step) => step.key === "Escape");
      if (dismissed) {
        await app.waitUntil(() => !app.shows(`id:${from}-tooltip`));
      } else {
        const button = app.layout(`id:${from}`);
        const popup = app.layout(`id:${from}-tooltip`);
        expect(button).not.toBeNull();
        expect(popup).not.toBeNull();
        if (popup && button) expect(button.y - popup.y - popup.height).toBe(6);
      }

      if (steps.some((step) => step.key === "Tab")) {
        // React gives a button with keyboard focus the hover fill (:focus-visible in design-system.css).
        expectReactBox({ id: from, fill: app.viewStyle(`id:${from}`)?.backgroundColor ?? null }, { id: from, fill: theme.cssVars.light["interactive-hover"] });
        if (from !== base) await app.waitUntil(() => !app.shows(`id:${base}-tooltip`));
      } else {
        expectReactBox({ id: from, hover: app.viewStyle(`id:${from}`)?.backgroundColor ?? null }, { id: from, hover: resting.states.hover.background });
      }
      expect(probeCount(app, `${from}:onCopyLink`)).toBe(activated ? 1 : 0);
      expect(probeCount(app, `${from}:parentPress`)).toBe(0);
      expect(probeCount(app, `${from}:parentPointerDown`)).toBe(0);
    });
  }

  test("hover waits for a resting pointer and leaving dismisses the tooltip", async () => {
    const app = await openUnit(unit, { clock: {} });
    await app.hover(`id:${base}`);
    await app.wait(200);
    expect(app.shows(`id:${base}-tooltip`)).toBe(false);
    await app.waitFor(`id:${base}-tooltip`);
    await app.hover(`id:${base}-frame`);
    await app.waitUntil(() => !app.shows(`id:${base}-tooltip`));
    expect(probeCount(app, `${base}:onCopyLink`)).toBe(0);
  });

  test("a touch hold shows the hint without copying, then a tap copies once", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.touch([{ id: 1, actions: [{ type: "down", target: `id:${base}` }] }]);
    await app.wait(500);
    expect(app.shows(`id:${base}-tooltip`)).toBe(false);
    await app.waitFor(`id:${base}-tooltip`);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
    expect(probeCount(app, `${base}:onCopyLink`)).toBe(0);
    expect(probeCount(app, `${base}:parentPointerDown`)).toBe(0);
    await app.wait(1000);
    expect(app.shows(`id:${base}-tooltip`)).toBe(true);
    await app.waitUntil(() => !app.shows(`id:${base}-tooltip`));
    await app.press(`id:${base}`);
    expect(probeCount(app, `${base}:onCopyLink`)).toBe(1);
  });

  test("moving a finger before the hold threshold cancels the hint", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    await app.touch([{ id: 1, actions: [
      { type: "down", target: `id:${base}`, position: { x: 4, y: 12 } },
      { type: "move", position: { x: 20, y: 12 } },
    ] }]);
    await app.wait(700);
    expect(app.shows(`id:${base}-tooltip`)).toBe(false);
    await app.touch([{ id: 1, actions: [{ type: "up" }] }]);
  });
});
