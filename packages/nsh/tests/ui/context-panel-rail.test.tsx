import { describe, expect, test } from "nsh/test";

import { RAIL_FRAME } from "../../src/ui/context-panel-rail.states";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/context-panel-rail/react.dark.layout.json";
import reactLight from "../../units/context-panel-rail/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };
// React hides surfaces by the window's width, not the rail's.
const frame = { width: 1280, height: RAIL_FRAME.height };

describe("ContextPanelRail", () => {
  test("the rail is a named navigation with one button per shown surface and a configure button", async () => {
    const app = await openUnit("context-panel-rail", frame);
    expect(app.accessibility("id:rail")?.label).toBe("Panel surfaces");
    for (const node of reactLight.nodes) {
      if (!node.testID?.startsWith("rail-surface-")) continue;
      expect({ id: node.testID, shown: app.count(`id:${node.testID}`) }).toEqual({ id: node.testID, shown: 1 });
    }
    expect(app.accessibility("id:rail-configure")?.role).toBe("button");
  });

  test("a surface press opens it in this directory, once", async () => {
    const app = await openUnit("context-panel-rail", frame);
    await app.press("id:rail-surface-editor");
    expect(probeCount(app, "rail:open:file")).toBe(1);
    expect(app.accessibility("id:rail-surface-editor")?.pressed ?? "false").toBe("false");
  });

  test("mounted rail buttons are renamed when the locale changes", async () => {
    const app = await openUnit("context-panel-rail", { width: 320, height: 720 }, { switchLocale: "true" });
    expect(app.accessibility("id:rail-surface-terminal")?.name).toBe("Terminal");
    await app.press("id:switch-locale");
    await app.waitFor("label:أسطح اللوحات");
    expect(app.accessibility("id:rail-surface-terminal")?.name).toBe("الطرفية");
    expect(app.accessibility("id:rail-surface-context")?.name).toBe("السياق");
    expect(app.accessibility("id:rail-surface-browser")?.name).toBe("المتصفح");
    expect(app.accessibility("id:rail-surface-git")?.name).toBe("Git");
    await app.press("label:الطرفية");
    expect(probeCount(app, "rail:open:terminal")).toBe(1);
  });

  for (const [width, size] of [[1024, 36], [1025, 28]] as const) {
    test(`touch at ${width} px gives the rail buttons React's size`, async () => {
      const app = await openUnit("context-panel-rail", { platform: "ios", width, height: RAIL_FRAME.height });
      const box = app.layout("id:rail-surface-editor");
      expect([box?.width, box?.height]).toEqual([size, size]);
    });
  }

  test("the Context button's hint says how full the chat is and what it cost", async () => {
    const app = await openUnit("context-panel-rail", frame, { contextUsage: "true" });
    await app.hover("id:rail-surface-context");
    await app.waitUntil(() => app.shows("id:rail-surface-context-usage"));
    expect(app.texts()).toContain("Used tokens: 28.6K");
    expect(app.texts()).toContain("Context limit: 200.0K");
    expect(app.texts()).toContain("Cost: $0.42");
  });

  test("in the main window a button's menu moves its panel to the bottom", async () => {
    const app = await openUnit("context-panel-rail", frame);
    await app.rightClick("id:rail-surface-terminal");
    expect(app.accessibility("id:rail-surface-terminal-move-bottom")?.name).toBe("Move panel to the bottom");
  });

  test("no window button without a detachable panel", async () => {
    const app = await openUnit("context-panel-rail", frame);
    expect(app.count("id:rail-window")).toBe(0);
  });

  test("the mounted Git button reflects changes arriving and clearing", async () => {
    const app = await openUnit("context-panel-rail", { width: 320, height: 720 }, { changeGitCount: "true" });
    const git = "id:rail-surface-git";
    expect(app.accessibility(git)?.name).toBe("Git");
    await app.press("id:change-git-count");
    await app.waitUntil(() => app.accessibility(git)?.name === "Git, 3 changed files");
    expect(app.shows(`${git}-badge`)).toBe(true);
    await app.press("id:change-git-count");
    await app.waitUntil(() => app.accessibility(git)?.name === "Git");
    expect(app.shows(`${git}-badge`)).toBe(false);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`the rail has React's heights and fills (${scheme})`, async () => {
      const app = await openUnit("context-panel-rail", { ...frame, colorScheme: scheme });
      expectHeightsAndFills(app, reference[scheme], ["rail", "rail-configure"]);
    });
  }
});
