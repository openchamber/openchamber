import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { browserDeviceBarStates } from "../../src/ui/browser-device-bar.states";
import interactions from "../../units/browser-device-bar/interactions.json";
import reactDark from "../../units/browser-device-bar/react.dark.layout.json";
import reactLight from "../../units/browser-device-bar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "browser-device-bar";
const fill = `${unit}-fill`;
const initialTrigger = `${fill}-preset`;
const option = `${initialTrigger}-item-iphone-se`;
const selector = (id: string) => `id:${id}`;

async function openBar(closed = true) {
  const app = await openUnit(unit, {}, { closed: String(closed) });
  await app.waitFor(selector(fill));
  return app;
}

function expectDimensions(app: App, id: string, width: string, height: string) {
  expect(app.value(selector(`${id}-width`))).toBe(width);
  expect(app.value(selector(`${id}-height`))).toBe(height);
}

describe("BrowserDeviceBar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor(selector(`${unit}-open-preset-item-iphone-se`));
      for (const { id } of browserDeviceBarStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openBar(false);
    await app.waitFor(selector(`${unit}-open-preset-item-iphone-se`));
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("every control has its French name and accessibility role", async () => {
    const app = await openBar();
    for (const [part, role, name] of [
      ["preset", "combobox", "Préréglage d’appareil"],
      ["rotate", "button", "Pivoter"],
      ["schemes", "group", "Apparence de la page"],
      ["system", "button", "Auto"],
      ["light", "button", "Clair"],
      ["dark", "button", "Sombre"],
    ]) {
      expect(app.accessibility(selector(`${fill}-${part}`))).toMatchObject({ role, name });
    }
    for (const [part, name] of [["width", "Largeur du viewport"], ["height", "Hauteur du viewport"]]) {
      expect(app.accessibility(selector(`${fill}-${part}`))?.name).toBe(name);
      expect(app.value(selector(`${fill}-${part}`))).not.toBeNull();
    }
    expect(app.accessibility(selector(`${fill}-system`))?.pressed).toBe("true");
    expect(app.accessibility(selector(`${fill}-rotate`))?.disabled).toBe(true);
    await expect(app.press(selector(`${fill}-rotate`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${fill}:viewport`)).toBe(0);
    expectDimensions(app, fill, "", "");
    expect(app.shows(selector(`${fill}-scale`))).toBe(false);
    expect(app.texts()).toContain("67%");
  });

  for (const interaction of interactions) {
    const action = interaction.id.slice(unit.length + 1);
    test(action, async () => {
      const app = await openBar();
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("focus" in step) {
          await app.keyboard.press("tab");
          if (step.focus === `${fill}-width`) await app.keyboard.press("tab");
        }
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("type" in step) await app.type(selector(step.type), step.text);
        if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
      }

      const from = interaction.from;
      const viewportCalls = probeCount(app, `${from}:viewport`);
      const schemeCalls = probeCount(app, `${from}:scheme`);
      switch (action) {
        case "menu-press":
          expect(app.accessibility(selector(initialTrigger))?.expanded).toBe(true);
          expect(app.accessibility("role:listbox")).not.toBeNull();
          expect(app.accessibility("role:option[iPhone SE]")?.name).toBe("iPhone SE");
          expect(viewportCalls).toBe(0);
          break;
        case "menu-escape":
          expect(app.accessibility(selector(initialTrigger))?.expanded).toBe(false);
          await app.waitFor(selector(option), { state: "gone" });
          expect(viewportCalls).toBe(0);
          break;
        case "choose-device":
        case "menu-keyboard":
          expect(app.accessibility(selector(initialTrigger))?.expanded).toBe(false);
          if (action === "choose-device") expectDimensions(app, from, "390", "844");
          else expectDimensions(app, from, "375", "667");
          expect(viewportCalls).toBe(1);
          break;
        case "choose-fill":
          expectDimensions(app, from, "", "");
          expect(app.accessibility(selector(`${from}-rotate`))?.disabled).toBe(true);
          expect(app.shows(selector(`${from}-scale`))).toBe(false);
          expect(viewportCalls).toBe(1);
          break;
        case "focus-width":
          await app.keyboard.press("5");
          expectDimensions(app, from, "240", "479");
          expect(probeCount(app, `${from}:viewport`)).toBe(1);
          break;
        case "edit-width":
          expectDimensions(app, from, "240", "479");
          expect(viewportCalls).toBe(1);
          break;
        case "edit-height":
          expectDimensions(app, from, "594", "240");
          expect(viewportCalls).toBe(1);
          break;
        case "ignore-invalid-width":
          expect(app.value(selector(`${from}-height`))).toBe("");
          expect(app.accessibility(selector(`${from}-rotate`))?.disabled).toBe(true);
          expect(viewportCalls).toBe(0);
          break;
        case "rotate-preset":
          expectDimensions(app, from, "932", "430");
          expect(app.texts()).toContain("Adaptatif");
          expect(viewportCalls).toBe(1);
          break;
        case "choose-dark":
        case "choose-light":
        case "choose-system":
          expect(app.accessibility(selector(`${from}-${action.slice("choose-".length)}`))?.pressed).toBe("true");
          expect(schemeCalls).toBe(1);
          expect(viewportCalls).toBe(0);
          break;
        case "scheme-keyboard":
          expect(app.accessibility(selector(`${from}-light`))?.pressed).toBe("true");
          expect(schemeCalls).toBe(1);
          break;
        case "hover-scheme":
          expect(app.texts()).toContain("Afficher la page en mode sombre");
          expect(schemeCalls).toBe(0);
          break;
      }
    });
  }
});
