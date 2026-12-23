import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  desktopAutoUpdateRowErrorID,
  desktopAutoUpdateRowStates,
} from "../../src/ui/desktop-auto-update-row.states";
import interactions from "../../units/desktop-auto-update-row/interactions.json";
import reactDark from "../../units/desktop-auto-update-row/react.dark.layout.json";
import reactLight from "../../units/desktop-auto-update-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { referenceState } from "../helpers/react-reference";

const unit = "desktop-auto-update-row";
const label = "Mises à jour automatiques";
const errorMessage = "Impossible d’enregistrer le paramètre de mises à jour automatiques.";

function isVisible({ enabled, autoUpdate }: (typeof desktopAutoUpdateRowStates)[number]["props"]) {
  return enabled && autoUpdate != null;
}

async function openRow(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitUntil(() => app.accessibility(`id:${unit}-off`)?.name === label);
  return app;
}

async function play(app: App, scenario: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${scenario}`);
  if (!interaction) throw new Error(`Unknown interaction: ${scenario}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("key" in step) await app.keyboard.press(step.key.toLowerCase());
    else if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
  return interaction.from;
}

function expectSave(app: App, id: string, next: boolean) {
  expect(probeCount(app, `${id}:update:${next}`)).toBe(1);
  expect(probeCount(app, `${id}:update:${!next}`)).toBe(0);
  expect(probeCount(app, `${id}:onEnabled`)).toBe(next ? 1 : 0);
  expect(app.accessibility(`id:${id}`)?.checked).toBe(String(next));
}

describe("DesktopAutoUpdateRow", () => {
  test("only a supported, loaded desktop setting exposes a named switch", async () => {
    const app = await openRow();
    for (const { id, props } of desktopAutoUpdateRowStates) {
      if (!isVisible(props)) {
        expect(app.accessibility(`id:${id}`)).toBeNull();
        await expect(app.press(`id:${id}`)).rejects.toThrow();
        expect(probeCount(app, `${id}:update:true`)).toBe(0);
        expect(probeCount(app, `${id}:update:false`)).toBe(0);
        expect(probeCount(app, `${id}:onEnabled`)).toBe(0);
        continue;
      }
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "switch",
        name: label,
        checked: String(props.autoUpdate),
      });
      expect(app.enabled(`id:${id}`)).toBe(true);
    }
  });

  for (const [scenario, next] of [
    ["pointer-enables", true],
    ["pointer-disables", false],
    ["space-enables", true],
    ["enter-disables", false],
  ] as const) {
    test(`${scenario} saves the requested value once`, async () => {
      const app = await openRow();
      const id = await play(app, scenario);
      expectSave(app, id, next);
    });
  }

  test("hover keeps the off fill and neither hover nor keyboard focus saves", async () => {
    const app = await openRow();
    const off = `id:${unit}-off`;
    await play(app, "hovered");
    expectReactBox({ id: `${unit}-off`, hover: app.viewStyle(off)?.backgroundColor ?? null }, {
      id: `${unit}-off`, hover: referenceState(reactLight, `${unit}-off`, "hover"),
    });
    await play(app, "keyboard-focus");
    expect(app.accessibility(off)?.checked).toBe("false");
    expect(probeCount(app, `${unit}-off:update:true`)).toBe(0);
    expect(probeCount(app, `${unit}-off:onEnabled`)).toBe(0);
  });

  test("failed enable restores the switch, reports the error and skips onEnabled", async () => {
    const app = await openRow();
    const id = await play(app, "failed-save");
    expect(probeCount(app, `${id}:update:true`)).toBe(1);
    expect(probeCount(app, `${id}:update:false`)).toBe(0);
    expect(probeCount(app, `${id}:onEnabled`)).toBe(0);
    expect(app.accessibility(`id:${id}`)?.checked).toBe("false");
    expect(app.texts()).toContain(errorMessage);
    expect(app.accessibility(`id:${desktopAutoUpdateRowErrorID}-action`)).toMatchObject({ role: "button", name: "Copy" });
    expect(app.accessibility(`id:${desktopAutoUpdateRowErrorID}-close`)).toMatchObject({ role: "button", name: "Fermer" });
  });

  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openRow(scheme);
      for (const { id, props } of desktopAutoUpdateRowStates) {
        for (const testID of [id, `${id}-thumb`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          expect({ testID, reference: Boolean(expected) }).toEqual({ testID, reference: isVisible(props) });
          expect(app.count(`id:${testID}`)).toBe(isVisible(props) ? 1 : 0);
          if (!expected) continue;
          expectReactBox({ testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null }, {
            testID, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openRow();
    const texts = app.texts();
    const referenceTexts = reactLight.nodes.flatMap((node: { text?: string | null }) => node.text ? [node.text] : []);
    expect(referenceTexts).toContain(label);
    expect(texts).toContain("Télécharger les mises à jour en arrière-plan et les installer à la fermeture.");
    for (const text of referenceTexts) expect(texts).toContain(text);
  });
});
