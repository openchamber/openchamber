import { describe, expect, test } from "nsh/test";

import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";
import reactDark from "../../units/textarea/react.dark.layout.json";
import reactLight from "../../units/textarea/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };

describe("Textarea", () => {
  test("typing reports the text", async () => {
    const app = await openUnit("textarea");
    await app.type("id:textarea-empty-field", "Hi");
    expect(probeCount(app, "change:textarea-empty:Hi")).toBe(1);
    expect(app.value("id:textarea-empty-field")).toBe("Hi");
  });

  test("Return types a line break", async () => {
    const app = await openUnit("textarea");
    await app.type("id:textarea-empty-field", "a\nb");
    expect(app.value("id:textarea-empty-field")).toBe("a\nb");
  });

  test("a disabled textarea is dimmed to half and takes no text", async () => {
    const app = await openUnit("textarea");
    expect(app.viewStyle("id:textarea-disabled")?.effectiveOpacity).toBe(0.5);
    await app.type("id:textarea-disabled-field", "x").catch(() => undefined);
    expect(app.value("id:textarea-disabled-field")).toBe("");
  });

  test("the resize handle is named and a drag makes the field taller, never shorter than its floor", async () => {
    const app = await openUnit("textarea");
    expect(app.accessibility("id:textarea-empty-resize")?.name).toBe("Resize textarea");
    await app.drag("id:textarea-empty-resize", { y: 40 });
    expect(app.layout("id:textarea-empty")?.height).toBe(152);
    await app.drag("id:textarea-empty-resize", { y: -200 });
    expect(app.layout("id:textarea-empty")?.height).toBe(112);
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every state has the React box, fill and opacity (${scheme})`, async () => {
      const app = await openUnit("textarea", { colorScheme: scheme });
      expectReferenceBoxes(app, reference[scheme]);
    });
  }
});
