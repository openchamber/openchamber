import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { useFileAssetsStates } from "../../src/ui/use-file-assets.states";
import reactDark from "../../units/use-file-assets/react.dark.layout.json";
import reactLight from "../../units/use-file-assets/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const PDF = "/workspace/openchamber/docs/report.pdf";

describe("useFileAssets", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the actions row is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("use-file-assets", { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === "use-file-assets");
      if (!expected) return;
      expectReactBox({ id: expected?.testID, height: app.layout("id:use-file-assets")?.height, fill: app.viewStyle("id:use-file-assets")?.backgroundColor ?? null }, {
        id: expected?.testID, height: expected.bounds.height, fill: expected.background,
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("use-file-assets");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("an open file the runtime can download offers Save file, a button that downloads it once", async () => {
    const app = await openUnit("use-file-assets");
    expect(app.texts()).toContain("Save file");
    const button = app.accessibility("text:Save file");
    expect(button?.role ?? "button").toBe("button");
    await app.press("text:Save file");
    expect(probeCount(app, `use-file-assets:downloadFile:${PDF}`)).toBe(1);
    expect(probeCount(app, `use-file-assets:downloadFrom:/workspace/openchamber`)).toBe(1);
  });

  test("without a download API or an open file there is no action", async () => {
    for (const unit of ["use-file-assets-no-download", "use-file-assets-no-file"]) {
      const app = await openUnit(unit);
      expect(app.texts()).not.toContain("Save file");
      expect(app.texts()).not.toContain("Open in default app");
    }
  });

  test("open in default app shows only with a local desktop origin, and opens the file once", async () => {
    const web = await openUnit("use-file-assets");
    expect(web.texts()).not.toContain("Open in default app");
    const app = await openUnit("use-file-assets", {}, { desktop: "true" });
    expect(app.texts()).toContain("Open in default app");
    await app.press("text:Open in default app");
    expect(probeCount(app, `use-file-assets:openDesktopPath:${PDF}`)).toBe(1);
  });

  test("a failed download keeps the button and does not retry", async () => {
    const app = await openUnit("use-file-assets", {}, { failDownload: "true" });
    await app.press("text:Save file");
    await app.waitUntil(() => app.texts().includes("Could not save report.pdf"));
    expect(app.texts()).toContain("Retry");
    expect(probeCount(app, `use-file-assets:downloadFile:${PDF}`)).toBe(1);
    expect(app.texts()).toContain("Save file");
  });

  test("every state has its own frame, and only one with an action to offer takes any room", async () => {
    for (const { id, canDownload, path } of useFileAssetsStates) {
      const app = await openUnit(id);
      const shown = canDownload && path ? 1 : 0;
      expect({ id, frames: app.count(`id:${id}`) }).toEqual({ id, frames: shown });
      expect({ id, actions: app.count("text:Save file") }).toEqual({ id, actions: shown });
    }
  });
});
