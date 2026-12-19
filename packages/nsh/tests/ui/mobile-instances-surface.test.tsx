import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { mobileInstancesSurfaceStates } from "../../src/ui/mobile-instances-surface.states";
import reactDark from "../../units/mobile-instances-surface/react.dark.layout.json";
import reactLight from "../../units/mobile-instances-surface/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const firstRunDescription = "Verbinde dich mit OpenChamber auf deinem Computer.";
const manual = "Verbindung über Adresse";
const save = "Maschine speichern";

describe("MobileInstancesSurface", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-instances-surface", { colorScheme: scheme });
      await app.waitUntil(() => app.shows(`text:${manual}`));
      for (const { id } of mobileInstancesSurfaceStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React frame: ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("mobile-instances-surface");
    await app.waitUntil(() => app.shows(`text:${manual}`));
    const texts = app.texts();
    expect(texts).toContain(firstRunDescription);
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the manual form offers Save machine in instances mode and Escape closes it without connecting or deleting", async () => {
    const state = mobileInstancesSurfaceStates[0].id;
    const app = await openUnit("mobile-instances-surface", {}, { state });
    const manualAction = `text:${manual}`;
    const saveAction = `label:${save}`;
    await app.waitUntil(() => app.shows(manualAction));
    expect(app.shows(`text:${save}`)).toBe(false);
    await app.press(manualAction);
    await app.waitUntil(() => app.shows(`text:${save}`));
    expect(app.accessibility(saveAction)).toMatchObject({ role: "button", name: save, disabled: false });
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(`text:${save}`));
    expect(probeCount(app, `${state}:onConnect`)).toBe(0);
    expect(probeCount(app, `${state}:onActiveConnectionDeleted`)).toBe(0);
  });
});
