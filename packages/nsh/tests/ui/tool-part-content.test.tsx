import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { toolRowStates } from "../../src/ui/tool-part-content.states";
import reactDark from "../../units/tool-part-content/react.dark.layout.json";
import reactLight from "../../units/tool-part-content/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("tool-part-content");

describe("ToolPartContent", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the tool headers and text in ${scheme}`, async () => {
      const app = await openUnit("tool-part-content", { colorScheme: scheme });
      for (const { id } of toolRowStates) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React tool fixture ${id}`);
        expectReactBox({ id: expected?.testID, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id: expected?.testID, height: expected.bounds.height, fill: expected.background });
      }
      expect(app.texts()).toContain("Review release notes");
      expect(app.texts()).toContain("long-example-name.ts");
    });
  }

  test("on a touch phone a row is 36 px high and its Open file button 36 px wide, as in React", async () => {
    const app = await openUnit("tool-part-content", { platform: "ios", width: 390 });
    expect(app.layout("id:tool-shell-header")?.height).toBe(36);
    expect(app.layout("id:tool-edit-header")?.height).toBe(36);
    expect(app.layout("id:tool-edit-quick-open")?.width).toBe(36);
  });

  test("keyboard activation expands the shell and passes the part ID exactly once", async () => {
    const app = await open();
    expect(app.accessibility("id:tool-shell-header")?.role).toBe("button");
    for (let index = 0; index < 3; index++) await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(probeCount(app, "toggle:shell:true")).toBe(1);
    expect(probeCount(app, "expand-intent:shell")).toBe(1);
    await app.keyboard.press("space");
    expect(probeCount(app, "toggle:shell:false")).toBe(1);
  });

  test("editor action, quick-open and the glyph each take their own path", async () => {
    const app = await open();
    expect(app.accessibility("id:tool-edit-quick-open")?.name).toBe("Open file");
    await app.press("id:tool-edit-header");
    expect(probeCount(app, "main:edit")).toBe(1);
    await app.press("id:tool-edit-quick-open");
    expect(probeCount(app, "quick:edit")).toBe(1);
    expect(probeCount(app, "toggle:edit:true")).toBe(0);
    await app.press("id:tool-edit-toggle");
    expect(probeCount(app, "toggle:edit:true")).toBe(1);
    expect(probeCount(app, "main:edit")).toBe(1);
  });

  test("a failed tool hides the failure detail only while expanded", async () => {
    const app = await open();
    expect(app.shows("id:tool-error-failure")).toBe(true);
    await app.press("id:tool-error-header");
    expect(app.shows("id:tool-error-failure")).toBe(false);
    await app.press("id:tool-error-header");
    expect(app.shows("id:tool-error-failure")).toBe(true);
  });

  test("Stop updates the background row without toggling it", async () => {
    const app = await open();
    const stop = "id:tool-background-stop";
    expect(app.accessibility(stop)?.name).toBe("Stop printf");
    await app.press(stop);
    expect(app.shows(stop)).toBe(false);
    expect(probeCount(app, "stop:background")).toBe(1);
    expect(probeCount(app, "toggle:background:true")).toBe(0);
  });

  test("file icons follow the setting and a multi-file patch still expands", async () => {
    const app = await open();
    expect(app.shows("id:tool-read-path-icon")).toBe(true);
    await app.press("id:tool-icons");
    expect(app.shows("id:tool-read-path-icon")).toBe(false);
    const patchFile = "id:tool-patch-patch-file-0";
    expect(app.accessibility(patchFile)?.name).toBe("Open file diff: src/added.ts");
    await app.press(patchFile);
    expect(probeCount(app, "patch:/workspace/src/added.ts")).toBe(1);
    expect(probeCount(app, "toggle:patch:true")).toBe(0);
    await app.press("id:tool-patch-header");
    expect(probeCount(app, "toggle:patch:true")).toBe(1);
  });
});
