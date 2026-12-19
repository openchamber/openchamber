import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { gitRepositoryUnreadableStateStates } from "../../src/ui/git-repository-unreadable-state.states";
import interactions from "../../units/git-repository-unreadable-state/interactions.json";
import reactDark from "../../units/git-repository-unreadable-state/react.dark.layout.json";
import reactLight from "../../units/git-repository-unreadable-state/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "git-repository-unreadable-state";
const baseRetry = `id:${unit}-base-retry`;
const disabledRetry = `id:${unit}-retrying-retry`;
const probeName = "retry:/workspace/repo";

describe("GitRepositoryUnreadableState", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(baseRetry);
      for (const { id } of gitRepositoryUnreadableStateStates) {
        for (const testID of [id, `${id}-diagnostic-frame`, `${id}-retry`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          const style = app.viewStyle(`id:${testID}`);
          expectReactBox({
            testID,
            height: app.layout(`id:${testID}`)?.height,
            fill: style?.backgroundColor ?? null,
            opacity: style?.effectiveOpacity,
          }, {
            testID,
            height: expected?.bounds.height,
            fill: expected?.background,
            opacity: expected?.effectiveOpacity,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    await app.waitFor(baseRetry);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names Retry in every state and exposes when it is disabled", async () => {
    const app = await openUnit(unit);
    await app.waitFor(baseRetry);
    for (const { id, retrying } of gitRepositoryUnreadableStateStates) {
      expect(app.accessibility(`id:${id}-retry`)).toMatchObject({
        role: "button", name: "Réessayer", disabled: retrying === true,
      });
    }
    await expect(app.press(disabledRetry)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "retry:/workspace/locked")).toBe(0);
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit);
      await app.waitFor(baseRetry);
      const idleFill = app.viewStyle(baseRetry)?.backgroundColor;
      for (const step of steps) {
        if ("press" in step) await app.press(`id:${step.press}`);
        else if ("hover" in step) await app.hover(`id:${step.hover}`);
        else await app.keyboard.press(step.key.toLowerCase());
      }

      if (id.endsWith("-focus") || id.endsWith("-hover")) {
        expect(app.viewStyle(baseRetry)?.backgroundColor).not.toBe(idleFill);
        expect(probeCount(app, probeName)).toBe(0);
        return;
      }

      expect(probeCount(app, probeName)).toBe(1);
      expect(app.accessibility(baseRetry)?.disabled).toBe(true);
      await expect(app.press(baseRetry)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, probeName)).toBe(1);

      await app.host.send(`${unit}:finish`);
      await app.waitUntil(() => app.enabled(baseRetry));
      await app.press(baseRetry);
      expect(probeCount(app, probeName)).toBe(2);
    });
  }
});
