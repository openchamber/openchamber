import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { userTextPartStates } from "../../src/ui/parts-user-text-part.states";
import reactDark from "../../units/parts-user-text-part/react.dark.layout.json";
import reactLight from "../../units/parts-user-text-part/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...userTextPartStates];

describe("UserTextPart", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("parts-user-text-part", { colorScheme: scheme });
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
    });
  }

  test("plain text keeps its lines", async () => {
    const app = await openUnit("parts-user-text-part");
    expect(app.texts().join("\n")).toContain("First line\nSecond line\n\nAfter a blank line");
  });

  test("a collapsed long message is clamped to two lines, reports it is truncated, and a press expands it once", async () => {
    const app = await openUnit("parts-user-text-part");
    expect(app.layout("id:parts-user-text-part-collapsed-part-text")?.height).toBeLessThanOrEqual(48);
    await app.waitUntil(() => probeCount(app, "truncated:parts-user-text-part-collapsed:0:yes") >= 1);
    await app.press("id:parts-user-text-part-collapsed-part-text");
    expect(probeCount(app, "expand:parts-user-text-part-collapsed")).toBe(1);
  });

  test("an expanded message is not clamped", async () => {
    const app = await openUnit("parts-user-text-part");
    expect(app.layout("id:parts-user-text-part-expanded-part-text")?.height).toBeGreaterThan(48);
  });

  test("the agent mention is shown as its token", async () => {
    const app = await openUnit("parts-user-text-part");
    expect(app.texts().join("\n")).toContain("@review check the last commit");
  });
});
