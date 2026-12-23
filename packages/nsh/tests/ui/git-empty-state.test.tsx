import { describe, expect, test } from "nsh/test";

import { gitEmptyStateStates } from "../../src/ui/git-empty-state.states";
import interactions from "../../units/git-empty-state/interactions.json";
import reactDark from "../../units/git-empty-state/react.dark.layout.json";
import reactLight from "../../units/git-empty-state/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";

const base = "git-empty-state-base";
const stashes = `${base}-stashes`;
const label = "التخزين المؤقت (stash)";

describe("GitEmptyState", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`shows React's heights, fills and text in the ${scheme} theme`, async () => {
      const app = await openUnit("git-empty-state", { colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      expectHeightsAndFills(app, react);
      const texts = app.texts();
      for (const node of react.nodes) {
        if (node.text) expect(texts).toContain(node.text);
      }
    });

    for (const { id, from, steps } of interactions) {
      test(`${id} in the ${scheme} theme`, async () => {
        const app = await openUnit("git-empty-state", { colorScheme: scheme });
        await app.waitFor(`id:${from}`);
        const button = react.nodes.find((node: { testID: string }) => node.testID === stashes);
        for (const step of steps) {
          if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
          if ("press" in step && step.press) await app.press(`id:${step.press}`);
          if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
          if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        }
        const activated = steps.some((step) => "waitFor" in step && Boolean(step.waitFor));
        expect(probeCount(app, `${from}:onOpenStashes`)).toBe(activated ? 1 : 0);
        expect(probeCount(app, "git-empty-state-rtl:onOpenStashes")).toBe(0);
        if (!activated) {
          expectReactBox({ id: stashes, hover: app.viewStyle(`id:${stashes}`)?.backgroundColor ?? null }, {
            id: stashes, hover: button?.states?.hover?.background,
          });
        }
      });
    }
  }

  test("the stashes action is named and available only when supplied", async () => {
    const app = await openUnit("git-empty-state");
    await app.waitFor(`id:${base}`);
    for (const { id, props } of gitEmptyStateStates) {
      const selector = `id:${id}-stashes`;
      if (props.onOpenStashes) {
        expect(app.accessibility(selector)).toMatchObject({ role: "button", name: label });
        expect(app.enabled(selector)).toBe(true);
      } else {
        expect(app.count(selector)).toBe(0);
        expect(probeCount(app, `${id}:onOpenStashes`)).toBe(0);
      }
      expect(app.accessibility(`id:${id}-icon`)).toBeNull();
    }
    await app.press("id:git-empty-state-rtl-stashes");
    expect(probeCount(app, "git-empty-state-rtl:onOpenStashes")).toBe(1);
    expect(probeCount(app, `${base}:onOpenStashes`)).toBe(0);
  });

  test("shows the supplied clean line in place of the translated fallback", async () => {
    const description = "لا شيء للإيداع. لنستمتع بالهدوء ما دام.";
    const app = await openUnit("git-empty-state", {}, { customLine: "true" });
    await app.waitFor(`id:${base}`);
    expect(app.accessibility(`id:${base}-description`)?.name).toBe(description);
    expect(app.texts()).not.toContain("تم إيداع كل التغييرات");
  });
});
