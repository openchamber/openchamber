import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { fireworksShowDurationMs, fireworksShowFor } from "../../src/ui/fireworks/fireworks-shows";
import { fireworksContextStates } from "../../src/ui/fireworks-context.states";
import interactions from "../../units/fireworks-context/interactions.json";
import reactDark from "../../units/fireworks-context/react.dark.layout.json";
import reactLight from "../../units/fireworks-context/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = { testID: string | null; bounds: { height: number }; background: string | null; text: string | null };

const BASE = "fireworks-context-base";
const BASE_OVERLAY = `id:${BASE}-overlay`;
const BASE_TRIGGER = `id:${BASE}-trigger`;
const MERGE_DURATION = fireworksShowDurationMs(fireworksShowFor({ kind: "merge" }, null));

async function openFixture(options: Parameters<typeof openUnit>[1] = {}) {
  const app = await openUnit("fireworks-context", { clock: {}, ...options });
  await app.waitFor(BASE_TRIGGER);
  app.clock?.pause();
  return app;
}

function expectHeightAndFill(app: App, reference: readonly ReferenceNode[], id: string) {
  const expected = reference.find((node) => node.testID === id);
  if (!expected) throw new Error(`React did not capture ${id}`);
  const selector = `id:${id}`;
  expect(app.count(selector)).toBe(1);
  expectReactBox({
    id,
    height: app.layout(selector)?.height,
    fill: app.viewStyle(selector)?.backgroundColor ?? null,
  }, { id, height: expected.bounds.height, fill: expected.background });
}

const outcomes = new Map([
  ["fireworks-context-press-active", { shows: true, triggers: 1, dismissals: 0 }],
  ["fireworks-context-press-dismissed", { shows: false, triggers: 1, dismissals: 1 }],
  ["fireworks-context-keyboard-active", { shows: true, triggers: 1, dismissals: 0 }],
  ["fireworks-context-keyboard-dismissed", { shows: false, triggers: 1, dismissals: 1 }],
  ["fireworks-context-retriggered", { shows: true, triggers: 2, dismissals: 0 }],
  ["fireworks-context-hover", { shows: false, triggers: 0, dismissals: 0 }],
  ["fireworks-context-outside-pressed", { shows: false, triggers: 1, dismissals: 1 }],
]);

describe("FireworksProvider", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`children and overlays have React's height, fill and text in ${scheme}`, async () => {
      const app = await openFixture({ colorScheme: scheme });
      for (const state of fireworksContextStates) {
        expectHeightAndFill(app, react.nodes, state.id);
        if (!state.empty) {
          expectHeightAndFill(app, react.nodes, `${state.id}-trigger`);
          expectHeightAndFill(app, react.nodes, `${state.id}-dismiss`);
          for (const suffix of ["trigger", "dismiss"]) {
            const node = react.nodes.find((entry: ReferenceNode) => entry.testID === `${state.id}-${suffix}`);
            if (!node?.text) throw new Error(`React did not capture the ${state.id}-${suffix} label`);
            expect(app.texts()).toContain(node.text);
          }
        }
        const overlay = `${state.id}-overlay`;
        if (state.initialOptions) {
          expectHeightAndFill(app, react.nodes, overlay);
        } else {
          expect(react.nodes.some((node: ReferenceNode) => node.testID === overlay)).toBe(false);
          expect(app.count(`id:${overlay}`)).toBe(0);
        }
      }
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openFixture();
      expect(app.count(`id:${interaction.from}-overlay`)).toBe(0);
      for (const step of interaction.steps) {
        if ("press" in step && step.press !== undefined) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${step.waitFor}`);
      }
      const result = outcomes.get(interaction.id);
      if (!result) throw new Error(`Missing expected outcome for ${interaction.id}`);
      expect(app.count(`id:${interaction.from}-overlay`)).toBe(result.shows ? 1 : 0);
      expect(probeCount(app, `${interaction.from}-trigger`)).toBe(result.triggers);
      expect(probeCount(app, `${interaction.from}-dismiss`)).toBe(result.dismissals);
      expect(app.count("id:fireworks-context-confetti-overlay")).toBe(1);
    });
  }

  test("a merge show covers the viewport and lasts for the merge options passed by the child", async () => {
    const app = await openFixture();
    await app.press(BASE_TRIGGER);
    expect(app.layout(BASE_OVERLAY)).toMatchObject({ x: 0, y: 0, width: 1280, height: 800 });
    await app.clock?.runFor(MERGE_DURATION - 100);
    expect(app.count(BASE_OVERLAY)).toBe(1);
    await app.clock?.runFor(200);
    expect(app.count(BASE_OVERLAY)).toBe(0);
  });

  test("retriggering replaces the old timer", async () => {
    const app = await openFixture();
    await app.press(BASE_TRIGGER);
    await app.clock?.runFor(500);
    await app.press(BASE_TRIGGER);
    await app.clock?.runFor(MERGE_DURATION - 250);
    expect(app.count(BASE_OVERLAY)).toBe(1);
    await app.clock?.runFor(500);
    expect(app.count(BASE_OVERLAY)).toBe(0);
  });

  test("a themed show uses its own duration", async () => {
    const app = await openFixture();
    const ghost = "id:fireworks-context-ghost-overlay";
    await app.press("id:fireworks-context-ghost-trigger");
    const duration = fireworksShowDurationMs(fireworksShowFor({}, "halloween"));
    await app.clock?.runFor(duration - 100);
    expect(app.count(ghost)).toBe(1);
    await app.clock?.runFor(200);
    expect(app.count(ghost)).toBe(0);
  });

  test("reduced motion suppresses the overlay and keeps child controls usable", async () => {
    const app = await openFixture({ reducedMotion: true });
    await app.press(BASE_TRIGGER);
    expect(probeCount(app, `${BASE}-trigger`)).toBe(1);
    expect(app.count(BASE_OVERLAY)).toBe(0);
    expect(app.count("id:fireworks-context-confetti-overlay")).toBe(0);
    await app.press(`id:${BASE}-dismiss`);
    expect(probeCount(app, `${BASE}-dismiss`)).toBe(1);
  });

  test("children keep their names and roles; disabled child presses do nothing", async () => {
    const app = await openFixture();
    for (const state of fireworksContextStates) {
      if (state.empty) continue;
      const roles = [
        ["trigger", state.triggerKey ? "Crea un commit de merge y conserva el historial." : "Commit & sync"],
        ["dismiss", "Cerrar"],
      ];
      for (const [control, name] of roles) {
        const id = `${state.id}-${control}`;
        expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name, disabled: state.disabled === true });
        if (state.disabled) {
          await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, id)).toBe(0);
        }
      }
    }
    expect(app.count("id:fireworks-context-narrow-overlay")).toBe(0);
  });
});
