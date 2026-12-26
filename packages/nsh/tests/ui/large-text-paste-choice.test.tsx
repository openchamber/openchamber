import { matchesReactColor, reactColorSteps } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { OpenOptions } from "nsh/test";

import { largeTextPasteChoiceStates } from "../../src/ui/large-text-paste-choice.states";
import interactions from "../../units/large-text-paste-choice/interactions.json";
import reactDark from "../../units/large-text-paste-choice/react.dark.layout.json";
import reactLight from "../../units/large-text-paste-choice/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";

const UNIT = "large-text-paste-choice";
const FOCUSED = `id:${UNIT}-focused`;
const OUTSIDE = `id:${UNIT}-outside`;
const KEY_NAMES = new Map([["ArrowLeft", "left"], ["ArrowRight", "right"]]);

async function openChoice(options?: Pick<OpenOptions, "colorScheme">) {
  const app = await openUnit(UNIT, options);
  await app.waitFor(`${FOCUSED}-attach`);
  return app;
}

describe("LargeTextPasteChoice", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights and fills in ${scheme}`, async () => {
      const app = await openChoice({ colorScheme: scheme });
      expectReferenceBoxes(app, react, [`${UNIT}-focused-attach`]);
      // Chromium dithers the focus layer over the selected fill, so the capture may sit one step off the token.
      const focused = react.nodes.find((node: { testID: string }) => node.testID === `${UNIT}-focused-attach`);
      expect(app.layout(`${FOCUSED}-attach`)?.height).toBe(focused?.bounds.height);
      expect(reactColorSteps(app.viewStyle(`${FOCUSED}-attach`)?.backgroundColor, focused?.background)).toBeLessThanOrEqual(1);
    });
  }

  test("shows React's texts and names both options in a labeled group", async () => {
    const app = await openChoice();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    for (const { id, props } of largeTextPasteChoiceStates) {
      const documents = props.kind === "documents";
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "group", name: documents ? "Document Office détecté" : "Texte volumineux détecté",
      });
      expect(app.accessibility(`id:${id}-attach`)).toMatchObject({
        role: "button", name: documents ? "Joindre tel quel" : "Joindre comme fichier", disabled: false,
      });
      expect(app.accessibility(`id:${id}-inline`)).toMatchObject({
        role: "button", name: documents ? "Convertir en texte" : "Coller en ligne", disabled: false,
      });
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openChoice();
      await app.waitFor(`id:${interaction.from}`);
      const focusFill = reactLight.nodes.find((node: { testID: string }) => node.testID === `${UNIT}-focused-attach`)?.background;
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) {
          const selector = `id:${step.hover}`;
          const fill = referenceState(reactLight, step.hover, "hover");
          await app.hover(selector);
          await app.waitUntil(() => matchesReactColor(app.viewStyle(selector)?.backgroundColor, fill));
        }
        if ("key" in step && step.key) await app.keyboard.press(KEY_NAMES.get(step.key) ?? step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) {
          await app.waitFor(`id:${step.waitFor}`);
          expect(probeCount(app, step.waitFor)).toBe(1);
          expect(app.shows(`id:${interaction.from}`)).toBe(false);
        }
      }
      if (interaction.id === `${UNIT}-keyboard-focus`) {
        expect(focusFill).toBeTruthy();
        await app.waitUntil(() => matchesReactColor(app.viewStyle(`${FOCUSED}-inline`)?.backgroundColor, focusFill));
        expect(matchesReactColor(app.viewStyle(`${FOCUSED}-attach`)?.backgroundColor, focusFill)).toBe(false);
      }
      // A press takes the focus with it, which settles the choice that had it.
      if (interaction.from !== `${UNIT}-focused`) expect(app.shows(FOCUSED)).toBe(!interaction.steps.some((step) => "press" in step));
    });
  }

  test("a shortcut leaves the choice waiting; a printable key types through", async () => {
    const app = await openChoice();
    for (const shortcut of ["meta+k", "ctrl+k", "alt+k"]) await app.keyboard.press(shortcut);
    expect(app.shows(FOCUSED)).toBe(true);

    const key = headless(app) ? "space" : "a";
    await app.keyboard.press(key);
    const result = `${UNIT}-focused-result-typed-${key}`;
    await app.waitFor(`id:${result}`);
    expect(probeCount(app, result)).toBe(1);
  });

  test("returning to the window keeps the choice until focus moves elsewhere", async () => {
    const app = await openChoice();
    if (!headless(app)) return;
    await app.keyboard.press("right");
    await app.setLifecycle("inactive");
    await app.setLifecycle("active");
    expect(app.shows(FOCUSED)).toBe(true);
    await app.press(OUTSIDE);
    await app.waitFor(`${FOCUSED}-result-blur`);
    expect(probeCount(app, `${UNIT}-focused-result-blur`)).toBe(1);
  });

  test("a choice without autofocus leaves the existing focus alone", async () => {
    const app = await openChoice();
    const expected = reactLight.nodes.find((node: { testID: string }) => node.testID === `${UNIT}-focused-attach`);
    expect(expected?.background).toBeTruthy();
    await app.waitUntil(() => matchesReactColor(app.viewStyle(`${FOCUSED}-attach`)?.backgroundColor, expected?.background));
    expect(app.viewStyle(`id:${UNIT}-base-attach`)?.backgroundColor ?? null).toBeNull();
    await app.press(OUTSIDE);
    expect(app.shows(`id:${UNIT}-base`)).toBe(true);
  });

  test("an expanded composer keeps the choice inside its top edge", async () => {
    const app = await openChoice();
    const normal = app.layout(FOCUSED);
    const normalFrame = app.layout(`${FOCUSED}-frame`);
    const expanded = app.layout(`id:${UNIT}-expanded`);
    const expandedFrame = app.layout(`id:${UNIT}-expanded-frame`);
    expect(normal && normalFrame && normalFrame.y - normal.y - normal.height).toBe(8);
    expect(expanded && expandedFrame && expanded.y - expandedFrame.y).toBe(8);
  });
});
