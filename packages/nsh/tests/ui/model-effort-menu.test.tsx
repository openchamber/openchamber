import { isolateInsertedText } from "@/lib/i18n/textDirection";
import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { effortMenuHasTrigger, modelEffortMenuStates } from "../../src/ui/model-effort-menu.states";
import interactions from "../../units/model-effort-menu/interactions.json";
import reactDark from "../../units/model-effort-menu/react.dark.layout.json";
import reactLight from "../../units/model-effort-menu/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { openUnit, probeCount } from "../helpers/open-unit";

type InteractionStep = { press: string } | { hover: string } | { waitFor: string } | { key: string };

const keys = new Map([["Tab", "tab"], ["Enter", "enter"], ["ArrowDown", "down"], ["Escape", "escape"]]);
const option = (id: string, index: number) => `id:${id}-option-${index}`;
const aria = (label: string) => `Thinking effort: ${label}`;
const closed = (app: App, id: string) => app.waitUntil(() => !app.shows(option(id, 0)));
const picked = async (app: App, id: string, value: string, label: string) => {
  await closed(app, id);
  expect(probeCount(app, `${id}:onChange`)).toBe(1);
  expect(probeCount(app, `${id}:onChange:${value}`)).toBe(1);
  expect(app.accessibility(`id:${id}`)?.name).toBe(aria(label));
};

async function play(app: App, steps: readonly InteractionStep[]) {
  for (const step of steps) {
    if ("press" in step) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("waitFor" in step) await app.waitFor(`id:${step.waitFor}`);
    else await app.keyboard.press(keys.get(step.key) ?? step.key);
  }
}

type Outcome = (app: App, id: string) => void | Promise<void>;

const outcomes = {
  "model-effort-menu-open-by-press": (app, id) => {
    expect(app.accessibility(`id:${id}`)?.expanded).toBe(true);
    for (const [index, name] of ["Default", "low", "high"].entries()) {
      expect(app.accessibility(option(id, index))).toMatchObject({ role: "menuitem", name });
    }
    expect(app.shows(`id:${id}-check-0`)).toBe(true);
    expect(probeCount(app, `${id}:onChange`)).toBe(0);
  },
  "model-effort-menu-pick-high": (app, id) => picked(app, id, "high", "high"),
  "model-effort-menu-reset-default": (app, id) => picked(app, id, "default", "Default"),
  "model-effort-menu-focused": (app, id) => {
    expect(app.accessibility(`id:${id}`)?.expanded ?? false).toBe(false);
    const trigger = reactLight.nodes.find((node: { testID: string | null }) => node.testID === id);
    if (!trigger?.states?.hover?.background) throw new Error(`Missing React trigger hover fill for ${id}`);
    expectReactBox({ id, hover: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, hover: trigger.states.hover.background });
  },
  "model-effort-menu-keyboard-pick": (app, id) => picked(app, id, "low", "low"),
  "model-effort-menu-control-navigation": (app, id) => picked(app, id, "low", "low"),
  "model-effort-menu-disabled-keyboard": (app, id) => {
    expect(app.accessibility(`id:${id}`)).toMatchObject({ disabled: true, expanded: false });
    expect(app.shows(option(id, 0))).toBe(false);
    expect(probeCount(app, `${id}:onChange`)).toBe(0);
  },
  "model-effort-menu-keyboard-dismiss": async (app, id) => {
    await closed(app, id);
    expect(probeCount(app, `${id}:onChange`)).toBe(0);
    await app.keyboard.press("enter");
    await app.waitFor(option(id, 0));
  },
  "model-effort-menu-hover-tooltip": (app, id) => {
    expect(app.texts()).toContain("Override the model's thinking effort");
    expect(app.shows(option(id, 0))).toBe(false);
  },
  "model-effort-menu-tooltip-then-menu": async (app, id) => {
    await app.waitUntil(() => !app.shows(`id:${id}-tooltip`));
    expect(app.shows(option(id, 0))).toBe(true);
    expect(probeCount(app, `${id}:onChange`)).toBe(0);
  },
  "model-effort-menu-open-rtl": (app, id) => {
    const label = modelEffortMenuStates.find((state) => state.id === id)?.props.variant;
    expect(app.accessibility(option(id, 1))?.name).toBe(label);
    expect(app.accessibility(option(id, 0))?.name).toBe("افتراضي");
    const trigger = app.layout(`id:${id}`);
    const firstOption = app.layout(option(id, 0));
    if (!trigger || !firstOption) throw new Error("The trigger and the first option must be visible");
    expect(Math.abs(trigger.x + trigger.width - firstOption.x - firstOption.width - 4)).toBeLessThanOrEqual(1);
  },
  "model-effort-menu-open-stale": (app, id) => {
    expect(app.accessibility(`id:${id}`)?.name).toBe(aria("medium"));
    for (const index of [0, 1, 2]) expect(app.shows(`id:${id}-check-${index}`)).toBe(false);
  },
} satisfies Record<string, Outcome>;

