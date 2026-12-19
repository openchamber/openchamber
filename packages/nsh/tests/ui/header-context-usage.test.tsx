import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { headerContextUsageStates } from "../../src/ui/header-context-usage.states";
import reactDark from "../../units/header-context-usage/react.dark.layout.json";
import reactLight from "../../units/header-context-usage/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit } from "../helpers/open-unit";

const UNIT = "header-context-usage";
const states = [...headerContextUsageStates];

describe("HeaderContextUsage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  const shown = (app: { texts(): string[] }) => app.texts().join("");

  test("shows the context fill as a percent with one decimal and the session's cost", async () => {
    const app = await openUnit(UNIT);
    expect(shown(app)).toContain("62.5% · $4.1593");
  });

  test("omits an unavailable cost without hiding the context", async () => {
    const app = await openUnit(UNIT, {}, { cost: "none" });
    expect(shown(app)).toContain("62.5%");
    expect(shown(app)).not.toContain("$");
  });

  test("keeps the compact chip when the session costs nothing", async () => {
    const app = await openUnit(UNIT, {}, { cost: "0" });
    expect(shown(app)).toContain("62.5%");
    expect(shown(app)).not.toContain("$");
  });

  test("keeps the cost visible after compaction", async () => {
    const app = await openUnit(UNIT, {}, { fill: "compacted" });
    expect(shown(app)).toContain("— · $4.1593");
  });

  test("shows nothing without a context reading or a selected session", async () => {
    const noFill = await openUnit(UNIT, {}, { fill: "none" });
    expect(noFill.count("id:header-context-base")).toBe(0);
    const noSession = await openUnit(UNIT, {}, { session: "none" });
    expect(noSession.count("id:header-context-base")).toBe(0);
  });

  test("defers to Work Status only while its Session section is visible", async () => {
    const visible = await openUnit(UNIT, {}, { card: "visible" });
    expect(visible.count("id:header-context-base")).toBe(0);
    const hidden = await openUnit(UNIT, {}, { card: "hidden-session" });
    expect(shown(hidden)).toContain("62.5% · $4.1593");
  });

  test("the button is a named toggle button", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:header-context-base")?.role).toBe("button");
  });

  test("a press opens the context panel and the button then reads as pressed", async () => {
    const app = await openUnit(UNIT);
    const button = "id:header-context-base";
    expect(app.accessibility(button)?.name).toBe("Context usage");
    expect(app.accessibility(button)?.pressed).toBe("false");
    await app.press(button);
    await app.waitUntil(() => app.accessibility(button)?.pressed === "true");
  });
});
