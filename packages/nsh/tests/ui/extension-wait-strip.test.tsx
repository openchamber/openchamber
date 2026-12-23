import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { extensionWaitStripStates } from "../../src/ui/extension-wait-strip.states";
import interactions from "../../units/extension-wait-strip/interactions.json";
import reactDark from "../../units/extension-wait-strip/react.dark.layout.json";
import reactLight from "../../units/extension-wait-strip/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "extension-wait-strip";
const stopLabel = "Arrêter d'attendre";
const stopAllLabel = "Tout arrêter";
const several = "id:extension-wait-strip-multiple";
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
        expect(app.accessibility(selector)).toMatchObject({ role: "button", name: waits.length > 1 ? stopAllLabel : stopLabel, disabled: false });
      } else {
        expect(app.shows(selector)).toBe(false);
      }
    }
  });

  test("hovering the text names the wait it shows, and only that one", async () => {
    const app = await openUnit(unit, { clock: {} });
    if (!headless(app)) return;
    await app.waitFor(firstStrip);
    await app.hover("text:En attente de Minuteur · 20 min · encore 14 min");
    await app.clock?.runFor(350);
    expect(app.texts()).toContain("Minuteur · 20 min");
    expect(probeCount(app, "stop:timer")).toBe(0);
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

const openSeveral = async () => {
  const app = await openUnit(unit, { height: 1600 });
  await app.waitFor(several);
  return app;
};

describe("ExtensionWaitStrip with several waits", () => {
  test("opens a list where one wait stops and the others go on", async () => {
    const app = await openSeveral();
    expect(app.count(`${several}-list`)).toBe(0);
    await app.press(`${several}-toggle`);
    for (const index of [0, 1, 2]) expect(app.count(`${several}-stop-multiple-${index}`)).toBe(1);
    await app.press(`${several}-stop-multiple-1`);
    await app.waitFor(`${several}-stop-multiple-1`, { state: "gone" });
    expect(probeCount(app, "stop:multiple")).toBe(1);
    expect(app.count(`${several}-stop-multiple-0`)).toBe(1);
    expect(app.count(`${several}-stop-multiple-2`)).toBe(1);
  });

  test("keeps the rows in place under the pointer after a stop", async () => {
    const app = await openSeveral();
    await app.press(`${several}-toggle`);
    await app.hover(`${several}-stop-multiple-0`);
    const before = app.layout(`${several}-stop-multiple-2`)?.y;
    await app.press(`${several}-stop-multiple-0`);
    await app.waitFor(`${several}-stop-multiple-0`, { state: "gone" });
    expect(app.layout(`${several}-stop-multiple-2`)?.y).toBe(before);
  });

  test("Stop all ends every wait", async () => {
    const app = await openSeveral();
    expect(app.accessibility(`${several}-stop`)?.name).toBe("Tout arrêter");
    await app.press(`${several}-stop`);
    await app.waitFor(several, { state: "gone" });
  });
});
