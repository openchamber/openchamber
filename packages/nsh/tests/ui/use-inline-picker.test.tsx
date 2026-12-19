import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import reactDark from "../../units/use-inline-picker/react.dark.layout.json";
import reactLight from "../../units/use-inline-picker/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "use-inline-picker";
const field = "id:use-inline-picker-field";

describe("useInlinePicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the closed fields have React's height, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of ["use-inline-picker-field", "use-inline-picker-field-rtl"]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: expected?.bounds.height });
        expect(app.count(`id:${id}-picker`)).toBe(0);
      }
    });
  }

  test("typing a trigger opens the picker filtered by the query, above the caret", async () => {
    const app = await openUnit(unit);
    await app.type(field, ":ap");
    await app.waitFor("id:use-inline-picker-field-list");
    expect(app.shows("id:use-inline-picker-field-option-apple")).toBe(true);
    expect(app.shows("id:use-inline-picker-field-option-apricot")).toBe(true);
    expect(app.count("id:use-inline-picker-field-option-banana")).toBe(0);
    expect(app.layout("id:use-inline-picker-field-picker")!.y).toBeLessThan(app.layout(field)!.y);
    expect(app.layout("id:use-inline-picker-field-picker")!.width).toBe(220);
  });

  test("the keys go to the list while it has results: Down moves, Enter writes over the trigger and closes", async () => {
    const app = await openUnit(unit);
    await app.type(field, ":ap");
    await app.waitFor("id:use-inline-picker-field-list");
    expect(app.accessibility("id:use-inline-picker-field-option-apple")?.selected).toBe(true);
    await app.keyboard.press("down");
    expect(app.accessibility("id:use-inline-picker-field-option-apricot")?.selected).toBe(true);
    await app.keyboard.press("return");
    expect(probeCount(app, "use-inline-picker-field:write:apricot ")).toBe(1);
    if (!headless(app)) expect(app.value(field)).toBe("Pick a fruit apricot ");
    expect(app.count("id:use-inline-picker-field-picker")).toBe(0);
  });

  test("Escape closes the picker without writing", async () => {
    const app = await openUnit(unit);
    await app.type(field, ":ap");
    await app.waitFor("id:use-inline-picker-field-list");
    await app.keyboard.press("escape");
    expect(app.count("id:use-inline-picker-field-picker")).toBe(0);
    expect(app.value(field)).toBe("Pick a fruit :ap");
  });

  test("a query without results leaves the keys to the field", async () => {
    const app = await openUnit(unit);
    await app.type(field, ":zz");
    await app.waitFor("id:use-inline-picker-field-empty");
    await app.keyboard.press("return");
    expect(probeCount(app, "use-inline-picker-field:write:undefined ")).toBe(0);
  });

  test("a press on an option writes it", async () => {
    const app = await openUnit(unit);
    await app.type(field, ":b");
    await app.waitFor("id:use-inline-picker-field-list");
    await app.press("id:use-inline-picker-field-option-blueberry");
    expect(probeCount(app, "use-inline-picker-field:write:blueberry ")).toBe(1);
  });
});
