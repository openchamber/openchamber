import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { openCodeCliSettingsStates } from "../../src/ui/open-code-cli-settings.states";
import reactDark from "../../units/open-code-cli-settings/react.dark.layout.json";
import reactLight from "../../units/open-code-cli-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...openCodeCliSettingsStates];
const base = "open-code-cli-settings-base";

describe("OpenCodeCliSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("open-code-cli-settings", { colorScheme: scheme });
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
    const app = await openUnit("open-code-cli-settings");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("browse is disabled outside the desktop app", async () => {
    const app = await openUnit("open-code-cli-settings");
    expect(app.accessibility(`id:${base}-browse`)?.disabled).toBe(true);
  });

  test("restart restarts OpenCode once when not on the shared service", async () => {
    const app = await openUnit("open-code-cli-settings");
    await app.waitUntil(() => app.accessibility(`id:${base}-restart`)?.disabled === false);
    await app.press(`id:${base}-restart`);
    await app.waitUntil(() => probeCount(app, `restart:${base}`) === 1);
  });

  test("save and reload reloads the OpenCode configuration once", async () => {
    const app = await openUnit("open-code-cli-settings");
    await app.waitUntil(() => app.accessibility(`id:${base}-save`)?.disabled === false);
    await app.press(`id:${base}-save`);
    await app.waitUntil(() => probeCount(app, `reload:${base}`) === 1);
  });
});
