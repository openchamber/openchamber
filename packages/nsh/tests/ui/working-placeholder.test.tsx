import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { workingPlaceholderStates } from "../../src/ui/working-placeholder.states";
import reactDark from "../../units/working-placeholder/react.dark.layout.json";
import reactLight from "../../units/working-placeholder/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const remoteSource = "https://models.dev/logos/sharellm.svg";

describe("WorkingPlaceholder", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's visible states, height, fill, and text in ${scheme}`, async () => {
      const app = await openUnit("working-placeholder", { colorScheme: scheme });
      await app.waitFor("id:working-placeholder-thinking");
      const nodes: readonly ReferenceNode[] = react.nodes;
      const texts = app.texts();
      for (const { id, visible, logo } of workingPlaceholderStates) {
        const frame = nodes.find((node) => node.testID === `${id}-frame`);
        expectReactBox({ id: frame?.testID, height: app.layout(`id:${id}-frame`)?.height }, { id: frame?.testID, height: frame?.bounds.height });

        const expected = nodes.find((node) => node.testID === id);
        const selector = `id:${id}`;
        expect({ id, visible: Boolean(expected) }).toEqual({ id, visible });
        expect(app.count(selector)).toBe(visible ? 1 : 0);
        if (!expected) continue;

        expectReactBox({ id, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
        expect(expected.text).toBeTruthy();
        expect(texts).toContain(expected.text);
        expect(app.accessibility(selector)?.label).toBe(expected.text);

        const expectedLogo = nodes.find((node) => node.testID === `${id}-logo`);
        expect(Boolean(expectedLogo)).toBe(Boolean(logo));
        expect(app.count(`${selector}-logo`)).toBe(logo ? 1 : 0);
        if (expectedLogo) {
          expectReactBox({ id: expectedLogo?.testID, height: app.layout(`${selector}-logo`)?.height }, { id: expectedLogo?.testID, height: expectedLogo.bounds.height });
          expectReactBox({ id: `${id}-logo`, fill: app.viewStyle(`${selector}-logo`)?.backgroundColor ?? null }, {
            id: `${id}-logo`, fill: expectedLogo.background,
          });
        }
      }

      const label = (state: string) => app.accessibility(`id:working-placeholder-${state}`)?.label;
      expect(label("retry-attempt")).toBe("Nouvelle tentative (essai 2)");
      expect(label("retry-reset-today")?.startsWith("Limite réinitialisée à ")).toBe(true);
      expect(label("retry-reset-later")?.startsWith("Limite réinitialisée le ")).toBe(true);
      expect(label("retry-reset-before-target")).toBe("Nouvelle tentative");
    });
  }

  test("the configured provider icon wins over the remote image", async () => {
    const app = await openUnit("working-placeholder");
    const chip = "id:working-placeholder-custom-logo";
    await app.waitFor(`${chip}-logo`);
    await app.failImages(remoteSource);
    expect(app.count(`${chip}-logo`)).toBe(1);
    expect(app.layout(`${chip}-logo`)?.height).toBe(16);
    expect(app.accessibility(chip)?.label).toBe("Réfléchit");
    expect(app.accessibility(`${chip}-logo`)?.role).toBeFalsy();
  });

  test("a failed remote logo disappears without changing the accessible status", async () => {
    const app = await openUnit("working-placeholder", {}, { remote: "true" });
    const chip = "id:working-placeholder-remote";
    expect(app.count(`${chip}-logo`)).toBe(1);
    expect(app.accessibility(`${chip}-logo`)).toBeNull();
    expect(app.accessibility(chip)?.label).toBe("Thinking");
    await app.failImages(remoteSource);
    expect(app.count(`${chip}-logo`)).toBe(0);
    expect(app.accessibility(chip)?.label).toBe("Thinking");
  });

  test("keeps a status for 1200 ms, shows the latest queued status, and lets retries interrupt it", async () => {
    const app = await openUnit("working-placeholder", { clock: {} }, { timed: "true" });
    const chip = "id:working-placeholder-timed";
    const label = () => app.accessibility(chip)?.label;
    expect(label()).toBe("Thinking");
    await app.wait(300);
    expect(label()).toBe("Thinking");
    await app.wait(950);
    expect(label()).toBe("Waiting for permission");
    await app.wait(200);
    expect(label()).toBe("Waiting for permission");
    await app.wait(150);
    expect(label()).toBe("Retrying in 2s (attempt 2)");
    await app.wait(1100);
    expect(label()).toBe("Retrying in 1s (attempt 2)");
    await app.wait(950);
    expect(label()).toBe("Retrying (attempt 2)");
    await app.wait(300);
    expect(label()).toBe("Waiting for permission");
    await app.wait(100);
    expect(app.count(chip)).toBe(0);
    await app.wait(100);
    expect(label()).toBe("Thinking");
  });
});
