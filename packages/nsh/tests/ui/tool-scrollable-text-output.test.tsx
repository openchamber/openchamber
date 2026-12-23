import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { toolScrollableTextOutputStates } from "../../src/ui/tool-scrollable-text-output.states";
import reactDark from "../../units/tool-scrollable-text-output/react.dark.layout.json";
import reactLight from "../../units/tool-scrollable-text-output/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "tool-scrollable-text-output";

for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`each output state has a matching frame in React (${colorScheme})`, async () => {
    const app = await openUnit(unit, { colorScheme });
    for (const { id } of toolScrollableTextOutputStates) {
      const frame = `${id}-frame`;
      const expected = react.nodes.find((node: { testID: string | null }) => node.testID === frame);
      expect(expected).toBeDefined();
      expectReactBox({ id: frame, height: app.layout(`id:${frame}`)?.height }, { id: frame, height: expected?.bounds.height });
      expectReactBox({ id: frame, fill: app.viewStyle(`id:${frame}`)?.backgroundColor ?? null }, { id: frame, fill: expected?.background });
    }
  });
}

describe("ToolScrollableTextOutput", () => {
  test("streaming shell output keeps its text and wins over the markdown override", async () => {
    const app = await openUnit(unit);
    expect(app.count(`id:${unit}-shell-streaming >> text:Building packages`)).toBe(1);
    expect(app.count(`id:${unit}-shell-streaming-raw`)).toBe(0);
    expect(app.count(`id:${unit}-shell-json-raw`)).toBe(1);
  });

  test("markdown keeps single tildes literal and resolves the rendered text", async () => {
    const app = await openUnit(unit);
    expect(app.count(`id:${unit}-markdown >> text:Ready`)).toBe(1);
    expect(app.texts().some((text) => text.includes("~literal~"))).toBe(true);
    expect(app.count(`id:${unit}-rtl >> text:تم حفظ التقرير.`)).toBe(1);
  });

  test("forced tables and cards use their rows and titles, and unresolved output falls back to JSON", async () => {
    const app = await openUnit(unit);
    expect(app.count(`id:${unit}-table >> text:Run the checks`)).toBe(1);
    expect(app.count(`id:${unit}-table-empty >> text:key`)).toBe(1);
    expect(app.count(`id:${unit}-card >> text:Keep the cache`)).toBe(1);
    expect(app.count(`id:${unit}-card-list >> text:Run the checks`)).toBe(1);
    for (const state of ["table-fallback", "table-no-columns", "card-fallback"]) {
      expect(app.count(`id:${unit}-${state}-raw`)).toBe(1);
    }
    expect(app.count(`id:${unit}-invalid-json-raw`)).toBe(0);
  });

  test("forced text and code show the output without JSON controls", async () => {
    const app = await openUnit(unit);
    for (const state of ["forced-text", "forced-code", "code-default"]) {
      expect(app.count(`id:${unit}-${state}-raw`)).toBe(0);
    }
    expect(app.count(`id:${unit}-forced-code >> text:const result = true;`)).toBe(1);
  });

  test("raw JSON activation displays the original output including keys and values", async () => {
    const app = await openUnit(unit);
    const raw = `id:${unit}-auto-json-raw`;
    expect(app.accessibility(raw)?.role).toBe("button");
    expect(app.accessibility(raw)?.label).toBe("Show raw JSON");
    expect(app.enabled(raw)).toBe(true);
    await app.press(raw);
    const code = `id:${unit}-auto-json-code`;
    expect(app.count(code)).toBe(1);
    expect(app.count(`${code} >> text:{"key":"DEMO-7","summary":"Keep the cache","owner":"Olena"}`)).toBe(1);
  });
});
