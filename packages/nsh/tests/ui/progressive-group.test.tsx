import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { progressiveGroupStates } from "../../src/ui/progressive-group.states";
import reactDark from "../../units/progressive-group/react.dark.layout.json";
import reactLight from "../../units/progressive-group/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...progressiveGroupStates];

describe("StaticToolRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("progressive-group", { colorScheme: scheme });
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

  test("a row is 36 px high on a touch phone, as in React", async () => {
    const app = await openUnit("progressive-group", { platform: "ios", width: 390 });
    expect(app.layout("id:progressive-group-read")?.height).toBe(36);
  });

  test("a read group lists each file relative to the directory and opens it at its offset", async () => {
    const app = await openUnit("progressive-group");
    const file = app.accessibility("id:progressive-group-read-file-/Users/dev/app/README.md");
    expect({ role: file?.role, name: file?.name }).toEqual({ role: "button", name: "README.md:40" });
    await app.press("id:progressive-group-read-file-/Users/dev/app/README.md");
    expect(probeCount(app, "open:progressive-group-read:/Users/dev/app/README.md:40")).toBe(1);
  });

  test("a search group quotes its pattern, other tools show their description", async () => {
    const app = await openUnit("progressive-group");
    expect(app.texts()).toContain("\"useComposerFocus\"");
    expect(app.texts()).toContain("Run the verification suite");
  });
});
