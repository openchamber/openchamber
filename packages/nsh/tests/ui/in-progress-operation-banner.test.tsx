import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

import { inProgressOperationBannerStates } from "../../src/ui/in-progress-operation-banner.states";
import interactions from "../../units/in-progress-operation-banner/interactions.json";
import reactDark from "../../units/in-progress-operation-banner/react.dark.layout.json";
import reactLight from "../../units/in-progress-operation-banner/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "in-progress-operation-banner";
const base = `${unit}-base`;
const oneConflict = `${unit}-one-conflict`;
const controls = {
  abort: { label: "Avorter", handler: "onAbort" },
  continue: { label: "Continuer", handler: "onContinue" },
  resolve: { label: "Résoudre avec l'IA", handler: "onResolveWithAI" },
};

async function openBanner(options: Omit<OpenOptions, "host"> = {}) {
  const app = await openUnit(unit, options);
  await app.waitFor(`id:${base}`);
  return app;
}

async function play(app: App, id: string) {
  const interaction = interactions.find((item) => item.id === `${unit}-${id}`);
  if (!interaction) throw new Error(`Unknown banner interaction: ${id}`);
  const steps: readonly { press?: string; hover?: string; key?: string; waitFor?: string }[] = interaction.steps;
  for (const step of steps) {
    if (step.press) await app.press(`id:${step.press}`);
    else if (step.hover) await app.hover(`id:${step.hover}`);
    else if (step.key) await app.keyboard.press(step.key.toLowerCase());
    else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

async function expectDisabled(app: App, id: string, action: keyof typeof controls, calls = 0) {
  const selector = `id:${id}-${action}`;
  expect(app.accessibility(selector)?.disabled).toBe(true);
  await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
  expect(probeCount(app, `${id}:${controls[action].handler}`)).toBe(calls);
}

describe("InProgressOperationBanner", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openBanner({ colorScheme: scheme });
      for (const { id } of inProgressOperationBannerStates) {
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
    const app = await openBanner();
    const texts = app.texts().map((text) => text.trim());
    for (const node of reactLight.nodes) if (node.text?.trim()) expect(texts).toContain(node.text.trim());
  });

  test("exposes only the available actions as buttons with their localized names", async () => {
    const app = await openBanner();
    for (const { id, props, resolveWithAI } of inProgressOperationBannerStates) {
      const active = Boolean(props.mergeInProgress?.head || props.rebaseInProgress?.headName || props.rebaseInProgress?.onto);
      const conflicts = (props.conflictCount ?? 0) > 0;
      for (const [action, { label }] of Object.entries(controls)) {
        const node = app.accessibility(`id:${id}-${action}`);
        const shown = active && (action === "abort" || (conflicts ? action === "resolve" && resolveWithAI : action === "continue"));
        if (shown) {
          expect(node).toMatchObject({ role: "button", name: label });
          expect(app.enabled(`id:${id}-${action}`)).toBe(!props.isLoading);
        } else expect(node).toBeNull();
      }
    }
  });

  for (const [interaction, action] of [
    ["continuing", "continue"],
    ["aborting", "abort"],
    ["keyboard-continue", "continue"],
    ["keyboard-abort", "abort"],
  ] as const) {
    test(`${interaction} calls its handler once and locks both controls while pending`, async () => {
      const app = await openBanner();
      await play(app, interaction);
      expect(probeCount(app, `${base}:${controls[action].handler}`)).toBe(1);
      await expectDisabled(app, base, "abort", action === "abort" ? 1 : 0);
      await expectDisabled(app, base, "continue", action === "continue" ? 1 : 0);
    });
  }

  test("a settled operation unlocks both controls", async () => {
    const app = await openBanner();
    const id = `${unit}-onto-only`;
    await app.press(`id:${id}-continue`);
    await app.waitUntil(() => app.enabled(`id:${id}-abort`) && app.enabled(`id:${id}-continue`));
    expect(probeCount(app, `${id}:onContinue`)).toBe(1);
    await app.press(`id:${id}-abort`);
    expect(probeCount(app, `${id}:onAbort`)).toBe(1);
  });

  test("Resolve with AI calls only the agent handler", async () => {
    const app = await openBanner();
    await app.press(`id:${oneConflict}-resolve`);
    expect(probeCount(app, `${oneConflict}:onResolveWithAI`)).toBe(1);
    expect(probeCount(app, `${oneConflict}:onAbort`)).toBe(0);
    expect(probeCount(app, `${oneConflict}:onContinue`)).toBe(0);
  });

  test("external loading disables all actions without starting an operation", async () => {
    const app = await openBanner();
    await expectDisabled(app, `${unit}-loading`, "abort");
    await expectDisabled(app, `${unit}-loading`, "continue");
    await expectDisabled(app, `${unit}-loading-conflicts`, "abort");
    await expectDisabled(app, `${unit}-loading-conflicts`, "resolve");
    expect(app.count(`id:${unit}-loading-abort-pending`)).toBe(0);
    expect(app.count(`id:${unit}-loading-continue-pending`)).toBe(0);
  });

  for (const [action, id] of [["abort", base], ["continue", base], ["resolve", oneConflict]] as const) {
    test(`hover describes ${action} without activating it`, async () => {
      const app = await openBanner({ platform: "linux", clock: {} });
      await play(app, `${action}-tooltip`);
      expect(app.shows(`id:${id}-${action}-tooltip`)).toBe(true);
      expect(probeCount(app, `${id}:${controls[action].handler}`)).toBe(0);
    });
  }

  test("touch long press describes Abort without running it and the tooltip closes", async () => {
    const app = await openBanner({ platform: "ios", clock: {} });
    const tooltip = `id:${base}-abort-tooltip`;
    await app.longPress(`id:${base}-abort-trigger`);
    await app.waitFor(tooltip);
    expect(probeCount(app, `${base}:onAbort`)).toBe(0);
    await app.waitFor(tooltip, { state: "gone" });
  });

  test("the narrow frame wraps the controls below the hint and RTL reverses their order", async () => {
    const app = await openBanner();
    const hint = app.layout(`id:${unit}-narrow-hint`)!;
    expect(app.layout(`id:${unit}-narrow-abort`)!.y).toBeGreaterThan(hint.y);
    expect(app.layout(`id:${unit}-rtl-abort`)!.x).toBeGreaterThan(app.layout(`id:${unit}-rtl-resolve`)!.x);
  });
});
