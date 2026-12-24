import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { unreviewedFilesToggleStates } from "../../src/ui/unreviewed-files-toggle.states";
import reactDark from "../../units/unreviewed-files-toggle/react.dark.layout.json";
import reactLight from "../../units/unreviewed-files-toggle/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...unreviewedFilesToggleStates];

describe("UnreviewedFilesToggle", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("unreviewed-files-toggle", { colorScheme: scheme });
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

  test("shows React's texts", async () => {
    const app = await openUnit("unreviewed-files-toggle");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a finger held on the compact button shows its hint, and lifting it changes nothing", async () => {
    const app = await openUnit("unreviewed-files-toggle", { platform: "ios", clock: {} });
    const id = "unreviewed-files-toggle-compact";
    const label = app.accessibility(`id:${id}`)!.name!;
    const shown = () => app.texts().filter((text) => text === label).length;
    const before = shown();
    await app.dragAndHold(`id:${id}`, { x: 0 }, { hold: 650 });
    expect(shown()).toBe(before + 1);
    await app.drop();
    expect(probeCount(app, `${id}:onChange`)).toBe(0);
    await app.press(`id:${id}`);
    expect(probeCount(app, `${id}:onChange`)).toBe(1);
  });
});
