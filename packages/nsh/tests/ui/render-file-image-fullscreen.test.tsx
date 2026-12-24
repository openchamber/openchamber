import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/render-file-image-fullscreen/react.dark.layout.json";
import reactLight from "../../units/render-file-image-fullscreen/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "render-file-image-fullscreen";
const open = (state: string) => openUnit(unit, state === "narrow" ? { width: 320 } : {}, { state });
const dialog = "id:image-fullscreen";

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`fullscreen fills the same bounds and surface as React, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    const node = reference.nodes.find((item: { testID: string | null }) => item.testID === "image-fullscreen");
    expect(node).toBeDefined();
    expect(app.layout(dialog)?.width).toBe(node?.bounds.width);
    expectReactBox({ id: node?.testID, height: app.layout(dialog)?.height }, { id: node?.testID, height: node?.bounds.height });
    expectReactBox({ id: "image-fullscreen", fill: app.viewStyle("id:image-fullscreen-surface")?.backgroundColor ?? null }, {
      id: "image-fullscreen", fill: node?.background,
    });
  });
}

describe("renderFileImageFullscreen", () => {
  test("the dialog is named for the selected picture and shows the real preview", async () => {
    const app = await open("ready");
    expect(app.accessibility(dialog)?.role).toBe("dialog");
    expect(app.accessibility(dialog)?.label).toBe("mountain.png");
    expect(app.count("id:image-fullscreen-ready")).toBe(1);
  });

  test("the loading state keeps the file name and exit available", async () => {
    const app = await open("loading");
    expect(app.count("id:image-fullscreen-ready")).toBe(0);
    expect(app.count("id:image-fullscreen-loading")).toBe(1);
    expect(app.texts()).toContain("mountain.png");
    const exit = "id:image-fullscreen-exit";
    expect(app.accessibility(exit)?.label).toBe("Exit fullscreen");
    expect(app.enabled(exit)).toBe(true);
    await app.press(exit);
    expect(probeCount(app, "fullscreen:false")).toBe(1);
    expect(app.count(dialog)).toBe(0);
  });

  for (const state of ["error", "error-while-loading"]) {
    test(`${state} keeps the file error visible`, async () => {
      const app = await open(state);
      expect(app.count("id:image-fullscreen-error")).toBe(1);
      expect(app.texts()).toContain("The file was removed");
      expect(app.count("id:image-fullscreen-loading")).toBe(0);
    });
  }

  test("without a selection the dialog name and Exit remain and no file preview shows", async () => {
    const app = await open("no-selection");
    expect(app.accessibility(dialog)?.label).toBe("Fullscreen");
    expect(app.count("id:image-fullscreen-ready")).toBe(0);
    expect(app.count("id:image-fullscreen-error")).toBe(0);
    expect(app.count("id:image-fullscreen-loading")).toBe(0);
    expect(app.enabled("id:image-fullscreen-exit")).toBe(true);
  });

  for (const key of ["escape", "mod+w"]) {
    test(`${key} closes the dialog without closing the file`, async () => {
      const app = await open("closed");
      expect(app.count(dialog)).toBe(0);
      await app.press("id:image-fullscreen-enter");
      expect(probeCount(app, "fullscreen:true")).toBe(1);
      await app.keyboard.press(key);
      expect(probeCount(app, "fullscreen:false")).toBe(1);
      expect(app.count(dialog)).toBe(0);
      expect(app.count("id:image-fullscreen-enter")).toBe(1);
    });
  }
});
