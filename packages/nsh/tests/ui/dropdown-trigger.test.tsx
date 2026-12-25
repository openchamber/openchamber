import { dropdownTriggerVariants } from "../../src/ui/dropdown-trigger/dropdown-trigger";
import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/dropdown-trigger/react.dark.layout.json";
import reactLight from "../../units/dropdown-trigger/react.light.layout.json";

const reference = { light: reactLight, dark: withoutTriggerSheen(reactDark) };

describe("DropdownTrigger", () => {
  test("is a button that presses and says when its menu is open", async () => {
    const app = await openUnit("dropdown-trigger");
    expect(app.accessibility("id:trigger-default")?.role).toBe("button");
    await app.press("id:trigger-default");
    expect(probeCount(app, "press:trigger-default")).toBe(1);
    expect(app.accessibility("id:trigger-open")?.expanded).toBe(true);
    expect(app.accessibility("id:trigger-default")?.expanded ?? false).toBe(false);
  });

  test("a disabled trigger takes no press, says so and is dimmed to half", async () => {
    const app = await openUnit("dropdown-trigger");
    expect(app.accessibility("id:trigger-disabled")?.disabled).toBe(true);
    await expect(app.press("id:trigger-disabled")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "press:trigger-disabled")).toBe(0);
    expect(app.viewStyle("id:trigger-disabled")?.opacity).toBe(0.5);
  });

  test("a dark trigger carries React's sheen over its upper half, and loses it under the pointer or while open", () => {
    const classes = dropdownTriggerVariants().split(" ");
    for (const name of [
      "dark:bg-linear-to-b", "from-foreground/1", "to-transparent", "to-50%", "hover:from-transparent", "aria-expanded:from-transparent",
    ]) expect(classes).toContain(name);
  });

  for (const [width, height] of [[1024, 36], [1025, 28]] as const) {
    test(`touch at ${width} px gives the default size React's height`, async () => {
      const app = await openUnit("dropdown-trigger", { platform: "ios", width, height: 900 });
      expect(app.layout("id:trigger-default")?.height).toBe(height);
    });
  }

  for (const scheme of ["light", "dark"] as const) {
    test(`every state has the React height and fill (${scheme})`, async () => {
      const app = await openUnit("dropdown-trigger", { colorScheme: scheme });
      for (const node of reference[scheme].nodes) {
        const layout = app.layout(`id:${node.testID}`);
        expectReactBox({ id: node.testID, height: layout?.height }, { id: node.testID, height: node.bounds.height });
        const style = app.viewStyle(`id:${node.testID}`);
        expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
      }
    });

    test(`hover takes the React hover fill (${scheme})`, async () => {
      const app = await openUnit("dropdown-trigger", { colorScheme: scheme });
      for (const id of ["trigger-default", "trigger-touch", "trigger-invalid"]) {
        await app.hover(`id:${id}`);
        const node = reference[scheme].nodes.find((entry) => entry.testID === id);
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node?.states.hover.background });
      }
    });
  }
});
