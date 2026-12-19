import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { accountBrowserStepStates } from "../../src/ui/account-browser-step.states";
import interactions from "../../units/account-browser-step/interactions.json";
import reactDark from "../../units/account-browser-step/react.dark.layout.json";
import reactLight from "../../units/account-browser-step/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHoverFill } from "../helpers/reference-a";

async function openStep(scheme: "light" | "dark" = "light") {
  const app = await openUnit("account-browser-step", { colorScheme: scheme, height: 1250 });
  await app.waitFor("id:account-browser-step-denied-retry");
  return app;
}

describe("AccountBrowserStep", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openStep(scheme);
      for (const { id, view } of accountBrowserStepStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!view || view.kind === "done") {
          expect(expected).toBeUndefined();
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openStep();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text.trim());
    expect(texts).toContain("123 456");
    expect(texts).toContain("En attente d’approbation · Expire à 13:30");
  });

  test("names each control and shows a QR image only while waiting for approval", async () => {
    const app = await openStep();
    const newCode = new Set(["denied", "enrolment_expired", "enrolment_failed"]);
    for (const { id, view } of accountBrowserStepStates) {
      if (!view || view.kind === "done") {
        expect(app.count(`id:${id}-retry`)).toBe(0);
        expect(app.count(`id:${id}-cancel`)).toBe(0);
        continue;
      }

      expect(app.accessibility(`id:${id}-cancel`)).toMatchObject({ role: "button", name: "Annuler" });
      if (view.kind === "problem") {
        expect(app.accessibility(`id:${id}-retry`)).toMatchObject({
          role: "button",
          name: newCode.has(view.reason) ? "Afficher un nouveau code" : "Réessayer",
        });
        expect(app.accessibility(`id:${id}-problem-${view.reason}`)?.role).toBe("alert");
      } else {
        expect(app.count(`id:${id}-retry`)).toBe(0);
      }
    }

    expect(app.accessibility("id:account-browser-step-qr-qr")).toMatchObject({
      role: "image",
      name: "QR code pour ajouter ce navigateur",
    });
    expect(app.count("id:account-browser-step-no-qr-qr")).toBe(0);
    expect(app.count("id:account-browser-step-qr-unavailable-qr")).toBe(0);
    expect(app.count("id:account-browser-step-qr-unavailable-code")).toBe(1);
    expect(app.count("id:account-browser-step-match-qr")).toBe(0);
    expect(app.count("id:account-browser-step-match-code")).toBe(0);
  });

  test("each tunnel-specific problem displays the message rendered by React for that reason", async () => {
    const app = await openStep();
    for (const { id, tunnel, view } of accountBrowserStepStates) {
      if (!tunnel || view?.kind !== "problem") continue;
      const alert = `${id}-problem-${view.reason}`;
      const expected = reactLight.nodes.find((node: { testID: string | null }) => node.testID === alert);
      if (!expected?.text) throw new Error(`Missing React problem text for ${alert}`);
      expect(app.accessibility(`id:${alert}`)).toMatchObject({ role: "alert", name: expected.text.trim() });
    }
  });

  test("hidden and inapplicable actions cannot be pressed", async () => {
    const app = await openStep();
    for (const name of ["working-retry", "empty-cancel", "done-cancel"]) {
      const id = `account-browser-step-${name}`;
      await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
      expect(probeCount(app, id)).toBe(0);
    }
  });

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openStep();
      const retry = `${scenario.from}-retry`;
      const cancel = `${scenario.from}-cancel`;
      let action: string | undefined;
      for (const step of scenario.steps) {
        if ("press" in step && step.press) {
          action = step.press;
          await app.press(`id:${step.press}`);
        }
        if ("key" in step && step.key) {
          if (step.key === "Enter") action = retry;
          if (step.key === "Space") action = cancel;
          await app.keyboard.press(step.key.toLowerCase());
        }
        if ("hover" in step) await expectHoverFill(app, reactLight, step.hover);
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      expect(probeCount(app, retry)).toBe(action === retry ? 1 : 0);
      expect(probeCount(app, cancel)).toBe(action === cancel ? 1 : 0);
    });
  }
});
