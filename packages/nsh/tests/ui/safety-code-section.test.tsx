import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { safetyCodeFeedbackId, safetyCodeSectionStates } from "../../src/ui/safety-code-section.states";
import interactions from "../../units/safety-code-section/interactions.json";
import reactDark from "../../units/safety-code-section/react.dark.layout.json";
import reactLight from "../../units/safety-code-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "safety-code-section";
const baseCopy = "id:safety-code-section-base-copy";
const feedback = `id:${safetyCodeFeedbackId}`;
const copied = "Code copié";
const copyFailed = "Impossible de copier dans le presse-papiers.";

describe("SafetyCodeSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { platform: "linux", colorScheme: scheme });
      await app.waitFor(baseCopy);
      for (const { id, props, qr } of safetyCodeSectionStates) {
        const ids = [`${id}-frame`, id, `${id}-description`, `${id}-copy`, `${id}-copy-icon`];
        if (props.code) ids.push(`${id}-code`);
        if (qr === "ready") ids.push(`${id}-qr`);
        else {
          expect(app.count(`id:${id}-qr`)).toBe(0);
          expect(react.nodes.some((node: { testID: string | null }) => node.testID === `${id}-qr`)).toBe(false);
        }
        for (const testID of ids) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          if (!expected) throw new Error(`React layout is missing ${testID}`);
          const selector = `id:${testID}`;
          const layout = app.layout(selector);
          if (!layout) throw new Error(`NSH layout is missing ${testID}`);
          expectReactBox({ id: expected?.testID, height: layout.height }, { id: expected?.testID, height: expected.bounds.height });
          expectReactBox({ id: testID, fill: app.viewStyle(selector)?.backgroundColor ?? null }, { id: testID, fill: expected.background });
        }
      }
    });
  }

  test("shows React's translated text and names every copy button and QR image", async () => {
    const app = await openUnit(unit, { platform: "linux" });
    await app.waitFor(baseCopy);
    const texts = app.texts();
    expect(texts).toContain("Votre code de sécurité");
    for (const node of reactLight.nodes) {
      if (node.text) expect(texts).toContain(node.text);
    }
    for (const { id, qr } of safetyCodeSectionStates) {
      expect(app.accessibility(`id:${id}-copy`)).toMatchObject({
        role: "button", name: "Copier le code", disabled: false,
      });
      if (qr === "ready") {
        expect(app.accessibility(`id:${id}-qr`)).toMatchObject({
          role: "image", name: "QR de votre code de sécurité",
        });
      }
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const state = safetyCodeSectionStates.find((candidate) => candidate.id === from);
      if (!state) throw new Error(`Interaction ${id} starts from an unknown state`);
      const app = await openUnit(unit, { platform: "linux", clock: {} });
      await app.waitFor(baseCopy);
      const restFill = app.viewStyle(baseCopy)?.backgroundColor;
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const activates = steps.some((step) => "waitFor" in step && Boolean(step.waitFor));
      for (const { id: stateId, props } of safetyCodeSectionStates) {
        expect(probeCount(app, `copy:${stateId}:${props.code}`)).toBe(activates && stateId === from ? 1 : 0);
      }
      if (!activates) {
        expect(app.count(feedback)).toBe(0);
        if (id === "copy-hover") expect(app.viewStyle(baseCopy)?.backgroundColor).not.toBe(restFill);
        return;
      }
      const message = state.copyFails ? copyFailed : copied;
      expect(app.texts()).toContain(message);
      expect(app.texts()).not.toContain(state.copyFails ? copied : copyFailed);
      if (state.copyFails) expect(app.clipboard()).toBeNull();
      else expect(app.clipboard() ?? "").toBe(state.props.code);
      expect(app.accessibility(`${feedback}-close`)).toMatchObject({ role: "button", name: "Fermer" });
      if (state.copyFails) {
        expect(app.accessibility(`${feedback}-action`)).toMatchObject({ role: "button", name: "Copy" });
      }
      await app.clock?.runFor(5000);
      expect(app.count(feedback)).toBe(0);
    });
  }
});
