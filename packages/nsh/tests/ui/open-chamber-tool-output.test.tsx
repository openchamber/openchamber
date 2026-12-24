import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { openChamberToolOutputStates } from "../../src/ui/open-chamber-tool-output.states";
import reactDark from "../../units/open-chamber-tool-output/react.dark.layout.json";
import reactLight from "../../units/open-chamber-tool-output/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = openChamberToolOutputStates.flatMap(({ id }) => [id, `${id}-raw`]);

describe("OpenChamberToolOutput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("open-chamber-tool-output", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("open-chamber-tool-output");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("each action renders its own body, with the raw toggle where React shows one", async () => {
    const app = await openUnit("open-chamber-tool-output");
    const texts = app.texts();
    for (const text of ["Working", "Preference · Every project · Replaced an earlier entry", "Build finished", "812 of 2400 px", "Kept the name it had", "audit-routes"]) {
      expect(texts.some((entry) => entry.includes(text))).toBe(true);
    }
    expect(app.count("id:open-chamber-tool-output-unknown-raw")).toBe(0);
    expect(app.count("id:open-chamber-tool-output-projects-raw")).toBe(1);
  });

  test("a session's status opens that session", async () => {
    const app = await openUnit("open-chamber-tool-output");
    await app.press("id:open-chamber-tool-output-session-status >> text:Open session");
    expect(probeCount(app, "open-chamber-tool-output-session-status:open-session:ses_child:/work/openchamber")).toBe(1);
  });
});
