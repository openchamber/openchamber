import { describe, expect, test } from "nsh/test";

import { mobileModelButtonStates } from "../../src/ui/mobile-model-button.states";
import interactions from "../../units/mobile-model-button/interactions.json";
import reactDark from "../../units/mobile-model-button/react.dark.layout.json";
import reactLight from "../../units/mobile-model-button/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, expectHoverFill } from "../helpers/reference-a";
import { expectReactTexts } from "../helpers/react-text";

const unit = "mobile-model-button";
const base = `${unit}-base`;
const available = "Claude Sonnet";
const removed = "Claude Removed";
const long = "Claude Sonnet Extended Context Preview";
const names = [
  available,
  "Sélectionner un modèle",
  "Auto",
  removed,
  `Le modèle "${removed}" n'est plus disponible. Son fournisseur a été supprimé ou désactivé. Choisissez un autre modèle.`,
  `Cet espace n’a pas accès à ${available}`,
  `Cet espace n’a pas accès à ${removed}`,
  available,
  long,
  long,
  available,
];

describe("MobileModelButton", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      for (const { id } of mobileModelButtonStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
      }
      expectHeightsAndFills(app, react);
      await expectHoverFill(app, react, base);
    });
  }

  test("shows React's text and names each button, including the warning that takes precedence", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}`);
    expectReactTexts(app, reactLight.nodes);
    expect(mobileModelButtonStates.map(({ id }) => app.accessibility(`id:${id}`)?.name)).toEqual(names);
    for (const { id, disabled } of mobileModelButtonStates) {
      expect(app.accessibility(`id:${id}`)?.role).toBe("button");
      expect(app.enabled(`id:${id}`)).toBe(!disabled);
    }

    expect(app.accessibility(`id:${base}-icon`)).toMatchObject({ role: "image", name: "anthropic logo" });
    expect(app.count(`id:${unit}-empty-icon`)).toBe(0);
    expect(app.count(`id:${unit}-auto-icon`)).toBe(0);
    expect(app.accessibility(`id:${unit}-loading-icon`)?.role).toBe("image");
    expect(app.accessibility(`id:${unit}-space-offer-unknown-icon`)?.role).toBe("image");
    for (const state of ["unavailable", "refused", "refused-and-unavailable"]) {
      expect(app.count(`id:${unit}-${state}-icon`)).toBe(1);
      expect(app.accessibility(`id:${unit}-${state}-icon`)?.role).not.toBe("image");
    }
  });

  test("every model state, including warnings, requests the picker once per press", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}`);
    for (const { id, disabled } of mobileModelButtonStates) {
      if (disabled) continue;
      await app.press(`id:${id}`);
      await app.waitFor(`id:${id}-opened`);
      expect(probeCount(app, `${id}:onOpenModel`)).toBe(1);
    }
  });

  test("a disabled parent prevents the button from requesting the picker", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}`);
    const id = `${unit}-disabled`;
    await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${id}:onOpenModel`)).toBe(0);
    expect(app.count(`id:${id}-opened`)).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(unit);
      await app.waitFor(`id:${interaction.from}`);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const opens = interaction.steps.some((step) => "waitFor" in step && step.waitFor);
      expect(probeCount(app, `${interaction.from}:onOpenModel`)).toBe(opens ? 1 : 0);
    });
  }
});
