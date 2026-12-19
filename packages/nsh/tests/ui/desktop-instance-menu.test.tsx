import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { desktopInstanceMenuStates } from "../../src/ui/desktop-instance-menu.states";
import reactDark from "../../units/desktop-instance-menu/react.dark.layout.json";
import reactLight from "../../units/desktop-instance-menu/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const UNIT = "desktop-instance-menu";

describe("DesktopInstanceMenu", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every trigger is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id } of desktopInstanceMenuStates) {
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
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("outside the desktop shell nothing is drawn", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:desktop-instance-menu-browser")).toBe(0);
  });

  test("the trigger names the current instance", async () => {
    const app = await openUnit(UNIT);
    const node = app.accessibility(`id:${UNIT}`);
    expect(node?.role).toBe("button");
    expect(app.texts()).toContain("Local");
  });

  test("on a remote instance the menu offers its update once one is found", async () => {
    const app = await openUnit(UNIT, {}, { remote: "true" });
    await app.waitUntil(() => app.texts().includes("build-box"));
    await app.press(`id:${UNIT}`);
    expect(app.count(`id:${UNIT}-remote-update`)).toBe(1);
  });
});
