import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/input/react.dark.layout.json";
import reactLight from "../../units/input/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("Input", () => {
  for (const [width, height] of [[1024, 36], [1025, 32]] as const) {
    test(`touch at ${width} px gives a field React's height`, async () => {
      const app = await openUnit("input", { platform: "ios", width, height: 900 });
      expect(app.layout("id:input-value")?.height).toBe(height);
    });
  }

  test("is a field named by its label, showing its value or placeholder", async () => {
    const app = await openUnit("input");
    expect(app.accessibility("label:Name")?.name).toBe("Name");
    expect(app.value("label:Path")).toBe("~/projects/openchamber");
    expect(app.value("label:Name")).toBe("");
  });

  test("typing changes the value and reports each change", async () => {
    const app = await openUnit("input");
    await app.type("label:Name", "chamber");
    expect(app.value("label:Name")).toBe("chamber");
    expect(probeCount(app, "change:input-placeholder")).toBe(7);
  });

  test("return submits the value", async () => {
    const app = await openUnit("input");
    await app.submit("label:Path");
    expect(probeCount(app, "submit:input-value")).toBe(1);
  });

  test("return leaves the cursor in the field, as in a browser", async () => {
    const app = await openUnit("input");
    await app.type("label:Name", "one");
    await app.keyboard.press("enter");
    for (const key of ["t", "w", "o"]) await app.keyboard.press(key);
    expect(probeCount(app, "submit:input-placeholder")).toBe(1);
    expect(app.value("label:Name")).toBe("onetwo");
  });

  test("Return belongs to the input method while it composes a word", async () => {
    const app = await openUnit("input");
    await app.compose("label:Name", "かな");
    await app.keyboard.press("enter");
    expect(probeCount(app, "submit:input-placeholder")).toBe(0);
    await app.compose("label:Name", "");
    await app.keyboard.press("enter");
    expect(probeCount(app, "submit:input-placeholder")).toBe(1);
  });

  test("a disabled field takes no typing, says so and is dimmed to half", async () => {
    const app = await openUnit("input");
    expect(app.accessibility("label:Token")?.disabled).toBe(true);
    await expect(app.type("label:Token", "x")).rejects.toMatchObject({ message: "the input `label:Token` is not editable" });
    expect(app.value("label:Token")).toBe("sk-disabled");
    expect(probeCount(app, "change:input-disabled")).toBe(0);
    expect(app.viewStyle("id:input-disabled")?.opacity).toBe(0.5);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every state has the React height and fill (${scheme})`, async () => {
      const app = await openUnit("input", { colorScheme: scheme });
      for (const node of reference[scheme].nodes) {
        const layout = app.layout(`id:${node.testID}`);
        expectReactBox({ id: node.testID, height: layout?.height, width: layout?.width }, {
          id: node.testID,
          height: node.bounds.height,
          width: node.bounds.width,
        });
        const style = app.viewStyle(`id:${node.testID}`);
        expectReactBox({ id: node.testID, fill: style?.backgroundColor ?? null }, { id: node.testID, fill: node.background });
      }
    });

    test(`hover takes the React hover fill (${scheme})`, async () => {
      const app = await openUnit("input", { colorScheme: scheme });
      await app.hover("id:input-placeholder");
      const node = reference[scheme].nodes.find((entry) => entry.testID === "input-placeholder");
      expectReactBox({ id: "input-placeholder", hover: app.viewStyle("id:input-placeholder")?.backgroundColor ?? null }, {
        id: "input-placeholder", hover: node?.states.hover.background,
      });
    });
  }
});
