import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { guestModelPickerStates } from "../../src/ui/guest-model-picker.states";
import reactDark from "../../units/guest-model-picker/react.dark.layout.json";
import reactLight from "../../units/guest-model-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const PARTS = ["", "-title", "-guest", "-state"];
const open = (state: string) => openUnit("guest-model-picker", {}, { state });

describe("GuestModelPicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default state is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("guest-model-picker", { colorScheme: scheme });
      for (const part of PARTS) {
        const id = `guest-picker-ready${part}`;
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
    const app = await openUnit("guest-model-picker");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("every state titles the picker and names the guest that asked", async () => {
    for (const state of guestModelPickerStates) {
      const app = await open(state.id);
      await app.waitFor(`id:${state.id}-title`);
      expect(app.texts()).toContain(t("settings.agents.modelSelector.title"));
      expect(app.texts()).toContain("workflow");
    }
  });

  test("says loading while the frame folder's catalog has not arrived, unavailable once its load failed, and lists nothing", async () => {
    const loading = await open("guest-picker-loading");
    expect(loading.texts()).toContain(t("common.loading"));
    expect(loading.count("id:guest-picker-loading-list")).toBe(0);
    const unavailable = await open("guest-picker-unavailable");
    expect(unavailable.texts()).toContain(t("common.unavailable"));
    expect(unavailable.count("id:guest-picker-unavailable-list")).toBe(0);
  });

  test("a ready picker lists the app's models", async () => {
    const app = await open("guest-picker-ready");
    expect(app.count("id:guest-picker-ready-list")).toBe(1);
    expect(app.count("id:guest-picker-ready-state")).toBe(0);
  });

  test("Escape closes the picker as cancelled, once", async () => {
    const app = await open("guest-picker-ready");
    await app.keyboard.press("escape");
    expect(probeCount(app, "guest-picker-ready-cancel")).toBe(1);
    expect(probeCount(app, "guest-picker-ready-pick")).toBe(0);
  });
});