const interactionOutcomes = new Map<string, Outcome>(Object.entries(outcomes));

describe("ModelEffortMenu", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("model-effort-menu", { colorScheme: scheme });
      await app.waitFor("id:model-effort-menu-open-option-0");
      const expectedIDs = new Set(react.nodes.map((node: { testID: string | null }) => node.testID));
      for (const state of modelEffortMenuStates) {
        const frame = `${state.id}-frame`;
        const visible = effortMenuHasTrigger(state);
        expect(expectedIDs.has(frame)).toBe(true);
        expect(app.count(`id:${frame}`)).toBe(visible ? 1 : 0);
        expect(expectedIDs.has(state.id)).toBe(visible);
        expect(app.count(`id:${state.id}`)).toBe(visible ? 1 : 0);
      }
      for (const part of ["option-0", "option-1", "option-2", "check-2"]) {
        const id = `model-effort-menu-open-${part}`;
        expect(expectedIDs.has(id)).toBe(true);
        expect(app.count(`id:${id}`)).toBe(1);
      }
      for (const expected of react.nodes) {
        const id = expected.testID;
        if (isEmptyInBoth(app, id, expected)) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("model-effort-menu");
    await app.waitFor("id:model-effort-menu-open-option-0");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("populates the pre-opened menu and marks the explicit selection", async () => {
    const id = "model-effort-menu-open";
    const app = await openUnit("model-effort-menu", {}, { state: id });
    await app.waitFor(`id:${id}-check-2`);
    expect(app.shows(`id:${id}-check-0`)).toBe(false);
    expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: aria("high"), expanded: true });
  });

  test("shows accessible buttons with the full label and hides models with no choices", async () => {
    const app = await openUnit("model-effort-menu");
    for (const state of modelEffortMenuStates) {
      const { id, props } = state;
      if (!effortMenuHasTrigger(state)) {
        expect(app.shows(`id:${id}`)).toBe(false);
        continue;
      }
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "button", name: aria(isolateInsertedText(props.variant ?? "Default", false)) });
    }
  });

  for (const { id } of modelEffortMenuStates.filter(({ props }) => props.disabled)) {
    test(`${id} does not open when pressed`, async () => {
      const app = await openUnit("model-effort-menu", {}, { state: id });
      expect(app.accessibility(`id:${id}`)?.disabled).toBe(true);
      await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.shows(option(id, 0))).toBe(false);
      expect(probeCount(app, `${id}:onChange`)).toBe(0);
    });
  }

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const outcome = interactionOutcomes.get(id);
      if (!outcome) throw new Error(`Missing interaction outcome: ${id}`);
      const app = await openUnit("model-effort-menu", {}, { state: from });
      await app.waitFor(`id:${from}`);
      await play(app, steps);
      await outcome(app, from);
    });
  }
});
