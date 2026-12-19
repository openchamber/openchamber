import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/button/react.dark.layout.json";
import reactLight from "../../units/button/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("Button", () => {
  test("a press calls onPress once", async () => {
    const app = await openUnit("button");
    await app.press("id:default-default");
    expect(probeCount(app, "press:default-default")).toBe(1);
    expect(probeCount(app, "press:secondary-default")).toBe(0);
  });

  test("is a button named by its label", async () => {
    const app = await openUnit("button");
    const node = app.accessibility("id:outline-default");
    expect(node?.role).toBe("button");
    expect(node?.name).toBe("Button");
  });

  test("a disabled button takes no press and is dimmed to half", async () => {
    const app = await openUnit("button");
    expect(app.enabled("id:default-disabled")).toBe(false);
    await expect(app.press("id:default-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "press:default-disabled")).toBe(0);
    expect(app.viewStyle("id:default-disabled")?.opacity).toBe(0.5);
    expect(app.accessibility("id:default-disabled")?.disabled).toBe(true);
  });

  test("a pressed chip says so and takes the selection fill", async () => {
    const app = await openUnit("button");
    expect(app.accessibility("id:chip-pressed")?.pressed).toBe("true");
    expect(app.viewStyle("id:chip-pressed")?.backgroundColor).not.toBe(app.viewStyle("id:chip-default")?.backgroundColor);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every state has the React height and fill (${scheme})`, async () => {
      const app = await openUnit("button", { colorScheme: scheme });
      for (const node of reference[scheme].nodes) {
        const layout = app.layout(`id:${node.testID}`);
        expectReactBox({ id: node.testID, height: layout?.height }, { id: node.testID, height: node.bounds.height });
        const style = app.viewStyle(`id:${node.testID}`);
        expect({ id: node.testID, fill: style?.backgroundColor ?? null }).toEqual({ id: node.testID, fill: node.background });
      }
    });
  }

  test("the icon size is a 32-point square", async () => {
    const app = await openUnit("button");
    const layout = app.layout("id:default-icon");
    expect([layout?.width, layout?.height]).toEqual([32, 32]);
  });
});
