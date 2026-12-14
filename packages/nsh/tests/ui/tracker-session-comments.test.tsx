import { describe, expect, test } from "nsh/test";

import { trackerSessionCommentsStates } from "../../src/ui/tracker-session-comments.states";
import interactions from "../../units/tracker-session-comments/interactions.json";
import reactDark from "../../units/tracker-session-comments/react.dark.layout.json";
import reactLight from "../../units/tracker-session-comments/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const UNIT = "tracker-session-comments";
const OFF = `${UNIT}-off`;
const ERROR = `${UNIT}-error`;
const LOADING = `${UNIT}-loading`;
const INFO = `id:${OFF}-info`;
const HINT = `id:${OFF}-hint`;
const SWITCH = `id:${OFF}-switch`;
const loadError = "Impossible de charger les réglages de commentaires Bureau de suivi des demandes et interventions techniques.";
const switchLabel = "Publier les commentaires d’état de session dans";
const infoLabel = "Plus d’informations";
const hintText = "Ajoute un commentaire au ticket quand une session démarre, se termine ou échoue. Les commentaires ne sont publiés que si ce serveur a une adresse publique, afin que le lien ouvre la session pour tout le monde.";

async function openReady(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(UNIT, { colorScheme });
  await app.waitUntil(() => app.texts().includes(loadError) && app.enabled(SWITCH));
  return app;
}

describe("TrackerSessionComments", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, fill, opacity, and text (${scheme})`, async () => {
      const app = await openReady(scheme);
      for (const { id, read } of trackerSessionCommentsStates) {
        expect(react.nodes.some((node: { testID: string }) => node.testID === id)).toBe(true);
        expect(react.nodes.some((node: { testID: string }) => node.testID === `${id}-switch`)).toBe(read !== "error");
      }
      expectReferenceBoxes(app, react);
      for (const node of react.nodes) {
        if (node.text) expect(app.texts()).toContain(node.text);
      }
    });
  }

  test("reads the mounted provider's preference and names both controls in the current locale", async () => {
    const app = await openReady();
    for (const { id, props, read } of trackerSessionCommentsStates) {
      expect(probeCount(app, `${id}:get:${props.providerId}`)).toBe(1);
      const toggle = `id:${id}-switch`;
      const info = `id:${id}-info`;
      if (read === "error") {
        expect(app.count(toggle)).toBe(0);
        expect(app.count(info)).toBe(0);
      } else {
        expect(app.accessibility(toggle)).toMatchObject({
          role: "switch",
          name: `${switchLabel} ${props.provider}`,
          checked: String(read === true),
          disabled: read === "pending",
          busy: false,
        });
        expect(app.accessibility(info)).toMatchObject({
          role: "button", name: infoLabel, expanded: false, disabled: false,
        });
      }
    }
    expect(app.texts()).toContain("Commentaires de session");
    expect(app.texts()).toContain(loadError);
  });

  test("loading disables the switch without a write", async () => {
    const app = await openReady();
    await expect(app.press(`id:${LOADING}-switch`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${LOADING}:set:linear:true`)).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openReady();
      const toggle = `id:${interaction.from}-switch`;
      const scenario = interaction.id.slice(UNIT.length + 1);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }

      switch (scenario) {
        case "hint-hover":
        case "hint-focus":
        case "hint-press":
          expect(app.accessibility(INFO)?.expanded).toBe(true);
          expect(app.texts()).toContain(hintText);
          expect(probeCount(app, `${OFF}:set:linear:true`)).toBe(0);
          return;
        case "hint-escape":
        case "hint-toggle":
        case "hint-enter":
        case "hint-outside":
          await app.waitFor(HINT, { state: "gone" });
          expect(app.accessibility(INFO)?.expanded).toBe(false);
          expect(probeCount(app, `${OFF}:set:linear:true`)).toBe(0);
          if (scenario === "hint-outside") {
            expect(app.accessibility(`id:${UNIT}-rtl-switch`)?.checked).toBe("false");
            expect(probeCount(app, `${UNIT}-rtl:set:acme-tickets:false`)).toBe(1);
          }
          return;
        case "switch-focus":
          expect(app.accessibility(toggle)?.checked).toBe("false");
          expect(probeCount(app, `${OFF}:set:linear:true`)).toBe(0);
          await app.keyboard.press("space");
          expect(app.accessibility(toggle)?.checked).toBe("true");
          expect(probeCount(app, `${OFF}:set:linear:true`)).toBe(1);
          return;
        case "loading-hover":
          expect(app.accessibility(toggle)).toMatchObject({ checked: "false", disabled: true });
          expect(probeCount(app, `${LOADING}:set:linear:true`)).toBe(0);
          return;
      }

      const next = !["press-off", "saving-off", "save-failed"].includes(scenario);
      const saving = scenario === "saving-on" || scenario === "saving-off";
      const failed = scenario === "save-failed";
      const checked = failed || (next && scenario !== "save-authoritative");
      expect(probeCount(app, `${interaction.from}:set:linear:${next}`)).toBe(1);
      expect(app.accessibility(toggle)).toMatchObject({ checked: String(checked), disabled: saving, busy: false });
      if (saving) {
        await expect(app.press(toggle)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(probeCount(app, `${interaction.from}:set:linear:${!next}`)).toBe(0);
      }
      expect(probeCount(app, `${interaction.from}:save:saved`)).toBe(saving || failed ? 0 : 1);
      expect(probeCount(app, `${interaction.from}:save:error`)).toBe(failed ? 1 : 0);
    });
  }
});
