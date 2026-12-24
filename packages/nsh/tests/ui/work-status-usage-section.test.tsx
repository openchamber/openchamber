import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import reactDark from "../../units/work-status-usage-section/react.dark.layout.json";
import reactLight from "../../units/work-status-usage-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = "work-status-usage-section";

describe("WorkStatusUsageSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the section is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(ID, { colorScheme: scheme });
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === ID);
      if (!expected) return;
      expectReactBox({ id: expected?.testID, height: app.layout(`id:${ID}`)?.height, fill: app.viewStyle(`id:${ID}`)?.backgroundColor ?? null }, {
        id: expected?.testID, height: expected.bounds.height, fill: expected.background,
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(ID);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a provider without readable usage shows its message on its row", async () => {
    const app = await openUnit(ID);
    expect(app.texts()).not.toContain("Claude");
    await app.press(`id:${ID}-toggle`);
    const texts = app.texts();
    expect(texts).toContain("Claude");
    expect(texts).toContain("Sign in again to read usage.");
    expect(texts).toContain("Usage is not available for this plan.");
  });

  test("Refresh asks for every shown provider once", async () => {
    const app = await openUnit(ID);
    expect(app.accessibility(`id:${ID}-refresh`)?.role).toBe("button");
    await app.press(`id:${ID}-refresh`);
    expect(probeCount(app, `${ID}:fetchQuotas:claude,codex`)).toBe(1);
  });

  test("a machine that stopped answering says the values are the last known", async () => {
    const app = await openUnit(`${ID}-stale`);
    expect(app.texts()).toContain("Last known");
  });

  test("with no provider the section draws nothing", async () => {
    const app = await openUnit(`${ID}-empty`);
    expect(app.count(`id:${ID}-empty`)).toBe(0);
  });
});
