import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  contactChoiceCallId,
  contactChoiceError,
  contactChoiceRefusal,
  contactChoiceSessionId,
  contactChoiceStates,
  contactChoiceToastId,
  convertedContactChoiceGroup,
} from "../../src/ui/contact-choice.states";
import reactDark from "../../units/contact-choice/react.dark.layout.json";
import reactLight from "../../units/contact-choice/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const noAccount = "contact-choice-no-account";
const confirm = "contact-choice-confirm";
const busy = "contact-choice-busy";
const narrow = "contact-choice-narrow";
const rtl = "contact-choice-rtl";
const turnedOff = "contact-choice-turned-off";
const button = (id: string) => `id:${id}-use-link`;
const useLinkLabel = "Envoyer un lien à la place";

type ReferenceNode = { testID: string | null; bounds: { height: number }; background: string | null; text?: string | null };

function convertCount(app: App, id: string) {
  const state = contactChoiceStates.find((item) => item.id === id);
  if (!state) throw new Error(`Unknown fixture state: ${id}`);
  return probeCount(app, `${id}:convert:${contactChoiceSessionId}:${contactChoiceCallId}:${state.recipient.recipientId}`);
}

describe("ContactChoice", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height and fill in ${scheme}`, async () => {
      const app = await openUnit("contact-choice", { colorScheme: scheme });
      await app.waitFor(button(noAccount));
      for (const { id, initialBusy } of contactChoiceStates) {
        const parts = [`${id}-frame`, id, `${id}-use-link`];
        if (initialBusy) parts.push(`${id}-spinner`);
        for (const part of parts) {
          const expected = react.nodes.find((node: ReferenceNode) => node.testID === part);
          if (!expected) throw new Error(`Missing reference for ${part}`);
          const actual = app.layout(`id:${part}`);
          expectReactBox({ id: expected?.testID, height: actual?.height }, { id: expected?.testID, height: expected.bounds.height });
          expectReactBox({ id: part, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's translated warnings and names every link button", async () => {
    const app = await openUnit("contact-choice");
    await app.waitFor(button(noAccount));
    const texts = app.texts();
    const referenceTexts = reactLight.nodes.flatMap((node: ReferenceNode) => node.text ? [node.text] : []);
    expect(referenceTexts.length).toBeGreaterThan(0);
    for (const text of referenceTexts) expect(texts).toContain(text);
    expect(texts).toContain("Les clés du compte de Camille ont changé depuis ton dernier envoi. Partage plutôt un lien avec un code PIN.");
    expect(texts).toContain("Impossible d'envoyer des pages au compte de cette personne. Partage plutôt un lien avec un code PIN.");
    for (const { id, initialBusy } of contactChoiceStates) {
      expect(app.accessibility(button(id))).toMatchObject({
        role: "button", name: useLinkLabel, disabled: initialBusy === true,
      });
    }
    expect(app.accessibility("id:contact-choice-busy-spinner")?.role ?? null).toBeNull();
  });

  test("a pointer press converts the requested recipient once and forwards the returned group", async () => {
    const app = await openUnit("contact-choice");
    await app.waitFor(button(noAccount));
    await app.press(button(noAccount));
    const state = contactChoiceStates[0];
    expect(convertCount(app, noAccount)).toBe(1);
    expect(probeCount(app, `${noAccount}:onGroup:${JSON.stringify(convertedContactChoiceGroup(state.recipient))}`)).toBe(1);
    expect(convertCount(app, confirm)).toBe(0);
    expect(app.enabled(button(noAccount))).toBe(true);
  });

  for (const activation of ["press", "enter", "space"]) {
    test(`${activation} activates the choice once and disables it until the request finishes`, async () => {
      const app = await openUnit("contact-choice");
      await app.waitFor(button(noAccount));
      if (activation === "press") await app.press(button(confirm));
      else {
        await app.keyboard.press("tab");
        await app.keyboard.press("tab");
        await app.keyboard.press(activation);
      }
      await app.waitFor(`id:${confirm}-spinner`);
      expect(app.accessibility(button(confirm))).toMatchObject({ name: useLinkLabel, disabled: true });
      expect(convertCount(app, confirm)).toBe(1);
      await expect(app.press(button(confirm))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(convertCount(app, confirm)).toBe(1);
      expect(convertCount(app, noAccount)).toBe(0);
    });
  }

  test("hover and keyboard focus use the same fill", async () => {
    const app = await openUnit("contact-choice");
    await app.waitFor(button(noAccount));
    const react = reactLight.nodes.find((node: ReferenceNode) => node.testID === `${noAccount}-use-link`);
    const rest = react?.background;
    // React's keyboard focus lays the same tint over the button as hover does.
    const highlighted = react?.states?.hover?.background;
    expect(highlighted).not.toBe(rest);
    const expectFill = (fill: string | null | undefined) =>
      expectReactBox({ id: noAccount, fill: app.viewStyle(button(noAccount))?.backgroundColor ?? null }, { id: noAccount, fill });
    expectFill(rest);
    await app.keyboard.press("tab");
    expectFill(highlighted);
    await app.keyboard.press("tab");
    expectFill(rest);
    await app.hover(button(noAccount));
    expectFill(highlighted);
    expect(convertCount(app, noAccount)).toBe(0);
  });

  test("a pending choice takes no pointer press and Tab skips it", async () => {
    const app = await openUnit("contact-choice");
    await app.waitFor(button(noAccount));
    await expect(app.press(button(busy))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(convertCount(app, busy)).toBe(0);
    for (let step = 0; step < 3; step++) await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(convertCount(app, narrow)).toBe(1);
    expect(convertCount(app, busy)).toBe(0);
  });

  test("a request failure shows the translated toast and offers another attempt", async () => {
    const app = await openUnit("contact-choice");
    await app.waitFor(button(rtl));
    await app.press(button(rtl));
    await app.waitFor(`id:${contactChoiceToastId}`);
    expect(app.texts()).toContain("Impossible d’enregistrer le choix.");
    expect(app.texts()).toContain(contactChoiceError);
    expect(app.accessibility(`id:${contactChoiceToastId}-close`)).toMatchObject({ role: "button", name: "Fermer" });
    expect(app.accessibility(`id:${contactChoiceToastId}-action`)).toMatchObject({ role: "button", name: "Copy" });
    expect(convertCount(app, rtl)).toBe(1);
    expect(app.enabled(button(rtl))).toBe(true);
  });

  test("a sharing refusal forwards the error without showing a request-failure toast", async () => {
    const app = await openUnit("contact-choice");
    await app.waitFor(button(turnedOff));
    await app.press(button(turnedOff));
    expect(convertCount(app, turnedOff)).toBe(1);
    expect(probeCount(app, `${turnedOff}:onTurnedOff:${contactChoiceRefusal}`)).toBe(1);
    expect(app.count(`id:${contactChoiceToastId}`)).toBe(0);
    expect(app.enabled(button(turnedOff))).toBe(true);
  });
});
