import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { extensionWaitStripStates } from "../../src/ui/extension-wait-strip.states";
import interactions from "../../units/extension-wait-strip/interactions.json";
import reactDark from "../../units/extension-wait-strip/react.dark.layout.json";
import reactLight from "../../units/extension-wait-strip/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "extension-wait-strip";
const stopLabel = "Arrêter d'attendre";
const firstStrip = "id:extension-wait-strip-timer";

describe("ExtensionWaitStrip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(firstStrip);
      for (const { id } of extensionWaitStripStates) {
        for (const part of [id, `${id}-stop`]) {
          const selector = `id:${part}`;
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) {
            expect(app.count(selector)).toBe(0);
            continue;
          }
          expectReactBox({ id: part, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: part, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    await app.waitFor(firstStrip);
    const text = app.texts().join("");
    for (const node of reactLight.nodes) if (node.text) expect(text).toContain(node.text);
  });

  test("names waits using translated timer and script text, extension titles, and the waking wait first", async () => {
    const app = await openUnit(unit);
    await app.waitFor(firstStrip);
    const text = app.texts().join("");
    expect(text).toContain("En attente de Minuteur · 20 min · encore 14 min");
    expect(text).toContain(`En attente de Minuteur · 20 min${stopLabel}`);
    expect(text).toContain(`En attente de Minuteur${stopLabel}`);
    expect(text).toContain(`En attente de Minuteur · 20 min · réveille l'agent${stopLabel}`);
    expect(text).toContain("En attente de Script · toutes les 5 min · +2");
    expect(text).toContain(`En attente de Script${stopLabel}`);
    expect(text).toContain(`En attente de #7${stopLabel}`);
    expect(text).toContain("En attente de Vérification du déploiement (production) · Deploy Kit");
    expect(text).toContain("En attente de Vérification du déploiement · Deploy Kit · réveille l'agent · +1");
    expect(text).not.toContain("OpenChamber");
    expect(text).not.toContain("every 5 minutes");
  });

  test("a timer counts down in whole minutes and drops its remaining text when due", async () => {
    const app = await openUnit(unit, { clock: { time: 0 } });
    if (!headless(app)) return;
    await app.waitFor(firstStrip);
    expect(app.texts().join("")).toContain("encore 14 min");
    await app.clock?.runFor(60_000);
    expect(app.texts().join("")).toContain("encore 13 min");
    await app.clock?.fastForward(780_000);
    expect(app.texts().join("")).not.toContain("encore ");
    expect(app.shows(firstStrip)).toBe(true);
  });

  test("each visible strip has an enabled, named Stop button and empty strips have no control", async () => {
    const app = await openUnit(unit);
    await app.waitFor(firstStrip);
    for (const { id, waits } of extensionWaitStripStates) {
      const selector = `id:${id}-stop`;
      if (waits.length) {
        expect(app.accessibility(selector)).toMatchObject({ role: "button", name: stopLabel, disabled: false });
      } else {
        expect(app.shows(selector)).toBe(false);
      }
    }
  });

  test("hovering lists every wait in order, even while the strip shows the waking wait", async () => {
    const app = await openUnit(unit, { clock: {} });
    if (!headless(app)) return;
    await app.waitFor(firstStrip);
    await app.hover("id:extension-wait-strip-waking");
    await app.clock?.runFor(350);
    expect(app.texts()).toContain("Minuteur · 20 min\nVérification du déploiement · Deploy Kit");
    expect(probeCount(app, "stop:waking")).toBe(0);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit);
      await app.waitFor(firstStrip);
      for (const step of steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const state = extensionWaitStripStates.find((state) => state.id === from);
      expect(probeCount(app, `stop:${state?.props.sessionId}`)).toBe(1);
      if (id === "extension-wait-strip-stop-failed") {
        expect(app.shows(`id:${from}`)).toBe(true);
        expect(app.texts()).toContain("Impossible de joindre le serveur pour arrêter l'attente. Réessaie.");
      } else {
        await app.waitFor(`id:${from}`, { state: "gone" });
      }
      expect(app.shows("id:extension-wait-strip-script")).toBe(true);
    });
  }
});
