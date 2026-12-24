import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { savedSecretsListStates } from "../../src/ui/saved-secrets-list.states";
import theme from "../../theme/themes/openchamber.theme.json";
import interactions from "../../units/saved-secrets-list/interactions.json";
import reactDark from "../../units/saved-secrets-list/react.dark.layout.json";
import reactLight from "../../units/saved-secrets-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { referenceState } from "../helpers/react-reference";

const unit = "saved-secrets-list";
const base = `${unit}-base`;
const hint = `id:${base}-hint`;
const popup = `${hint}-popup`;
const heading = "Gespeicherte Geheimnisse";
const infoLabel = "Weitere Informationen";
const baseNames = savedSecretsListStates[0].props.names;

async function openList(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { platform: "linux", colorScheme });
  await app.waitUntil(() => app.shows(`id:${base}`));
  return app;
}

async function play(app: App, scenario: string) {
  const interaction = interactions.find(({ id }) => id === `${unit}-${scenario}`);
  if (!interaction) throw new Error(`Unknown interaction: ${scenario}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press !== undefined) await app.press(`id:${step.press}`);
    if ("hover" in step && step.hover !== undefined) await app.hover(`id:${step.hover}`);
    if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor !== undefined) await app.waitUntil(() => app.shows(`id:${step.waitFor}`));
  }
}

function expectRemoval(app: App, id: string, names: string[], removed?: string) {
  for (const name of names) {
    expect(probeCount(app, `${id}:remove:${name}`)).toBe(name === removed ? 1 : 0);
  }
}

describe("SavedSecretsList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openList(scheme);
      for (const { id, props } of savedSecretsListStates) {
        const ids = [`${id}-frame`];
        if (props.names.length === 0) {
          expect(react.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(false);
          expect(app.count(`id:${id}`)).toBe(0);
        } else {
          ids.push(id, `${id}-list`, `${id}-hint`);
          props.names.forEach((_, index) => ids.push(`${id}-row-${index}`, `${id}-remove-${index}`));
        }
        for (const testID of ids) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) throw new Error(`Missing React layout for ${testID}`);
          const selector = `id:${testID}`;
          expectReactBox({ testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            testID, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's translated heading and the supplied names in order", async () => {
    const app = await openList();
    const texts = app.texts();
    expect(texts).toContain(heading);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toEqual(savedSecretsListStates.flatMap(({ props }) => props.names.length > 0 ? [heading, ...props.names] : []));
  });

  test("the list and every control expose their accessible roles and localized names", async () => {
    const app = await openList();
    for (const { id, props } of savedSecretsListStates) {
      if (props.names.length === 0) continue;
      expect(app.accessibility(`id:${id}-list`)?.role).toBe("list");
      expect(app.accessibility(`id:${id}-hint`)).toMatchObject({
        role: "button", name: infoLabel, disabled: false, expanded: false,
      });
      for (const [index, name] of props.names.entries()) {
        expect(app.accessibility(`id:${id}-remove-${index}`)).toMatchObject({
          role: "button", name: `${name} entfernen`, disabled: props.disabled,
        });
      }
    }
  });

  test("each enabled remove control passes its own name once and leaves names under caller control", async () => {
    const app = await openList();
    await play(app, "remove-click");
    for (const { id, props } of savedSecretsListStates) {
      if (props.disabled) continue;
      for (const [index, name] of props.names.entries()) {
        if (id !== base || index !== 1) await app.press(`id:${id}-remove-${index}`);
        expect(probeCount(app, `${id}:remove:${name}`)).toBe(1);
        expect(app.shows(`id:${id}-row-${index}`)).toBe(true);
      }
    }
  });

  test("disabled remove controls reject presses and Tab skips them but reaches the info hint", async () => {
    const app = await openList();
    const id = `${unit}-disabled`;
    await play(app, "disabled-skipped");
    expect(app.accessibility(`id:${id}-hint`)?.expanded).toBe(false);
    expect(app.accessibility(`id:${unit}-narrow-hint`)?.expanded).toBe(true);
    for (const [index] of baseNames.entries()) {
      const selector = `id:${id}-remove-${index}`;
      await expect(app.press(selector)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(app.viewStyle(selector)?.opacity).toBe(0.5);
    }
    expectRemoval(app, id, baseNames);
  });

  test("hover and keyboard focus show the remove control's interaction fill", async () => {
    const selector = `id:${base}-remove-0`;
    const hovered = await openList();
    await play(hovered, "remove-hovered");
    const id = `${base}-remove-0`;
    const hover = referenceState(reactLight, id, "hover");
    expect(hover).toBeTruthy();
    expectReactBox({ id, hover: hovered.viewStyle(selector)?.backgroundColor ?? null }, { id, hover });
    expectRemoval(hovered, base, baseNames);

    const focused = await openList();
    await play(focused, "remove-focused");
    // React gives a button with keyboard focus the hover fill (:focus-visible in design-system.css).
    expectReactBox({ id, fill: focused.viewStyle(selector)?.backgroundColor ?? null }, { id, fill: theme.cssVars.light["interactive-hover"] });
    await focused.waitUntil(() => !focused.shows(popup));
    expectRemoval(focused, base, baseNames);
  });

  for (const [key, index] of [["enter", 0], ["space", 1]] as const) {
    test(`${key} activates the focused remove control once`, async () => {
      const app = await openList();
      await play(app, `remove-${key}`);
      expectRemoval(app, base, baseNames, baseNames[index]);
    });
  }

  for (const trigger of ["click", "hover", "focus"]) {
    test(`the info hint opens on ${trigger}`, async () => {
      const app = await openList();
      expect(app.shows(popup)).toBe(false);
      await play(app, `hint-open-${trigger}`);
      expect(app.accessibility(hint)?.expanded).toBe(true);
      expect(app.texts()).toContain("Auf der Geheimnis-Karte eines Agenten gespeichert. Nur Befehle, die du auf dieser Karte bestätigst, erhalten sie.");
      expectRemoval(app, base, baseNames);
    });
  }

  for (const trigger of ["escape", "toggle", "enter", "space", "pointer-leave", "outside"]) {
    test(`the info hint closes on ${trigger}`, async () => {
      const app = await openList();
      await play(app, `hint-closed-${trigger}`);
      await app.waitUntil(() => !app.shows(popup));
      expect(app.accessibility(hint)?.expanded).toBe(false);
      expectRemoval(app, base, baseNames, trigger === "outside" ? baseNames[2] : undefined);
    });
  }
});
