import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/context-sidebar-tab/react.dark.layout.json";
import reactLight from "../../units/context-sidebar-tab/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const SESSION = "context-sidebar-tab-session";
const PARTS = ["header", "context", "stats", "session-totals", "last-reply", "breakdown"];

describe("ContextPanelContent", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the session state is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("context-sidebar-tab", { colorScheme: scheme }, { state: SESSION });
      for (const id of [SESSION, ...PARTS.map((name) => `${SESSION}-${name}`)]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("context-sidebar-tab", {}, { state: SESSION });
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("without a session it asks to open one", async () => {
    const app = await openUnit("context-sidebar-tab", {}, { state: "context-sidebar-tab-empty" });
    expect(app.texts()).toContain("Open a session to inspect context.");
  });

  test("a session without messages shows zero counts and no cost", async () => {
    const app = await openUnit("context-sidebar-tab", {}, { state: SESSION });
    const texts = app.texts();
    expect(texts).toContain("$0.00");
    expect(texts.filter((text) => text === "0").length >= 3).toBe(true);
  });

  test("only a loaded message page supplies counts and context tokens", async () => {
    const pending = await openUnit("context-sidebar-tab", {}, { state: SESSION, messages: "pending" });
    expect(pending.texts()).not.toContain("0");
    expect(pending.texts()).toContain("—");
    const loaded = await openUnit("context-sidebar-tab", {}, { state: SESSION, messages: "populated" });
    expect(loaded.texts()).toContain("138");
    expect(loaded.texts()).toContain("1");
  });
});
