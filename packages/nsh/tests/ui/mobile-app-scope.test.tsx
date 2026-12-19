import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { mobileAppScopeStates } from "../../src/ui/mobile-app-scope.states";
import interactions from "../../units/mobile-app-scope/interactions.json";
import reactDark from "../../units/mobile-app-scope/react.dark.layout.json";
import reactLight from "../../units/mobile-app-scope/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const keys = { Tab: "tab", Enter: "return" } as const;

describe("MobileAppScope", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-app-scope", { colorScheme: scheme });
      for (const { id, child } of mobileAppScopeStates) {
        if (child === "empty") expect(app.count(`id:${id}`)).toBe(0);
        const parts = child === "empty" ? [`${id}-frame`] : [`${id}-frame`, id];
        for (const part of parts) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          expect(expected).toBeDefined();
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected?.bounds.height, fill: expected?.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("mobile-app-scope");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("passes the child controls through with their accessible names and disabled state", async () => {
    const app = await openUnit("mobile-app-scope");
    const enabled = "id:mobile-app-scope-base";
    const disabled = "id:mobile-app-scope-disabled";
    expect(app.accessibility(enabled)).toMatchObject({ role: "button", name: "Files", disabled: false });
    expect(app.accessibility(disabled)).toMatchObject({ role: "button", name: "Files", disabled: true });
    await expect(app.press(disabled)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "press:mobile-app-scope-disabled")).toBe(0);
    expect(probeCount(app, "openFiles")).toBe(0);
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("mobile-app-scope");
      await app.waitUntil(() => probeCount(app, "tracker:mount") === 1);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && (step.key === "Tab" || step.key === "Enter")) await app.keyboard.press(keys[step.key]);
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if (step.waitFor === "mobile-app-scope-files") {
          expect(app.accessibility("id:mobile-app-scope-base")).toMatchObject({ role: "button", name: "Chat" });
        }
      }
      expect(probeCount(app, "openFiles")).toBe(1);
      expect(probeCount(app, "tracker:mount")).toBe(1);
      const closed = app.shows("id:mobile-app-scope-chat");
      if (closed) await app.waitUntil(() => probeCount(app, "tracker:dispose") === 1);
      expect(probeCount(app, "showChat")).toBe(closed ? 1 : 0);
      expect(probeCount(app, "tracker:dispose")).toBe(closed ? 1 : 0);
    });
  }
});
